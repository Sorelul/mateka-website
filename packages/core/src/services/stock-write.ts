/**
 * Stocul, partea de scriere: intrare marfă, ieșire, inventar, anularea unei mișcări greșite și stocul
 * minim. Ca la Furnizori (modulul-model): drepturile primele, intrarea prin zod, în tranzacție un eșec se
 * întoarce doar înainte de prima scriere.
 *
 * - Mișcările nu se schimbă și nu se șterg; ele sunt istoricul stocului (fără rând în `audit_log`).
 *   Stocul minim are istoric (`audit_log`, entity `stock`, entityId = produsul).
 * - Fiecare scriere blochează întâi produsele (`lockProducts`, crescător după id), apoi citește sumele.
 *   Inventarul scrie diferența față de stocul citit sub lacăt, deci o intrare în aceeași clipă nu se pierde.
 * - Drepturi: intrare, ieșire, inventar = „Adaugă” la Stoc; anularea = „Șterge”; minimul = „Modifică”.
 * - Furnizorul se alege doar cu „Vede” la Furnizori, cererea doar cu „Vede” la Cereri.
 * - O trimitere de formular are un număr (`submissionId`, UUID): a doua trimitere cu același număr
 *   (dublu clic, reîncercare după o eroare de rețea) nu mai scrie nimic și primește răspunsul primei.
 * - Inventarul primește și cât scria pe ecran: dacă stocul s-a schimbat între timp, nu se scrie nimic.
 * - O mișcare de dinaintea unui inventar (neanulat) pe același loc nu se mai anulează: numărătoarea a
 *   stabilit deja stocul, iar anularea l-ar strica.
 * - Stocul nu atinge site-ul și nici disponibilitatea produsului; o cerere „A cumpărat” nu scade singură.
 */
import type { DbOrTx } from '@mateka/db'
import { productLengths, products, quoteRequests, stockMinimums, stockMovements, suppliers } from '@mateka/db/schema'
import type { PriceUnit, StockMovementKind } from '@mateka/db/values'
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'

import { writeAudit } from '../audit'
import { formatDate, formatTime } from '../format'
import { formatLength } from '../forms/products'
import {
  formatStockQuantity,
  roundStock,
  stockCountSchema,
  stockIssueSchema,
  stockMinimumSchema,
  stockReceiptSchema,
  stockReverseSchema,
  stockUnit,
} from '../forms/stock'
import { can } from '../permissions'
import {
  conflict,
  fail,
  fieldErrors,
  invalid,
  invalidInput,
  notFound,
  ok,
  requirePermission,
  uniqueViolation,
  type Actor,
  type Failure,
  type Result,
  type ServiceContext,
} from './context'
import { foreignKeyViolation } from './products-shared'
import {
  checkTargets,
  lengthsOfProducts,
  lockProducts,
  STOCK_CHECK_LINES,
  stockKey,
  stockLevels,
  targetLabel,
  type CheckedTarget,
} from './stock-shared'

// ——— Răspunsuri ———

export type StockLineResult = {
  label: string
  unit: PriceUnit
  before: number
  after: number
}

export type StockWriteResult = {
  movementIds: number[]
  lines: StockLineResult[]
  /** Locurile rămase cu stoc negativ după scriere (de numărat). */
  negative: StockLineResult[]
}

export type StockCountResult = {
  movementIds: number[]
  lines: (StockLineResult & { delta: number })[]
}

const MOVEMENT_GONE = 'Mișcarea nu mai există. Reîncarcă pagina.'
const MINIMUM_CONFLICT = 'Altcineva a schimbat între timp stocul minim aici. Reîncarcă pagina și uită-te din nou.'

/**
 * Cheile din bază care pot cădea dacă ceva se șterge în aceeași clipă (furnizorul, cererea, produsul,
 * lungimea): `conflict` cu un mesaj, nu eroare 500. Cu produsele blocate, produsul și lungimile nu se
 * pot schimba; furnizorul și cererea, da.
 */
const VANISHED: Record<string, string> = {
  stock_movements_supplier_id_suppliers_id_fk: 'Furnizorul ales tocmai a fost șters. Alege altul sau lasă gol.',
  stock_movements_request_id_quote_requests_id_fk: 'Cererea aleasă tocmai a fost ștearsă. Alege alta sau lasă gol.',
  stock_movements_product_id_products_id_fk: 'Un produs din listă tocmai a fost șters. Reîncarcă pagina.',
  stock_movements_product_length_fk: 'O lungime din listă tocmai a fost scoasă de la produs. Reîncarcă pagina.',
  stock_minimums_product_length_fk: 'Lungimea tocmai a fost scoasă de la produs. Reîncarcă pagina.',
  stock_minimums_product_id_products_id_fk: 'Produsul tocmai a fost șters. Reîncarcă pagina.',
}

const translate = (error: unknown): Failure | null => {
  const key = foreignKeyViolation(error)
  if (key && VANISHED[key]) return conflict(VANISHED[key])
  const unique = uniqueViolation(error)
  if (unique === 'stock_movements_reverses_id_unique') {
    return conflict('Mișcarea tocmai a fost anulată de altcineva. Reîncarcă pagina.')
  }
  if (unique === 'stock_minimums_product_length_unique') return conflict(MINIMUM_CONFLICT)
  return null
}

const guarded = async <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => {
  try {
    return await work()
  } catch (error) {
    const translated = translate(error)
    if (translated) return translated
    throw error
  }
}

// ——— Trimiterea formularului (o singură dată) ———

const SUBMISSION_USED = 'Formularul ăsta a fost deja trimis pentru altceva. Reîncarcă pagina și încearcă din nou.'

/**
 * Lacătul trimiterii, până la sfârșitul tranzacției: două trimiteri cu același număr trec pe rând, iar a
 * doua găsește mișcările primei.
 */
const lockSubmission = (tx: DbOrTx, submissionId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`stock-submission:${submissionId}`}, 0))`)

type SubmittedRow = {
  id: number
  kind: StockMovementKind
  productId: number
  lengthId: number | null
  quantity: number
  countedQuantity: number | null
  label: string
  unit: PriceUnit
  /** Stocul locului imediat după mișcare (cum l-a lăsat prima trimitere). */
  after: number
}

/** Mișcările unei trimiteri de dinainte, în ordine, cu stocul de după fiecare. */
const submittedMovements = async (tx: DbOrTx, submissionId: string): Promise<SubmittedRow[]> => {
  const rows = await tx
    .select({
      id: stockMovements.id,
      kind: stockMovements.kind,
      productId: stockMovements.productId,
      lengthId: stockMovements.productLengthId,
      quantity: stockMovements.quantity,
      countedQuantity: stockMovements.countedQuantity,
      title: products.title,
      productKind: products.kind,
      priceUnit: products.priceUnit,
      lengthM: productLengths.lengthM,
      // Scris de mână, cu numele tabelelor: în subinterogare, „id” fără tabel ar fi al altui rând.
      after: sql<string>`(select sum(x.quantity) from stock_movements x
        where x.product_id = "stock_movements"."product_id"
          and x.product_length_id is not distinct from "stock_movements"."product_length_id"
          and x.id <= "stock_movements"."id")`,
    })
    .from(stockMovements)
    .innerJoin(products, eq(products.id, stockMovements.productId))
    .leftJoin(productLengths, eq(productLengths.id, stockMovements.productLengthId))
    .where(eq(stockMovements.submissionId, submissionId))
    .orderBy(asc(stockMovements.id))
  return rows.map((row) => ({
    id: row.id,
    kind: row.kind,
    productId: row.productId,
    lengthId: row.lengthId,
    quantity: row.quantity,
    countedQuantity: row.countedQuantity,
    label: targetLabel(row, row.lengthM === null ? null : { lengthM: row.lengthM }),
    unit: stockUnit({ kind: row.productKind, priceUnit: row.priceUnit }),
    after: roundStock(Number(row.after)),
  }))
}

/** Locurile rămase negative: ultimul rând al fiecărui loc. */
const negativePlaces = (keys: string[], lines: StockLineResult[]): StockLineResult[] => {
  const last = new Map<string, StockLineResult>()
  keys.forEach((key, index) => last.set(key, lines[index]!))
  return [...last.values()].filter((line) => line.after < 0)
}

/** Răspunsul primei trimiteri de intrare sau ieșire, refăcut din mișcările ei. */
const replayWrite = (rows: SubmittedRow[]): StockWriteResult => {
  const lines = rows.map((row) => ({
    label: row.label,
    unit: row.unit,
    before: roundStock(row.after - row.quantity),
    after: row.after,
  }))
  return {
    movementIds: rows.map((row) => row.id),
    lines,
    negative: negativePlaces(
      rows.map((row) => stockKey(row.productId, row.lengthId)),
      lines,
    ),
  }
}

/** Răspunsul primei trimiteri de inventar, refăcut din mișcările ei. */
const replayCount = (rows: SubmittedRow[]): StockCountResult => ({
  movementIds: rows.map((row) => row.id),
  lines: rows.map((row) => {
    const counted = row.countedQuantity ?? row.after
    return { label: row.label, unit: row.unit, before: roundStock(counted - row.quantity), after: counted, delta: row.quantity }
  }),
})

/**
 * Pentru o trimitere cu număr: lacătul, apoi mișcările ei de dinainte. Null = trimitere nouă (se scrie);
 * altfel răspunsul primei (sau `conflict`, dacă numărul a fost folosit pentru alt fel de mișcare).
 */
const earlierSubmission = async <T>(
  tx: DbOrTx,
  submissionId: string | null,
  kind: StockMovementKind,
  replay: (rows: SubmittedRow[]) => T,
): Promise<Result<T> | null> => {
  if (!submissionId) return null
  await lockSubmission(tx, submissionId)
  const rows = await submittedMovements(tx, submissionId)
  if (rows.length === 0) return null
  return rows.every((row) => row.kind === kind) ? ok(replay(rows)) : conflict(SUBMISSION_USED)
}

// ——— Intrare și ieșire ———

type MovementInput = {
  kind: Extract<StockMovementKind, 'intrare' | 'iesire'>
  lines: { productId: number; lengthId: number | null; quantity: number }[]
  supplierId: number | null
  requestId: number | null
  reference: string | null
  note: string | null
  submissionId: string | null
}

/** Furnizorul și cererea alese există (mesaj pe câmp, înainte de orice scriere). */
const checkLinks = async (db: DbOrTx, actor: Actor, input: MovementInput): Promise<Failure | null> => {
  if (input.supplierId !== null) {
    if (!can(actor, 'furnizori', 'read')) {
      return invalid(STOCK_CHECK_LINES, { supplierId: 'Nu poți alege furnizorul: îți lipsește dreptul „Vede” la Furnizori.' })
    }
    const [row] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, input.supplierId))
    if (!row) return invalid(STOCK_CHECK_LINES, { supplierId: 'Furnizorul ales nu mai există. Alege altul sau lasă gol.' })
  }
  if (input.requestId !== null) {
    if (!can(actor, 'cereri', 'read')) {
      return invalid(STOCK_CHECK_LINES, { requestId: 'Nu poți lega o cerere: îți lipsește dreptul „Vede” la Cereri.' })
    }
    const [row] = await db.select({ id: quoteRequests.id }).from(quoteRequests).where(eq(quoteRequests.id, input.requestId))
    if (!row) return invalid(STOCK_CHECK_LINES, { requestId: 'Cererea aleasă nu mai există. Alege alta sau lasă gol.' })
  }
  return null
}

const writeMovements = async (
  ctx: ServiceContext,
  actor: Actor,
  input: MovementInput,
): Promise<Result<StockWriteResult>> => {
  const sign = input.kind === 'intrare' ? 1 : -1

  return guarded(() =>
    ctx.db.transaction(async (tx): Promise<Result<StockWriteResult>> => {
      const earlier = await earlierSubmission(tx, input.submissionId, input.kind, replayWrite)
      if (earlier) return earlier

      const links = await checkLinks(tx, actor, input)
      if (links) return links

      // 1. Produsele blocate (crescător), 2. lungimile și sumele, citite după lacăt.
      const locked = await lockProducts(
        tx,
        input.lines.map((line) => line.productId),
      )
      const lengths = await lengthsOfProducts(tx, [...locked.keys()])
      // Pe o lungime scoasă de la produs: ieșirea (golește ce a rămas) da, marfă nouă nu.
      const checked = checkTargets(input.lines, locked, lengths, {
        quantityField: 'quantity',
        allowArchivedLength: input.kind === 'iesire',
      })
      if (!checked.ok) return checked.failure
      const levels = await stockLevels(tx, [...locked.keys()])

      const rows = await tx
        .insert(stockMovements)
        .values(
          input.lines.map((line) => ({
            productId: line.productId,
            productLengthId: line.lengthId,
            kind: input.kind,
            quantity: sign * line.quantity,
            supplierId: input.kind === 'intrare' ? input.supplierId : null,
            requestId: input.kind === 'iesire' ? input.requestId : null,
            reference: input.reference,
            note: input.note,
            submissionId: input.submissionId,
            createdById: actor.id,
            createdAt: ctx.now,
          })),
        )
        .returning({ id: stockMovements.id })

      // Stocul de după, pe fiecare loc (două rânduri pe același loc se adună).
      const running = new Map<string, number>()
      const lines = checked.targets.map((target: CheckedTarget, index) => {
        const key = stockKey(target.product.id, target.length?.id ?? null)
        const before = running.get(key) ?? levels.get(key)?.quantity ?? 0
        const after = roundStock(before + sign * input.lines[index]!.quantity)
        running.set(key, after)
        return { label: target.label, unit: target.unit, before, after }
      })
      return ok({
        movementIds: rows.map((row) => row.id),
        lines,
        negative: negativePlaces(
          checked.targets.map((target) => stockKey(target.product.id, target.length?.id ?? null)),
          lines,
        ),
      })
    }),
  )
}

/** „Intrare marfă”: a venit marfă, de la un furnizor (opțional), cu avizul sau factura. */
export const receiveStock = async (ctx: ServiceContext, input: unknown): Promise<Result<StockWriteResult>> => {
  const allowed = requirePermission(ctx, 'stoc', 'create')
  if (!allowed.ok) return allowed
  const parsed = stockReceiptSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  return writeMovements(ctx, allowed.data, { kind: 'intrare', requestId: null, ...parsed.data })
}

/** „Ieșire”: a plecat marfă, eventual pentru o cerere. Stocul poate ieși negativ (se spune, nu se refuză). */
export const issueStock = async (ctx: ServiceContext, input: unknown): Promise<Result<StockWriteResult>> => {
  const allowed = requirePermission(ctx, 'stoc', 'create')
  if (!allowed.ok) return allowed
  const parsed = stockIssueSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  return writeMovements(ctx, allowed.data, { kind: 'iesire', supplierId: null, ...parsed.data })
}

// ——— Inventar ———

/**
 * „Inventar”: cât s-a numărat pe fiecare loc. Se scrie diferența față de stocul de acum (citit sub lacăt),
 * și 0 dacă se potrivește: și așa locul devine „numărat”. Un loc nu poate apărea de două ori.
 */
export const countStock = async (ctx: ServiceContext, input: unknown): Promise<Result<StockCountResult>> => {
  const allowed = requirePermission(ctx, 'stoc', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data
  const parsed = stockCountSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  const { lines: counts, note, submissionId } = parsed.data

  const seen = new Map<string, number>()
  const duplicates: Record<string, string> = {}
  counts.forEach((line, index) => {
    const key = stockKey(line.productId, line.lengthId)
    if (seen.has(key)) duplicates[`lines.${index}.counted`] = 'Locul ăsta apare de două ori. Scrie-l o singură dată, cu tot ce ai numărat.'
    else seen.set(key, index)
  })
  if (Object.keys(duplicates).length > 0) return invalid(STOCK_CHECK_LINES, duplicates)

  return guarded(() =>
    ctx.db.transaction(async (tx): Promise<Result<StockCountResult>> => {
      const earlier = await earlierSubmission(tx, submissionId, 'inventar', replayCount)
      if (earlier) return earlier

      const locked = await lockProducts(
        tx,
        counts.map((line) => line.productId),
      )
      const lengths = await lengthsOfProducts(tx, [...locked.keys()])
      const checked = checkTargets(
        counts.map((line) => ({ productId: line.productId, lengthId: line.lengthId, quantity: line.counted })),
        locked,
        lengths,
        // Și pe o lungime scoasă de la produs: așa se golește stocul rămas pe ea.
        { quantityField: 'counted', allowArchivedLength: true },
      )
      if (!checked.ok) return checked.failure
      // Sumele, într-o instrucțiune de după lacăt: văd tot ce s-a scris înainte de el.
      const levels = await stockLevels(tx, [...locked.keys()])

      const lines = checked.targets.map((target, index) => {
        const before = levels.get(stockKey(target.product.id, target.length?.id ?? null))?.quantity ?? 0
        const counted = counts[index]!.counted
        return { label: target.label, unit: target.unit, before, after: counted, delta: roundStock(counted - before) }
      })
      // Cât scria pe ecran când s-a numărat: dacă s-a schimbat între timp, diferența ar fi greșită.
      const changed: Record<string, string> = {}
      lines.forEach((line, index) => {
        const expected = counts[index]!.expected
        if (expected !== null && expected !== line.before) {
          const now = formatStockQuantity(line.before, line.unit)
          // „5 buc.” se termină deja cu punct.
          changed[`lines.${index}.counted`] =
            `Stocul s-a schimbat între timp: acum scrie ${now}${now.endsWith('.') ? '' : '.'} Verifică numărătoarea.`
        }
      })
      if (Object.keys(changed).length > 0) {
        return fail('conflict', 'Stocul s-a schimbat între timp. Verifică rândurile marcate și trimite din nou.', changed)
      }
      const rows = await tx
        .insert(stockMovements)
        .values(
          counts.map((line, index) => ({
            productId: line.productId,
            productLengthId: line.lengthId,
            kind: 'inventar' as const,
            quantity: lines[index]!.delta,
            countedQuantity: line.counted,
            note,
            submissionId,
            createdById: actor.id,
            createdAt: ctx.now,
          })),
        )
        .returning({ id: stockMovements.id })
      return ok({ movementIds: rows.map((row) => row.id), lines })
    }),
  )
}

// ——— Anulare ———

export const COUNTED_AFTER = 'După mișcarea asta s-a făcut un inventar. Numără din nou în loc să o anulezi.'

const laterCount = alias(stockMovements, 'later_count')
const laterUndo = alias(stockMovements, 'later_undo')

/**
 * „Anulează”: scrie opusul unei mișcări greșite (același produs și aceeași lungime, chiar dacă lungimea a
 * fost scoasă între timp de la produs). O mișcare se anulează o singură dată (și indexul unic o ține),
 * o anulare nu se anulează, iar un inventar care n-a schimbat nimic n-are ce anula.
 */
export const reverseStockMovement = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ movementId: number; label: string; quantity: number; unit: PriceUnit }>> => {
  const allowed = requirePermission(ctx, 'stoc', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data
  const parsed = stockReverseSchema.safeParse(input)
  if (!parsed.success) return invalid('Nu știm ce mișcare vrei să anulezi. Reîncarcă pagina.')
  const { movementId, note } = parsed.data

  return guarded(() =>
    ctx.db.transaction(async (tx) => {
      const [first] = await tx
        .select({ productId: stockMovements.productId })
        .from(stockMovements)
        .where(eq(stockMovements.id, movementId))
      if (!first) return notFound(MOVEMENT_GONE)
      const locked = await lockProducts(tx, [first.productId])
      const product = locked.get(first.productId)
      if (!product) return notFound(MOVEMENT_GONE)

      // Citită din nou, după lacăt: o anulare în aceeași clipă se vede acum.
      const [movement] = await tx.select().from(stockMovements).where(eq(stockMovements.id, movementId))
      if (!movement) return notFound(MOVEMENT_GONE)
      if (movement.kind === 'anulare') {
        return invalid('O anulare nu se mai anulează. Dacă a fost greșită, fă o intrare sau o ieșire nouă.')
      }
      if (movement.quantity === 0) {
        return invalid('Numărătoarea asta n-a schimbat stocul (s-a numărat cât scria), deci nu e nimic de anulat.')
      }
      const [undo] = await tx
        .select({ createdAt: stockMovements.createdAt })
        .from(stockMovements)
        .where(eq(stockMovements.reversesId, movementId))
      if (undo) {
        return conflict(`Mișcarea a fost deja anulată (${formatDate(undo.createdAt)}, ${formatTime(undo.createdAt)}). Reîncarcă pagina.`)
      }
      // Un inventar de după ea (neanulat) a stabilit deja stocul locului: anularea l-ar strica.
      const [later] = await tx
        .select({ id: laterCount.id })
        .from(laterCount)
        .leftJoin(laterUndo, eq(laterUndo.reversesId, laterCount.id))
        .where(
          and(
            eq(laterCount.productId, movement.productId),
            movement.productLengthId === null
              ? isNull(laterCount.productLengthId)
              : eq(laterCount.productLengthId, movement.productLengthId),
            eq(laterCount.kind, 'inventar'),
            gt(laterCount.id, movement.id),
            isNull(laterUndo.id),
          ),
        )
        .limit(1)
      if (later) return conflict(COUNTED_AFTER)

      const lengths = movement.productLengthId === null ? new Map() : await lengthsOfProducts(tx, [product.id])
      const length = movement.productLengthId === null ? null : (lengths.get(movement.productLengthId) ?? null)
      const quantity = roundStock(-movement.quantity)
      const [row] = await tx
        .insert(stockMovements)
        .values({
          productId: movement.productId,
          productLengthId: movement.productLengthId,
          kind: 'anulare',
          quantity,
          reversesId: movement.id,
          // Rămâne legată de aceeași cerere și de același furnizor: ce s-a scos pentru o cerere se adună corect.
          requestId: movement.requestId,
          supplierId: movement.supplierId,
          reference: movement.reference,
          note,
          createdById: actor.id,
          createdAt: ctx.now,
        })
        .returning({ id: stockMovements.id })
      return ok({ movementId: row!.id, label: targetLabel(product, length), quantity, unit: stockUnit(product) })
    }),
  )
}

// ——— Stocul minim ———

export type SavedMinimum = { removed: boolean; version: number | null }

/**
 * Pune, schimbă sau scoate (gol) stocul minim pe (produs, lungime). Schimbarea și scoaterea cer
 * versiunea minimului văzut pe ecran. Istoricul (entity `stock`, pe produs) spune tot în propoziție.
 */
export const setStockMinimum = async (ctx: ServiceContext, input: unknown): Promise<Result<SavedMinimum>> => {
  const allowed = requirePermission(ctx, 'stoc', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data
  const parsed = stockMinimumSchema.safeParse(input)
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error)
    return invalid(fields.minQuantity ?? 'Nu știm unde vrei să pui minimul. Reîncarcă pagina.', fields)
  }
  const { productId, lengthId, minQuantity, version } = parsed.data

  return guarded(() =>
    ctx.db.transaction(async (tx): Promise<Result<SavedMinimum>> => {
      const locked = await lockProducts(tx, [productId])
      const lengths = await lengthsOfProducts(tx, [productId])
      // Pentru scoatere, lungimea poate fi deja scoasă de la produs.
      const checked = checkTargets([{ productId, lengthId, quantity: minQuantity ?? 1 }], locked, lengths, {
        quantityField: 'minQuantity',
        allowArchivedLength: minQuantity === null,
      })
      if (!checked.ok) {
        const message = Object.values(checked.failure.error.fields ?? {})[0] ?? STOCK_CHECK_LINES
        const field = Object.keys(checked.failure.error.fields ?? {})[0]?.split('.').at(-1) ?? 'minQuantity'
        return fail(checked.failure.error.code, message, { [field]: message })
      }
      const target = checked.targets[0]!
      const place = target.length ? ` la ${formatLength(target.length.lengthM)}` : ''

      const [existing] = await tx
        .select()
        .from(stockMinimums)
        .where(
          and(
            eq(stockMinimums.productId, productId),
            lengthId === null ? isNull(stockMinimums.productLengthId) : eq(stockMinimums.productLengthId, lengthId),
          ),
        )
        .for('update')

      const audit = (action: 'create' | 'update' | 'delete', summary: string, from: number | null, to: number | null) =>
        writeAudit(tx, {
          actorId: actor.id,
          entity: 'stock',
          entityId: productId,
          action,
          summary,
          changes: {
            minQuantity: { from, to },
            ...(target.length ? { lengthM: { from: target.length.lengthM, to: target.length.lengthM } } : {}),
          },
          at: ctx.now,
        })
      const amount = (value: number) => formatStockQuantity(value, target.unit)
      // „10 buc.” se termină deja cu punct.
      const sentence = (text: string) => (text.endsWith('.') ? text : `${text}.`)

      if (!existing) {
        if (version !== null) return conflict(MINIMUM_CONFLICT)
        if (minQuantity === null) return ok({ removed: true, version: null })
        const [row] = await tx
          .insert(stockMinimums)
          .values({ productId, productLengthId: lengthId, minQuantity, updatedAt: ctx.now, updatedById: actor.id })
          .returning({ version: stockMinimums.version })
        await audit('create', sentence(`A pus stocul minim${place}: ${amount(minQuantity)}`), null, minQuantity)
        return ok({ removed: false, version: row!.version })
      }

      if (version === null || existing.version !== version) return conflict(MINIMUM_CONFLICT)
      if (minQuantity === null) {
        await tx.delete(stockMinimums).where(eq(stockMinimums.id, existing.id))
        await audit('delete', `A scos stocul minim${place} (era ${amount(existing.minQuantity)}).`, existing.minQuantity, null)
        return ok({ removed: true, version: null })
      }
      if (existing.minQuantity === minQuantity) return ok({ removed: false, version: existing.version })
      const [row] = await tx
        .update(stockMinimums)
        .set({ minQuantity, version: sql`${stockMinimums.version} + 1`, updatedAt: ctx.now, updatedById: actor.id })
        .where(and(eq(stockMinimums.id, existing.id), eq(stockMinimums.version, version)))
        .returning({ version: stockMinimums.version })
      if (!row) throw new Error(MINIMUM_CONFLICT)
      await audit(
        'update',
        sentence(`A schimbat stocul minim${place}: ${amount(existing.minQuantity)} → ${amount(minQuantity)}`),
        existing.minQuantity,
        minQuantity,
      )
      return ok({ removed: false, version: row.version })
    }),
  )
}
