/**
 * Rândurile unei cereri și oferta în lucru: adăugare (produs ales din căutare, cherestea cu lungimea, sau
 * scris de mână), schimbarea cantității, a prețului și a felului prețului, scoaterea unui rând, apoi
 * transportul, zilele și mesajul ofertei.
 *
 * La fiecare schimbare: cererea blocată cu versiunea văzută, rândurile recalculate (`planRequest`, cu
 * calculele din forms/requests), totalurile și versiunea nouă, istoricul în aceeași tranzacție. Totul se
 * verifică înainte de prima scriere. Rândurile se schimbă pe loc (id-ul rămâne), nu se scriu din nou.
 * Cere „Modifică” la Cereri. Doar pe server.
 */
import type { DbOrTx } from '@mateka/db'
import { productLengths, products, quoteRequestItems } from '@mateka/db/schema'
import type { AuditChanges, PriceBasis } from '@mateka/db/values'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { z } from 'zod'

import { writeAudit } from '../audit'
import { formatLei, formatNumber } from '../format'
import {
  formatSection,
  lumberLineLabel,
  catalogPriceSuggestion,
  offerFieldsSchema,
  priceAfterPercent,
  REQUEST_LIMITS,
  requestLineChangeSchema,
  requestLineSchema,
  type RequestLineInput,
} from '../forms/requests'
import { joinRo } from '../forms/products'
import {
  conflict,
  idSchema,
  invalid,
  invalidInput,
  notFound,
  ok,
  requirePermission,
  type Result,
  type ServiceContext,
} from './context'
import {
  inTransaction,
  loadItems,
  lockRequest,
  planRequest,
  REQUEST_BAD_REFERENCE,
  REQUEST_TOO_LARGE,
  writePlan,
  type PlannedItem,
  type RequestItemRow,
} from './requests-shared'

export const LINE_GONE = 'Rândul nu mai e în cerere. Poate l-a scos cineva între timp. Reîncarcă pagina.'
export const PRODUCT_UNAVAILABLE = 'Produsul ales nu mai e în vânzare (sau a fost șters). Caută-l din nou sau alege altul.'
const CHECK_FIELDS = 'Verifică ce e marcat cu roșu și încearcă din nou.'

const refSchema = z.object({ requestId: idSchema, version: idSchema })

/** Un rând nou, gata de scris (fără cerere, poziție și valorile calculate). */
export type NewLine = Omit<RequestItemRow, 'id' | 'requestId' | 'position' | 'volumeM3' | 'lineTotalBani'>

/** Cu ce se vede rândul în istoric: „Dulap 5 × 15 cm · 4 m”. */
const lineName = (label: string) => `„${label}”`

/**
 * O lungime scoasă de la produs (`product_lengths.archivedAt`, păstrată doar pentru mișcările de stoc vechi)
 * nu se mai pune pe un rând nou. O lungime scrisă de mână, care n-a fost niciodată a produsului, rămâne
 * permisă (ca până acum); rândurile vechi își păstrează lungimea copiată.
 */
const archivedLengthMessage = async (db: DbOrTx, productId: number, lengthM: number): Promise<string | null> => {
  const archived = await db
    .select({ lengthM: productLengths.lengthM })
    .from(productLengths)
    .where(and(eq(productLengths.productId, productId), isNotNull(productLengths.archivedAt)))
  const match = archived.find((row) => Math.abs(row.lengthM - lengthM) < 0.001)
  return match ? `Lungimea de ${formatNumber(match.lengthM, 2)} m nu se mai vinde la produsul ăsta. Alege altă lungime.` : null
}

/**
 * Rândul nou, din ce a ales omul: produsul se recitește din bază (să existe și să nu fie scos din vânzare;
 * poate fi ascuns de pe site), eticheta și dimensiunile vin din produs. Rândul pornește fără preț dacă omul
 * n-a scris unul (prețul din catalog e doar o sugestie, pe pagina cererii). Bucățile de cherestea sunt întregi.
 */
export const resolveLine = async (
  db: DbOrTx,
  line: RequestLineInput,
  actorId: string | null,
  field = 'line',
): Promise<Result<NewLine>> => {
  const fieldError = (name: string, message: string) => invalid(CHECK_FIELDS, { [`${field}.${name}`]: message })
  const wholePieces = (quantity: number) =>
    Number.isInteger(quantity) && quantity <= REQUEST_LIMITS.maxPieces
      ? null
      : fieldError('quantity', `La cherestea scrie câte bucăți, un număr întreg (cel mult ${REQUEST_LIMITS.maxPieces}).`)

  if (line.source === 'product') {
    const [product] = await db
      .select({
        id: products.id,
        title: products.title,
        kind: products.kind,
        lumberType: products.lumberType,
        thicknessCm: products.thicknessCm,
        widthCm: products.widthCm,
        priceBani: products.priceBani,
        priceUnit: products.priceUnit,
      })
      .from(products)
      .where(and(eq(products.id, line.productId), isNull(products.archivedAt)))
    if (!product) return conflict(PRODUCT_UNAVAILABLE)

    if (product.kind === 'lumber') {
      if (!product.thicknessCm || !product.widthCm) {
        return invalid('Cheresteaua aleasă nu are grosimea și lățimea scrise. Completează-le la produs sau scrie rândul de mână.')
      }
      if (line.lengthM === undefined) return fieldError('lengthM', 'Alege lungimea.')
      const archived = await archivedLengthMessage(db, product.id, line.lengthM)
      if (archived) return fieldError('lengthM', archived)
      const pieces = wholePieces(line.quantity)
      if (pieces) return pieces
      const catalog = catalogPriceSuggestion(product.kind, product.priceUnit, product.priceBani)
      return ok({
        kind: 'lumber',
        productId: product.id,
        label: lumberLineLabel({
          lumberType: product.lumberType,
          thicknessCm: product.thicknessCm,
          widthCm: product.widthCm,
          lengthM: line.lengthM,
        }),
        thicknessCm: product.thicknessCm,
        widthCm: product.widthCm,
        lengthM: line.lengthM,
        quantity: line.quantity,
        unit: null,
        // Fără preț, dacă omul n-a scris unul: prețul din catalog apare doar ca sugestie lângă rând.
        unitPriceBani: line.unitPrice ?? null,
        priceBasis: line.priceBasis ?? catalog.suggestedBasis,
        listUnitPriceBani: null,
        addedById: actorId,
      })
    }
    return ok({
      kind: 'product',
      productId: product.id,
      label: product.title,
      thicknessCm: null,
      widthCm: null,
      lengthM: null,
      quantity: line.quantity,
      unit: product.priceUnit ?? 'buc',
      unitPriceBani: line.unitPrice ?? null,
      priceBasis: 'm3',
      listUnitPriceBani: null,
      addedById: actorId,
    })
  }

  // Scris de mână.
  if (line.kind === 'lumber') {
    if (line.thicknessCm === undefined) return fieldError('thicknessCm', 'Scrie grosimea în cm, de exemplu 2,5.')
    if (line.widthCm === undefined) return fieldError('widthCm', 'Scrie lățimea în cm, de exemplu 15.')
    const pieces = wholePieces(line.quantity)
    if (pieces) return pieces
    return ok({
      kind: 'lumber',
      productId: null,
      label:
        line.label ||
        lumberLineLabel({ lumberType: null, thicknessCm: line.thicknessCm, widthCm: line.widthCm, lengthM: line.lengthM }),
      thicknessCm: line.thicknessCm,
      widthCm: line.widthCm,
      lengthM: line.lengthM ?? null,
      quantity: line.quantity,
      unit: null,
      unitPriceBani: line.unitPrice ?? null,
      priceBasis: line.priceBasis ?? 'm3',
      listUnitPriceBani: null,
      addedById: actorId,
    })
  }
  if (!line.label) return fieldError('label', 'Scrie ce produs e, de exemplu „Cuie 100 mm”.')
  return ok({
    kind: 'product',
    productId: null,
    label: line.label,
    thicknessCm: null,
    widthCm: null,
    lengthM: null,
    quantity: line.quantity,
    unit: line.unit ?? 'buc',
    unitPriceBani: line.unitPrice ?? null,
    priceBasis: 'm3',
    // Fără preț standard: reducerea o pune omul, pe pagina cererii.
    listUnitPriceBani: null,
    addedById: actorId,
  })
}

const asPlanned = (line: NewLine, requestId: number, position: number): PlannedItem => ({
  ...line,
  id: 0,
  requestId,
  position,
  volumeM3: null,
  lineTotalBani: null,
})

// ——— Adăugarea unui rând ———

/**
 * Adaugă un rând la cerere (`input.line`, vezi `requestLineSchema`), la sfârșitul listei, cu „adăugat de”
 * colegul care l-a scris. Întoarce id-ul rândului și versiunea nouă a cererii.
 */
export const addRequestLine = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ itemId: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const parsed = requestLineSchema.safeParse((input as { line?: unknown }).line)
  if (!parsed.success) return invalidInput(parsed.error)
  const { requestId, version } = ref.data

  return inTransaction(
    ctx.db,
    async (tx): Promise<Result<{ itemId: number; version: number }>> => {
      const locked = await lockRequest(tx, requestId, version)
      if (!locked.ok) return locked
      const request = locked.data
      const stored = await loadItems(tx, requestId)
      if (stored.length >= REQUEST_LIMITS.lines) {
        return invalid(`Cererea are deja ${REQUEST_LIMITS.lines} de rânduri. Fă o cerere nouă pentru restul.`)
      }
      const resolved = await resolveLine(tx, parsed.data, actor.id)
      if (!resolved.ok) return resolved

      const position = stored.reduce((highest, item) => Math.max(highest, item.position + 1), 0)
      const plan = planRequest(request, stored, [...stored, asPlanned(resolved.data, requestId, position)])
      if (plan.computed.tooLarge) return invalid(REQUEST_TOO_LARGE)
      const added = plan.computed.items.at(-1)!

      const [item] = await tx
        .insert(quoteRequestItems)
        .values({
          ...resolved.data,
          requestId,
          position,
          volumeM3: added.volumeM3,
          lineTotalBani: added.lineTotalBani,
        })
        .returning({ id: quoteRequestItems.id })
      const nextVersion = await writePlan(tx, request, plan, ctx.now)
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'quote_request',
        entityId: requestId,
        action: 'update',
        summary: `A adăugat rândul ${lineName(resolved.data.label)} la cererea lui „${request.name}”.`,
        changes: {
          items: {
            from: null,
            to: {
              itemId: item!.id,
              label: resolved.data.label,
              quantity: resolved.data.quantity,
              unitPriceBani: resolved.data.unitPriceBani,
            },
          },
        },
        at: ctx.now,
      })
      return ok({ itemId: item!.id, version: nextVersion })
    },
    { retry: true },
  )
}

// ——— Schimbarea unui rând ———

const LINE_FIELD_WORDS = {
  quantity: 'cantitatea',
  unitPriceBani: 'prețul',
  listUnitPriceBani: 'prețul standard',
  priceBasis: 'felul prețului',
  lengthM: 'lungimea',
  label: 'descrierea',
} as const

/** „ · 4 m” din eticheta unui rând de cherestea (gol fără lungime). */
const lengthSuffix = (lengthM: number | null): string => (lengthM ? ` · ${formatNumber(lengthM, 2)} m` : '')

/** Aplică schimbarea pe rândul din memorie; un mesaj pe câmp dacă nu se potrivește cu felul rândului. */
const applyChange = (
  item: RequestItemRow,
  change: z.output<typeof requestLineChangeSchema>,
): Result<{ next: PlannedItem; changes: AuditChanges }> => {
  const next: PlannedItem = { ...item }
  if (change.quantity !== undefined) {
    if (item.kind === 'lumber' && (!Number.isInteger(change.quantity) || change.quantity > REQUEST_LIMITS.maxPieces)) {
      return invalid(CHECK_FIELDS, {
        quantity: `La cherestea scrie câte bucăți, un număr întreg (cel mult ${REQUEST_LIMITS.maxPieces}).`,
      })
    }
    next.quantity = change.quantity
  }
  if (change.unitPrice !== undefined) next.unitPriceBani = change.unitPrice
  if (change.listUnitPrice !== undefined) next.listUnitPriceBani = change.listUnitPrice
  if (change.priceBasis !== undefined && item.kind === 'lumber') next.priceBasis = change.priceBasis
  // Prețul standard e pe același fel ca prețul (m³ sau bucată): cu alt fel nu mai înseamnă nimic, deci se
  // golește, dacă nu vine unul nou odată cu schimbarea.
  if (next.priceBasis !== item.priceBasis && change.listUnitPrice === undefined) next.listUnitPriceBani = null
  if (change.lengthM !== undefined) {
    if (item.kind !== 'lumber') return invalid(CHECK_FIELDS, { lengthM: 'Lungimea se pune doar la cherestea.' })
    next.lengthM = change.lengthM
    // Eticheta făcută din dimensiuni („Dulap 5 × 15 cm · 4 m”) își schimbă și ea lungimea; una scrisă de
    // om altfel rămâne cum e.
    if (change.label === undefined) {
      // Și forma rândurilor copiate din Payload: „· 4.5 m” (cu punct).
      const oldSuffix = [lengthSuffix(item.lengthM), item.lengthM ? ` · ${String(item.lengthM)} m` : ''].find(
        (suffix) => suffix && item.label.endsWith(suffix),
      )
      if (oldSuffix) {
        next.label = `${item.label.slice(0, -oldSuffix.length)}${lengthSuffix(change.lengthM)}`
      } else if (!item.lengthM && item.thicknessCm && item.widthCm && item.label.endsWith(formatSection(item.thicknessCm, item.widthCm))) {
        next.label = `${item.label}${lengthSuffix(change.lengthM)}`
      }
    }
  }
  if (change.label !== undefined) next.label = change.label

  const changes: AuditChanges = {}
  for (const key of ['quantity', 'unitPriceBani', 'listUnitPriceBani', 'priceBasis', 'lengthM', 'label'] as const) {
    if (item[key] !== next[key]) changes[key] = { from: item[key], to: next[key] }
  }
  return ok({ next, changes })
}

/**
 * Schimbă un rând: cantitatea, prețul (lei; gol = fără preț), pe ce e prețul (cherestea: m³ / bucată),
 * lungimea (cherestea) sau descrierea. Doar ce s-a trimis. `input` = `{ requestId, version, itemId, … }`.
 */
export const updateRequestLine = async (ctx: ServiceContext, input: unknown): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.extend({ itemId: idSchema }).safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const parsed = requestLineChangeSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  const { requestId, version, itemId } = ref.data

  return inTransaction(ctx.db, async (tx): Promise<Result<{ version: number }>> => {
    const locked = await lockRequest(tx, requestId, version)
    if (!locked.ok) return locked
    const request = locked.data
    const stored = await loadItems(tx, requestId)
    const item = stored.find((candidate) => candidate.id === itemId)
    if (!item) return notFound(LINE_GONE)

    const applied = applyChange(item, parsed.data)
    if (!applied.ok) return applied
    const { next, changes } = applied.data
    if (Object.keys(changes).length === 0) return ok({ version: request.version })
    // O lungime nouă pe un rând de cherestea din catalog: nici ea nu poate fi una scoasă de la produs.
    if (changes.lengthM && item.productId !== null && next.lengthM !== null) {
      const archived = await archivedLengthMessage(tx, item.productId, next.lengthM)
      if (archived) return invalid(CHECK_FIELDS, { lengthM: archived })
    }

    const plan = planRequest(
      request,
      stored,
      stored.map((candidate) => (candidate.id === itemId ? next : candidate)),
    )
    if (plan.computed.tooLarge) return invalid(REQUEST_TOO_LARGE)

    const nextVersion = await writePlan(tx, request, plan, ctx.now)
    const words = Object.keys(changes).map((key) => LINE_FIELD_WORDS[key as keyof typeof LINE_FIELD_WORDS])
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: requestId,
      action: 'update',
      summary: `A schimbat rândul ${lineName(next.label)}: ${joinRo(words)}.`,
      changes: { itemId: { from: itemId, to: itemId }, ...changes },
      at: ctx.now,
    })
    return ok({ version: nextVersion })
  })
}

/** Scoate un rând din cerere. `input` = `{ requestId, version, itemId }`. */
export const removeRequestLine = async (ctx: ServiceContext, input: unknown): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.extend({ itemId: idSchema }).safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const { requestId, version, itemId } = ref.data

  return inTransaction(ctx.db, async (tx): Promise<Result<{ version: number }>> => {
    const locked = await lockRequest(tx, requestId, version)
    if (!locked.ok) return locked
    const request = locked.data
    const stored = await loadItems(tx, requestId)
    const item = stored.find((candidate) => candidate.id === itemId)
    if (!item) return notFound(LINE_GONE)

    const plan = planRequest(
      request,
      stored,
      stored.filter((candidate) => candidate.id !== itemId),
    )
    await tx.delete(quoteRequestItems).where(eq(quoteRequestItems.id, itemId))
    const nextVersion = await writePlan(tx, request, plan, ctx.now)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: requestId,
      action: 'update',
      summary: `A scos rândul ${lineName(item.label)} din cererea lui „${request.name}”.`,
      changes: {
        items: {
          from: {
            itemId,
            label: item.label,
            productId: item.productId,
            quantity: item.quantity,
            unitPriceBani: item.unitPriceBani,
            listUnitPriceBani: item.listUnitPriceBani,
            lineTotalBani: item.lineTotalBani,
          },
          to: null,
        },
      },
      at: ctx.now,
    })
    return ok({ version: nextVersion })
  })
}

// ——— Oferta în lucru ———

const OFFER_FIELD_WORDS = {
  offerDeliveryCostBani: 'transportul',
  offerValidDays: 'câte zile e bună',
  offerNote: 'mesajul pentru client',
  prices: 'prețurile',
} as const

/** O schimbare de preț pe un rând, în istoric: prețul, felul lui și prețul standard, de la → la. */
type PriceChange = {
  itemId: number
  label: string
  from: number | null
  to: number | null
  basisFrom: PriceBasis
  basisTo: PriceBasis
  listFrom: number | null
  listTo: number | null
}

/**
 * Oferta în lucru: transportul (lei; gol = încă necompletat, 0 = gratuit; intră în total doar la livrare),
 * câte zile e bună, mesajul pentru client și, opțional, pe rânduri (`prices`: prețul, felul lui, prețul
 * standard) sau reducerea în procente pe toate rândurile cu preț standard (`discountPercent`), toate odată.
 * Totalul ofertei se face singur (gol până are preț fiecare rând). `input` = `{ requestId, version, … }`.
 */
export const updateOffer = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ version: number; offerTotalBani: number | null }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const parsed = offerFieldsSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  const { requestId, version } = ref.data
  const fields = parsed.data

  return inTransaction(ctx.db, async (tx): Promise<Result<{ version: number; offerTotalBani: number | null }>> => {
    const locked = await lockRequest(tx, requestId, version)
    if (!locked.ok) return locked
    const request = locked.data
    const stored = await loadItems(tx, requestId)

    const patch = {
      ...(fields.deliveryCost !== undefined ? { offerDeliveryCostBani: fields.deliveryCost } : {}),
      ...(fields.validDays !== undefined ? { offerValidDays: fields.validDays } : {}),
      ...(fields.note !== undefined ? { offerNote: fields.note } : {}),
    }
    const changes: AuditChanges = {}
    for (const [key, value] of Object.entries(patch) as [keyof typeof patch, unknown][]) {
      if (request[key] !== value) changes[key] = { from: request[key], to: value }
    }

    const prices = new Map((fields.prices ?? []).map((price) => [price.itemId, price]))
    const priceChanges: PriceChange[] = []
    for (const itemId of prices.keys()) {
      if (!stored.some((item) => item.id === itemId)) return notFound(LINE_GONE)
    }
    const basisOf = (item: RequestItemRow) => {
      const sent = prices.get(item.id)?.priceBasis
      return item.kind === 'lumber' && sent ? sent : item.priceBasis
    }
    /** Prețul standard după schimbare: cel trimis; altfel cel de acum, golit dacă rândul își schimbă felul prețului. */
    const listPriceOf = (item: RequestItemRow): number | null => {
      const sent = prices.get(item.id)?.listUnitPrice
      if (sent !== undefined) return sent
      return basisOf(item) === item.priceBasis ? item.listUnitPriceBani : null
    }
    const percent = fields.discountPercent
    if (percent !== undefined && !stored.some((item) => listPriceOf(item) !== null)) {
      return invalid('Niciun rând nu are preț standard. Scrie întâi prețul standard pe rânduri, apoi pune reducerea.')
    }
    const items = stored.map((item): PlannedItem => {
      const price = prices.get(item.id)
      const listUnitPriceBani = listPriceOf(item)
      // Reducerea în procente, din prețul standard; un preț scris pe rând în aceeași schimbare are întâietate.
      const discounted = percent !== undefined && listUnitPriceBani !== null ? priceAfterPercent(listUnitPriceBani, percent) : undefined
      const next = {
        ...item,
        unitPriceBani: price?.unitPrice !== undefined ? price.unitPrice : (discounted ?? item.unitPriceBani),
        priceBasis: basisOf(item),
        listUnitPriceBani,
      }
      if (
        next.unitPriceBani !== item.unitPriceBani ||
        next.priceBasis !== item.priceBasis ||
        next.listUnitPriceBani !== item.listUnitPriceBani
      ) {
        priceChanges.push({
          itemId: item.id,
          label: item.label,
          from: item.unitPriceBani,
          to: next.unitPriceBani,
          basisFrom: item.priceBasis,
          basisTo: next.priceBasis,
          listFrom: item.listUnitPriceBani,
          listTo: next.listUnitPriceBani,
        })
      }
      return next
    })
    if (priceChanges.length > 0) changes.prices = { from: null, to: priceChanges }
    if (Object.keys(changes).length === 0) return ok({ version: request.version, offerTotalBani: request.offerTotalBani })

    const plan = planRequest(request, stored, items, patch)
    if (plan.computed.tooLarge) return invalid(REQUEST_TOO_LARGE)
    const nextVersion = await writePlan(tx, request, plan, ctx.now)
    const words = Object.keys(changes).map((key) => {
      if (key !== 'prices') return OFFER_FIELD_WORDS[key as keyof typeof OFFER_FIELD_WORDS]
      if (percent !== undefined) return `prețurile (reducere de ${formatNumber(percent, 2)}% din prețul standard)`
      // Doar prețurile standard schimbate: istoricul o spune pe nume.
      const onlyList = priceChanges.every((change) => change.from === change.to && change.basisFrom === change.basisTo)
      return onlyList ? 'prețurile standard' : OFFER_FIELD_WORDS.prices
    })
    const total = plan.computed.offerTotalBani
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: requestId,
      action: 'update',
      summary: `A schimbat oferta pentru „${request.name}”: ${joinRo(words)}.${total !== null ? ` Total: ${formatLei(total)}.` : ''}`,
      changes,
      at: ctx.now,
    })
    return ok({ version: nextVersion, offerTotalBani: total })
  })
}
