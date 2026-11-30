/**
 * Căutarea de produse pentru rândurile unei cereri (contract cu lucrătorul de la Cereri, ARHITECTURA.md).
 * Găsește produsele în vânzare (și cele ascunse de pe site, nu și cele scoase din vânzare), fără diacritice.
 *
 * Drept: cine poate schimba cereri (`cereri` „Modifică”) SAU cine vede produsele (`produse` „Vede”).
 * Prețul vine și la „Cere ofertă” (e prețul vostru, pentru ofertă), dacă a fost scris.
 *
 * Unitatea nu e niciodată goală acolo unde rândul de cerere are nevoie de ea: la un produs obișnuit,
 * `unit` = `priceUnit`, iar fără unitate scrisă, „buc”. La un produs cu prețul afișat, `priceUnit` are mereu
 * o valoare („buc” la produse, „m3” la cherestea, dacă lipsește din date vechi).
 */
import { productLengths, products } from '@mateka/db/schema'
import type { PriceUnit, ProductKind } from '@mateka/db/values'
import { and, asc, inArray, isNull, like, or, sql } from 'drizzle-orm'

import { can, isActive } from '../permissions'
import { searchTermPatterns, searchTerms } from '../search'
import { forbidden, ok, type Result, type ServiceContext } from './context'

export type PickerProduct = {
  id: number
  title: string
  kind: ProductKind
  /** Unitatea cantității pe rândul de cerere: la produse, `priceUnit` (implicit „buc”); la cherestea, null (bucăți). */
  unit: PriceUnit | null
  thicknessCm: number | null
  widthCm: number | null
  /** Lungimile pe care le aveți, crescător (doar la cherestea). */
  lengthsM: number[]
  /** Cu TVA, în bani, pe `priceUnit`; null dacă nu e scris. */
  priceBani: number | null
  /** Null doar la „Cere ofertă” fără unitate scrisă. */
  priceUnit: PriceUnit | null
}

/** Unitatea implicită când lipsește: bucata la produse, m³ la cherestea. */
const defaultUnit = (kind: ProductKind): PriceUnit => (kind === 'lumber' ? 'm3' : 'buc')

export const PICKER_DEFAULT_LIMIT = 20
export const PICKER_MAX_LIMIT = 50

const NO_RIGHT =
  'Îți lipsește dreptul „Modifică” la Cereri sau „Vede” la Produse. Cere-i unui administrator să ți-l dea.'

export const searchProductsForPicker = async (
  ctx: ServiceContext,
  query: string | null | undefined,
  options: { limit?: number } = {},
): Promise<Result<PickerProduct[]>> => {
  const actor = ctx.actor
  if (!actor || !isActive(actor)) return forbidden('Nu mai ești în cont (sau contul tău a fost oprit). Intră din nou.')
  if (!can(actor, 'cereri', 'update') && !can(actor, 'produse', 'read')) return forbidden(NO_RIGHT)

  const limit = Math.min(Math.max(Math.trunc(options.limit ?? PICKER_DEFAULT_LIMIT) || PICKER_DEFAULT_LIMIT, 1), PICKER_MAX_LIMIT)
  const terms = searchTerms(query)
  // Fiecare cuvânt: oriunde, sau după rădăcină (pluralul și forma articulată: „pavele” găsește „Pavaj”).
  const conditions = [
    isNull(products.archivedAt),
    ...terms.map((term) => or(...searchTermPatterns(term).map((pattern) => like(products.searchText, pattern)))),
  ]
  // Întâi cele al căror nume începe cu primul cuvânt căutat („dulap” înaintea lui „șipcă de dulap”).
  const startsFirst = terms[0]
    ? sql`case when ${products.searchText} like ${`${terms[0].replace(/[\\%_]/g, '\\$&')}%`} then 0 else 1 end`
    : sql`0`

  const rows = await ctx.db
    .select({
      id: products.id,
      title: products.title,
      kind: products.kind,
      thicknessCm: products.thicknessCm,
      widthCm: products.widthCm,
      priceBani: products.priceBani,
      priceUnit: products.priceUnit,
      saleMode: products.saleMode,
    })
    .from(products)
    .where(and(...conditions))
    .orderBy(asc(startsFirst), asc(sql`lower(${products.title})`), asc(products.id))
    .limit(limit)
  if (rows.length === 0) return ok([])

  const lengths = await ctx.db
    .select({ productId: productLengths.productId, lengthM: productLengths.lengthM })
    .from(productLengths)
    .where(
      and(
        inArray(
          productLengths.productId,
          rows.map((row) => row.id),
        ),
        // Fără lungimile scoase de la produs (păstrate doar pentru stocul vechi).
        isNull(productLengths.archivedAt),
      ),
    )
    .orderBy(asc(productLengths.lengthM))
  const lengthsOf = new Map<number, number[]>()
  for (const length of lengths) lengthsOf.set(length.productId, [...(lengthsOf.get(length.productId) ?? []), length.lengthM])

  return ok(
    rows.map((row) => ({
      id: row.id,
      title: row.title,
      kind: row.kind,
      unit: row.kind === 'product' ? (row.priceUnit ?? 'buc') : null,
      thicknessCm: row.thicknessCm,
      widthCm: row.widthCm,
      lengthsM: lengthsOf.get(row.id) ?? [],
      priceBani: row.priceBani,
      priceUnit: row.priceUnit ?? (row.saleMode === 'price' ? defaultUnit(row.kind) : null),
    })),
  )
}
