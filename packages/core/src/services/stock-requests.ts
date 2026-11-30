/**
 * „Scade marfa unei cereri”: alegi cererea, iar rândurile ei care se potrivesc cu produse (și lungimi) din
 * stoc vin completate în formularul de ieșire. Omul verifică și confirmă cantitățile; nimic nu se scade
 * singur (o cerere „A cumpărat” nu atinge stocul).
 *
 * Ce s-a scos deja pentru cerere (ieșiri legate de ea, minus anulările) se scade din rândurile ei, în ordine,
 * ca aceeași marfă să nu fie propusă de două ori.
 *
 * Drept: „Adaugă” la Stoc și „Vede” la Cereri. Citește cererile direct din bază (nu prin serviciile
 * cererilor), doar ce trebuie aici: numele clientului, pasul, rândurile.
 */
import { productLengths, quoteRequestItems, quoteRequests, stockMovements } from '@mateka/db/schema'
import type { PriceUnit, QuoteStage } from '@mateka/db/values'
import { and, asc, desc, eq, inArray, like, or, sql, type SQL } from 'drizzle-orm'

import { formatNumber } from '../format'
import { formatLength } from '../forms/products'
import { formatStockQuantity, roundStock, STOCK_UNIT_LABELS, wholeUnit } from '../forms/stock'
import { likeContains, searchTerms } from '../search'
import { notFound, ok, parseId, requirePermission, type Result, type ServiceContext } from './context'
import { stockPickerProductsByIds, type StockPickerProduct } from './stock'
import { stockKey, targetLabel } from './stock-shared'

export type StockRequestOption = {
  id: number
  name: string
  stage: QuoteStage
  createdAt: Date
  lineCount: number
  /** S-a scos deja marfă pentru ea (o ieșire legată, neanulată). */
  issued: boolean
}

export type StockRequestLine = {
  itemId: number
  /** Cum scrie în cerere („Dulap 5x15 · 4 m”) și cât („20 buc.”). */
  label: string
  requested: string
  /** Produsul din stoc (cu lungimile și stocul lor), dacă rândul e legat de unul. */
  product: StockPickerProduct | null
  lengthId: number | null
  /** Cât se propune de scăzut; null când omul trebuie să scrie el. */
  quantity: number | null
  /** De ce nu se poate completa singur (rând scris de mână, lungime care nu mai e, altă unitate, deja scos). */
  problem: string | null
  /** Pentru rândul ăsta s-a scos deja tot (nu mai intră în formular). */
  fullyIssued: boolean
}

export type StockRequestLines = {
  request: { id: number; name: string; stage: QuoteStage }
  lines: StockRequestLine[]
  /** Ce s-a scos deja pentru cererea asta (după anulări), pe loc. */
  alreadyIssued: { label: string; quantity: number; unit: PriceUnit; text: string }[]
}

const REQUEST_NOT_FOUND = 'Cererea nu mai există. Poate a șters-o cineva între timp.'
export const STOCK_REQUEST_LIMIT = 20

const allowed = (ctx: ServiceContext) => {
  const stock = requirePermission(ctx, 'stoc', 'create')
  if (!stock.ok) return stock
  return requirePermission(ctx, 'cereri', 'read')
}

/**
 * Cererile din care se poate scădea marfa: după număr („12”, „#12”) sau nume, telefon, rânduri. Fără
 * text, întâi cele „A cumpărat”, cele mai noi primele.
 */
export const searchRequestsForStock = async (
  ctx: ServiceContext,
  query: string | null | undefined,
): Promise<Result<StockRequestOption[]>> => {
  const check = allowed(ctx)
  if (!check.ok) return check

  const text = (query ?? '').trim()
  const number = /^#?\d{1,10}$/.test(text) ? parseId(text.replace('#', '')) : null
  const terms = searchTerms(text)
  const conditions: SQL[] = []
  if (number !== null) conditions.push(eq(quoteRequests.id, number))
  if (terms.length > 0) conditions.push(and(...terms.map((term) => like(quoteRequests.searchText, likeContains(term))))!)
  if (text && conditions.length === 0) return ok([])

  const rows = await ctx.db
    .select({
      id: quoteRequests.id,
      name: quoteRequests.name,
      stage: quoteRequests.stage,
      createdAt: quoteRequests.createdAt,
      // Scris de mână, cu numele tabelelor: în subinterogare, „id” fără tabel ar fi al altui rând.
      lineCount: sql<number>`(select count(*)::int from quote_request_items qi where qi.request_id = "quote_requests"."id")`,
      issued: sql<boolean>`exists (select 1 from stock_movements sm where sm.request_id = "quote_requests"."id" and sm.kind = 'iesire'
        and not exists (select 1 from stock_movements r where r.reverses_id = sm.id))`,
    })
    .from(quoteRequests)
    .where(conditions.length > 0 ? or(...conditions) : undefined)
    .orderBy(desc(sql`${quoteRequests.stage} = 'castigata'`), desc(quoteRequests.stageChangedAt), desc(quoteRequests.id))
    .limit(STOCK_REQUEST_LIMIT)
  return ok(rows.map((row) => ({ ...row, lineCount: Number(row.lineCount), issued: Boolean(row.issued) })))
}

const lengthKey = (meters: number) => Math.round(meters * 100)

/** Rândurile unei cereri, potrivite cu stocul, plus ce s-a scos deja pentru ea. */
export const requestLinesForStock = async (ctx: ServiceContext, id: unknown): Promise<Result<StockRequestLines>> => {
  const check = allowed(ctx)
  if (!check.ok) return check
  const requestId = parseId(id)
  if (requestId === null) return notFound(REQUEST_NOT_FOUND)

  const [request] = await ctx.db
    .select({ id: quoteRequests.id, name: quoteRequests.name, stage: quoteRequests.stage })
    .from(quoteRequests)
    .where(eq(quoteRequests.id, requestId))
  if (!request) return notFound(REQUEST_NOT_FOUND)

  const items = await ctx.db
    .select({
      id: quoteRequestItems.id,
      kind: quoteRequestItems.kind,
      productId: quoteRequestItems.productId,
      label: quoteRequestItems.label,
      lengthM: quoteRequestItems.lengthM,
      quantity: quoteRequestItems.quantity,
      unit: quoteRequestItems.unit,
    })
    .from(quoteRequestItems)
    .where(eq(quoteRequestItems.requestId, requestId))
    .orderBy(asc(quoteRequestItems.position), asc(quoteRequestItems.id))

  const productIds = items.map((item) => item.productId).filter((value): value is number => value !== null)
  const issuedRows = await ctx.db
    .select({
      productId: stockMovements.productId,
      lengthId: stockMovements.productLengthId,
      lengthM: productLengths.lengthM,
      quantity: sql<string>`sum(${stockMovements.quantity})`,
    })
    .from(stockMovements)
    .leftJoin(productLengths, eq(productLengths.id, stockMovements.productLengthId))
    .where(and(eq(stockMovements.requestId, requestId), inArray(stockMovements.kind, ['iesire', 'anulare'])))
    .groupBy(stockMovements.productId, stockMovements.productLengthId, productLengths.lengthM)
  const products = new Map(
    (await stockPickerProductsByIds(ctx.db, [...productIds, ...issuedRows.map((row) => row.productId)])).map((product) => [
      product.id,
      product,
    ]),
  )

  const matched = items.map((item): StockRequestLine => {
    const unitText = item.unit ? STOCK_UNIT_LABELS[item.unit] : 'buc.'
    const base = {
      itemId: item.id,
      label: item.label,
      requested: `${formatNumber(item.quantity, 3)} ${unitText}`,
      fullyIssued: false,
    }
    const product = item.productId === null ? undefined : products.get(item.productId)
    if (!product) {
      return {
        ...base,
        product: null,
        lengthId: null,
        quantity: null,
        problem: 'Rând scris de mână, fără produs din catalog. Dacă vrei să-l scazi, adaugă produsul ca rând nou.',
      }
    }
    if (product.kind === 'lumber') {
      const whole = Number.isInteger(item.quantity)
      if (item.lengthM === null) {
        return { ...base, product, lengthId: null, quantity: whole ? item.quantity : null, problem: 'Cererea nu spune lungimea. Alege-o.' }
      }
      const length = product.lengths.find((option) => lengthKey(option.lengthM) === lengthKey(item.lengthM!))
      if (!length) {
        return {
          ...base,
          product,
          lengthId: null,
          quantity: whole ? item.quantity : null,
          problem: `Lungimea de ${formatLength(item.lengthM)} nu e la produs. Alege alta sau scoate rândul.`,
        }
      }
      return {
        ...base,
        product,
        lengthId: length.id,
        quantity: whole ? item.quantity : null,
        problem: whole ? null : 'Cantitatea din cerere nu e în bucăți întregi. Scrie câte bucăți scazi.',
      }
    }
    const requestUnit = item.unit ?? 'buc'
    if (requestUnit !== product.unit) {
      return {
        ...base,
        product,
        lengthId: null,
        quantity: null,
        problem: `În cerere e în ${STOCK_UNIT_LABELS[requestUnit]}, stocul se ține în ${STOCK_UNIT_LABELS[product.unit]}. Scrie cât scazi, în ${STOCK_UNIT_LABELS[product.unit]}.`,
      }
    }
    if (wholeUnit(product.unit) && !Number.isInteger(item.quantity)) {
      return { ...base, product, lengthId: null, quantity: null, problem: 'Cantitatea din cerere nu e un număr întreg. Scrie cât scazi.' }
    }
    return { ...base, product, lengthId: null, quantity: item.quantity, problem: null }
  })

  // Ce s-a scos deja pe fiecare loc se scade din rândurile cererii, în ordinea lor.
  const issuedLeft = new Map(issuedRows.map((row) => [stockKey(row.productId, row.lengthId), roundStock(-Number(row.quantity))]))
  const lines = matched.map((line): StockRequestLine => {
    if (!line.product || line.quantity === null || (line.product.kind === 'lumber' && line.lengthId === null)) return line
    const key = stockKey(line.product.id, line.lengthId)
    const issued = issuedLeft.get(key) ?? 0
    if (issued <= 0) return line
    const taken = Math.min(issued, line.quantity)
    issuedLeft.set(key, roundStock(issued - taken))
    const rest = roundStock(line.quantity - taken)
    const unit = line.product.unit
    if (rest === 0) {
      return { ...line, quantity: null, fullyIssued: true, problem: `S-a scos deja tot (${formatStockQuantity(taken, unit)}).` }
    }
    return { ...line, quantity: rest, problem: `S-a scos deja ${formatStockQuantity(taken, unit)}; rămân ${formatStockQuantity(rest, unit)}` }
  })

  const alreadyIssued = issuedRows
    .map((row) => {
      const product = products.get(row.productId)
      const unit = product ? product.unit : 'buc'
      const quantity = roundStock(-Number(row.quantity))
      return {
        label: product ? targetLabel(product, row.lengthM === null ? null : { lengthM: row.lengthM }) : 'Produs șters',
        quantity,
        unit,
        text: formatStockQuantity(quantity, unit),
      }
    })
    .filter((row) => row.quantity !== 0)

  return ok({ request, lines, alreadyIssued })
}

