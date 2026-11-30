/**
 * Stocul, partea de citire: lista „ce avem în depozit” (cu căutare, categorie și „Doar ce trebuie
 * comandat”), stocul unui produs pe lungimi, mișcările (cine, când, ce) și căutarea de produse pentru
 * formularele de intrare, ieșire și inventar. Scrierile sunt în `stock-write.ts`.
 *
 * Reguli (ARHITECTURA.md, „Etapa 4, valul 4”; schema.md, „Stoc și mașini”):
 * - stocul de acum e suma mișcărilor pe (produs, lungime); cheresteaua pe lungimi, în bucăți, restul în
 *   unitatea produsului;
 * - stocul poate ieși negativ (la început nu se știe ce e în depozit): se arată „Stoc negativ — numără”;
 *   un loc fără inventar (neanulat) e „Nenumărat încă”;
 * - „Sub minim” doar unde există un minim, mișcări și stocul e mai mic decât minimul; lungimile scoase de la
 *   produs și produsele scoase din vânzare nu intră la „de comandat”, dar stocul lor rămas se vede;
 * - stocul nu schimbă nimic pe site (disponibilitatea rămâne cea aleasă la produs).
 * Drept: „Vede” la Stoc. Furnizorii se văd doar cu „Vede” la Furnizori, cererile doar cu „Vede” la Cereri.
 */
import type { DbOrTx } from '@mateka/db'
import {
  categories,
  productLengths,
  products,
  quoteRequests,
  stockMinimums,
  stockMovements,
  suppliers,
  users,
} from '@mateka/db/schema'
import { STOCK_MOVEMENT_KINDS, type PriceUnit, type ProductKind, type StockMovementKind } from '@mateka/db/values'
import { and, asc, count, desc, eq, inArray, isNull, like, lt, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'

import { roundStock, STOCK_VIEWS, stockUnit, type StockView } from '../forms/stock'
import { can } from '../permissions'
import { searchTermPatterns, searchTerms } from '../search'
import { notFound, ok, parseId, requirePermission, type Result, type ServiceContext } from './context'
import {
  lengthsOfProducts,
  piecesVolumeM3,
  stockKey,
  stockLevels,
  type StockLength,
  type StockLevel,
} from './stock-shared'

// ——— Tipuri ———

export type StockRow = {
  /** Null la produsele fără lungimi. */
  lengthId: number | null
  lengthM: number | null
  /** Lungimea a fost scoasă de la produs; rândul apare doar cât mai are stoc. */
  lengthArchived: boolean
  quantity: number
  /** Doar la cherestea cu dimensiuni. */
  volumeM3: number | null
  hasMovements: boolean
  counted: boolean
  minimum: { quantity: number; version: number } | null
  underMinimum: boolean
  negative: boolean
}

export type StockItem = {
  productId: number
  title: string
  kind: ProductKind
  /** Unitatea stocului: „buc” la cherestea, altfel unitatea produsului. */
  unit: PriceUnit
  archived: boolean
  categoryLabel: string | null
  thicknessCm: number | null
  widthCm: number | null
  rows: StockRow[]
  total: { quantity: number; volumeM3: number | null }
  /** Câte rânduri sunt sub minim, negative, nenumărate. */
  flags: { underMinimum: number; negative: number; uncounted: number }
}

export type StockList = { items: StockItem[]; total: number; limit: number }

export type StockListFilters = {
  search?: string | null
  categoryId?: unknown
  view?: string | null
}

export const STOCK_LIST_LIMIT = 200
export const STOCK_MOVEMENTS_LIMIT = 200
export const STOCK_NOT_FOUND = 'Produsul nu mai există. Poate l-a șters cineva între timp.'

// ——— Rândurile unui produs ———

type ProductRow = {
  id: number
  title: string
  kind: ProductKind
  priceUnit: PriceUnit | null
  archivedAt: Date | null
  thicknessCm: number | null
  widthCm: number | null
  categoryTitle: string | null
  parentCategoryTitle: string | null
}

type MinimumRow = { productId: number; lengthId: number | null; quantity: number; version: number }

const buildRow = (
  product: ProductRow,
  length: StockLength | null,
  level: StockLevel | undefined,
  minimum: MinimumRow | undefined,
): StockRow => {
  const quantity = level?.quantity ?? 0
  const hasMovements = (level?.moves ?? 0) > 0
  const lengthArchived = Boolean(length?.archivedAt)
  // Un minim pe o lungime scoasă sau la un produs scos din vânzare nu mai cere nimic.
  const minimumActive = minimum && !lengthArchived && !product.archivedAt
  return {
    lengthId: length?.id ?? null,
    lengthM: length?.lengthM ?? null,
    lengthArchived,
    quantity,
    volumeM3: length ? piecesVolumeM3(product, length.lengthM, quantity) : null,
    hasMovements,
    counted: level?.counted ?? false,
    minimum: minimum ? { quantity: minimum.quantity, version: minimum.version } : null,
    underMinimum: Boolean(minimumActive && hasMovements && quantity < minimum.quantity),
    negative: quantity < 0,
  }
}

/** Rândurile de stoc ale produselor date: la cherestea câte unul pe lungime, la rest unul singur. */
const assemble = async (db: DbOrTx, rows: ProductRow[]): Promise<StockItem[]> => {
  const ids = rows.map((row) => row.id)
  const [lengths, levels, minimums] = await Promise.all([
    lengthsOfProducts(db, ids),
    stockLevels(db, ids),
    ids.length === 0
      ? Promise.resolve([] as MinimumRow[])
      : db
          .select({
            productId: stockMinimums.productId,
            lengthId: stockMinimums.productLengthId,
            quantity: stockMinimums.minQuantity,
            version: stockMinimums.version,
          })
          .from(stockMinimums)
          .where(inArray(stockMinimums.productId, ids)),
  ])
  const minimumAt = new Map(minimums.map((row) => [stockKey(row.productId, row.lengthId), row]))
  const lengthsOf = new Map<number, StockLength[]>()
  for (const length of lengths.values()) lengthsOf.set(length.productId, [...(lengthsOf.get(length.productId) ?? []), length])

  return rows.map((product) => {
    const stockRows =
      product.kind === 'lumber'
        ? (lengthsOf.get(product.id) ?? [])
            // O lungime scoasă de la produs rămâne doar cât mai are stoc (de scos sau de numărat).
            .filter((length) => !length.archivedAt || (levels.get(stockKey(product.id, length.id))?.quantity ?? 0) !== 0)
            .map((length) =>
              buildRow(product, length, levels.get(stockKey(product.id, length.id)), minimumAt.get(stockKey(product.id, length.id))),
            )
        : [buildRow(product, null, levels.get(stockKey(product.id, null)), minimumAt.get(stockKey(product.id, null)))]
    const volumes = stockRows.map((row) => row.volumeM3)
    return {
      productId: product.id,
      title: product.title,
      kind: product.kind,
      unit: stockUnit(product),
      archived: product.archivedAt !== null,
      categoryLabel: product.categoryTitle
        ? product.parentCategoryTitle
          ? `${product.parentCategoryTitle} › ${product.categoryTitle}`
          : product.categoryTitle
        : null,
      thicknessCm: product.thicknessCm,
      widthCm: product.widthCm,
      rows: stockRows,
      total: {
        quantity: roundStock(stockRows.reduce((sum, row) => sum + row.quantity, 0)),
        volumeM3:
          product.kind === 'lumber' && volumes.length > 0 && volumes.every((volume) => volume !== null)
            ? Math.round(volumes.reduce((sum: number, volume) => sum + volume!, 0) * 1_000_000) / 1_000_000
            : null,
      },
      flags: {
        underMinimum: stockRows.filter((row) => row.underMinimum).length,
        negative: stockRows.filter((row) => row.negative).length,
        uncounted: product.archivedAt ? 0 : stockRows.filter((row) => !row.counted && !row.lengthArchived).length,
      },
    }
  })
}

// ——— Lista ———

const parentCategory = alias(categories, 'parent_category')

const productRowColumns = {
  id: products.id,
  title: products.title,
  kind: products.kind,
  priceUnit: products.priceUnit,
  archivedAt: products.archivedAt,
  thicknessCm: products.thicknessCm,
  widthCm: products.widthCm,
  categoryTitle: categories.title,
  parentCategoryTitle: parentCategory.title,
}

/**
 * Condițiile scrise de mână, cu numele tabelelor: în subinterogări, „id” fără tabel ar fi al altui rând.
 * Un minim contează doar dacă se potrivește cu felul produsului (cherestea = pe lungime) și lungimea nu e scoasă.
 */
const UNDER_MINIMUM = sql`("products"."archived_at" is null and exists (
  select 1 from stock_minimums mn
  left join product_lengths pl on pl.id = mn.product_length_id
  where mn.product_id = "products"."id"
    and ("products"."kind" = 'lumber') = (mn.product_length_id is not null)
    and (mn.product_length_id is null or pl.archived_at is null)
    and (select sum(sm.quantity) from stock_movements sm
         where sm.product_id = mn.product_id
           and sm.product_length_id is not distinct from mn.product_length_id) < mn.min_quantity))`

const NEGATIVE = sql`exists (
  select 1 from stock_movements sm where sm.product_id = "products"."id"
  group by sm.product_length_id having sum(sm.quantity) < 0)`

/** Un inventar neanulat pe locul dat (`place` = condiția pe `sm`). */
const countedAt = (place: SQL) => sql`exists (
  select 1 from stock_movements sm left join stock_movements r on r.reverses_id = sm.id
  where sm.kind = 'inventar' and r.id is null and ${place})`

const UNCOUNTED = sql`("products"."archived_at" is null and case when "products"."kind" = 'lumber'
  then exists (select 1 from product_lengths pl where pl.product_id = "products"."id" and pl.archived_at is null
    and not ${countedAt(sql`sm.product_id = pl.product_id and sm.product_length_id = pl.id`)})
  else not ${countedAt(sql`sm.product_id = "products"."id" and sm.product_length_id is null`)}
  end)`

const VIEW_CONDITIONS: Record<StockView, SQL> = { comandat: UNDER_MINIMUM, negativ: NEGATIVE, nenumarat: UNCOUNTED }

const listConditions = (db: DbOrTx, filters: StockListFilters): SQL | undefined => {
  const conditions: SQL[] = [
    // În vânzare; cele scoase din vânzare doar dacă au mișcări (stocul rămas se vede).
    or(isNull(products.archivedAt), sql`exists (select 1 from stock_movements sm where sm.product_id = "products"."id")`)!,
  ]
  for (const term of searchTerms(filters.search)) {
    conditions.push(or(...searchTermPatterns(term).map((pattern) => like(products.searchText, pattern)))!)
  }
  const categoryId =
    filters.categoryId === undefined || filters.categoryId === null || filters.categoryId === '' ? null : parseId(filters.categoryId)
  if (categoryId !== null) {
    conditions.push(
      inArray(
        products.categoryId,
        db
          .select({ id: categories.id })
          .from(categories)
          .where(or(eq(categories.id, categoryId), eq(categories.parentId, categoryId))),
      ),
    )
  }
  if (filters.view && (STOCK_VIEWS as readonly string[]).includes(filters.view)) {
    conditions.push(VIEW_CONDITIONS[filters.view as StockView])
  }
  return and(...conditions)
}

/** Lista stocului: produsele (în ordinea numelui), fiecare cu rândurile lui. `total` numără produsele. */
export const listStock = async (ctx: ServiceContext, filters: StockListFilters = {}): Promise<Result<StockList>> => {
  const allowed = requirePermission(ctx, 'stoc', 'read')
  if (!allowed.ok) return allowed

  const where = listConditions(ctx.db, filters)
  const [rows, totals] = await Promise.all([
    ctx.db
      .select(productRowColumns)
      .from(products)
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .leftJoin(parentCategory, eq(parentCategory.id, categories.parentId))
      .where(where)
      .orderBy(asc(sql`lower(${products.title})`), asc(products.id))
      .limit(STOCK_LIST_LIMIT),
    ctx.db.select({ total: count() }).from(products).where(where),
  ])
  return ok({ items: await assemble(ctx.db, rows), total: totals[0]?.total ?? 0, limit: STOCK_LIST_LIMIT })
}

/** Stocul unui produs, pe lungimi, cu minimul fiecărui rând. */
export const getStockProduct = async (ctx: ServiceContext, id: unknown): Promise<Result<StockItem>> => {
  const allowed = requirePermission(ctx, 'stoc', 'read')
  if (!allowed.ok) return allowed
  const productId = parseId(id)
  if (productId === null) return notFound(STOCK_NOT_FOUND)

  const [row] = await ctx.db
    .select(productRowColumns)
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(parentCategory, eq(parentCategory.id, categories.parentId))
    .where(eq(products.id, productId))
  if (!row) return notFound(STOCK_NOT_FOUND)
  const [item] = await assemble(ctx.db, [row])
  return ok(item!)
}

/**
 * Ce se poate alege pe ecranele de stoc: categoriile (pentru filtru) și furnizorii (la intrare, doar
 * pentru cine are „Vede” la Furnizori).
 */
export type StockOptions = {
  categories: { id: number; label: string }[]
  suppliers: { id: number; name: string }[]
  canSeeSuppliers: boolean
  canSeeRequests: boolean
}

export const stockOptions = async (ctx: ServiceContext): Promise<Result<StockOptions>> => {
  const allowed = requirePermission(ctx, 'stoc', 'read')
  if (!allowed.ok) return allowed
  const canSeeSuppliers = can(ctx.actor, 'furnizori', 'read')
  const [categoryRows, supplierRows] = await Promise.all([
    ctx.db
      .select({ id: categories.id, title: categories.title, parentId: categories.parentId })
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(sql`lower(${categories.title})`)),
    canSeeSuppliers
      ? ctx.db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).orderBy(asc(sql`lower(${suppliers.name})`))
      : Promise.resolve([]),
  ])
  // Părinții în ordinea lor, fiecare urmat de subcategoriile lui („Cherestea › Dulap”).
  const known = new Set(categoryRows.map((row) => row.id))
  const ordered: { id: number; label: string }[] = []
  for (const root of categoryRows.filter((row) => row.parentId === null || !known.has(row.parentId))) {
    ordered.push({ id: root.id, label: root.title })
    for (const child of categoryRows.filter((row) => row.parentId === root.id)) {
      ordered.push({ id: child.id, label: `${root.title} › ${child.title}` })
    }
  }
  return ok({
    categories: ordered,
    suppliers: supplierRows,
    canSeeSuppliers,
    canSeeRequests: can(ctx.actor, 'cereri', 'read'),
  })
}

// ——— Căutarea de produse pentru formulare ———

export type StockPickerLength = {
  id: number
  lengthM: number
  quantity: number
  counted: boolean
  /** Scoasă de la produs: apare doar cât mai are stoc, pentru ieșire și inventar (nu pentru intrare). */
  archived: boolean
}

export type StockPickerProduct = {
  id: number
  title: string
  kind: ProductKind
  unit: PriceUnit
  thicknessCm: number | null
  widthCm: number | null
  archived: boolean
  /** Lungimile de acum (doar la cherestea), crescător, cu stocul fiecăreia; plus cele scoase care mai au stoc. */
  lengths: StockPickerLength[]
  /** Stocul, la produsele fără lungimi. */
  quantity: number
  counted: boolean
}

export const STOCK_PICKER_LIMIT = 20

/**
 * Produsele pentru un rând de intrare, ieșire sau inventar, cu stocul de acum. După text (doar cele în
 * vânzare) sau după id-uri (`ids`, de exemplu „Intrare” deschisă de pe pagina unui produs).
 */
export const searchStockProducts = async (
  ctx: ServiceContext,
  query: string | null | undefined,
  options: { ids?: unknown[]; limit?: number } = {},
): Promise<Result<StockPickerProduct[]>> => {
  const allowed = requirePermission(ctx, 'stoc', 'read')
  if (!allowed.ok) return allowed

  const limit = Math.min(Math.max(Math.trunc(options.limit ?? STOCK_PICKER_LIMIT) || STOCK_PICKER_LIMIT, 1), 100)
  let where: SQL | undefined
  let startsFirst: SQL | null = null
  if (options.ids) {
    const ids = options.ids.map(parseId).filter((id): id is number => id !== null)
    if (ids.length === 0) return ok([])
    where = inArray(products.id, ids)
  } else {
    const terms = searchTerms(query)
    if (terms.length === 0) return ok([])
    where = and(
      isNull(products.archivedAt),
      ...terms.map((term) => or(...searchTermPatterns(term).map((pattern) => like(products.searchText, pattern)))),
    )
    // Întâi cele al căror nume începe cu primul cuvânt („dulap” înaintea lui „șipcă de dulap”).
    startsFirst = sql`case when ${products.searchText} like ${`${terms[0]!.replace(/[\\%_]/g, '\\$&')}%`} then 0 else 1 end`
  }

  return ok(await pickerProducts(ctx.db, where, startsFirst, limit))
}

/**
 * Produsele pentru formulare, după id-uri, fără verificare de drepturi (o face serviciul care cheamă):
 * de exemplu rândurile unei cereri potrivite cu produsele din stoc.
 */
export const stockPickerProductsByIds = async (db: DbOrTx, ids: number[]): Promise<StockPickerProduct[]> =>
  ids.length === 0 ? [] : pickerProducts(db, inArray(products.id, [...new Set(ids)]), null, 1000)

const pickerProducts = async (
  db: DbOrTx,
  where: SQL | undefined,
  startsFirst: SQL | null,
  limit: number,
): Promise<StockPickerProduct[]> => {
  const rows = await db
    .select({
      id: products.id,
      title: products.title,
      kind: products.kind,
      priceUnit: products.priceUnit,
      archivedAt: products.archivedAt,
      thicknessCm: products.thicknessCm,
      widthCm: products.widthCm,
    })
    .from(products)
    .where(where)
    .orderBy(...(startsFirst ? [asc(startsFirst)] : []), asc(sql`lower(${products.title})`), asc(products.id))
    .limit(limit)
  const ids = rows.map((row) => row.id)
  const [lengths, levels] = await Promise.all([lengthsOfProducts(db, ids), stockLevels(db, ids)])
  const lengthsOf = new Map<number, StockPickerLength[]>()
  for (const length of lengths.values()) {
    const level = levels.get(stockKey(length.productId, length.id))
    if (length.archivedAt && (level?.quantity ?? 0) === 0) continue
    lengthsOf.set(length.productId, [
      ...(lengthsOf.get(length.productId) ?? []),
      {
        id: length.id,
        lengthM: length.lengthM,
        quantity: level?.quantity ?? 0,
        counted: level?.counted ?? false,
        archived: length.archivedAt !== null,
      },
    ])
  }
  return rows.map((row) => {
    const level = levels.get(stockKey(row.id, null))
    return {
      id: row.id,
      title: row.title,
      kind: row.kind,
      unit: stockUnit(row),
      thicknessCm: row.thicknessCm,
      widthCm: row.widthCm,
      archived: row.archivedAt !== null,
      lengths: row.kind === 'lumber' ? (lengthsOf.get(row.id) ?? []) : [],
      quantity: level?.quantity ?? 0,
      counted: level?.counted ?? false,
    }
  })
}

// ——— Mișcările ———

export type StockMovementItem = {
  id: number
  kind: StockMovementKind
  productId: number
  productTitle: string
  lengthM: number | null
  /** Cu semn. */
  quantity: number
  /** Doar la inventar: cât s-a numărat. */
  countedQuantity: number | null
  unit: PriceUnit
  createdAt: Date
  createdByName: string
  /** Doar pentru cine are „Vede” la Furnizori. */
  supplierName: string | null
  /** Doar pentru cine are „Vede” la Cereri. */
  request: { id: number; name: string } | null
  reference: string | null
  note: string | null
  /** La o anulare: mișcarea întoarsă. */
  reverses: { kind: StockMovementKind; quantity: number; createdAt: Date } | null
  /** Dacă a fost anulată: când și de cine. */
  reversed: { at: Date; byName: string } | null
  /**
   * Se poate anula: nu e o anulare, a schimbat stocul, n-a fost anulată deja și după ea nu s-a făcut un
   * inventar (neanulat) pe același loc.
   */
  reversible: boolean
  /** De ce nu se mai poate anula, când motivul nu se vede din rest (un inventar de după ea). */
  reverseBlocked: string | null
}

export type StockMovementList = {
  items: StockMovementItem[]
  total: number
  limit: number
  /** Pentru „Mai vechi”: id-ul de la care continuă lista (null = s-a ajuns la capăt). */
  nextBefore: number | null
}

export type StockMovementFilters = {
  productId?: unknown
  kind?: string | null
  /** Zile din București, „2026-11-29”. */
  from?: string | null
  to?: string | null
  requestId?: unknown
  /** Doar mișcările mai vechi decât asta (pagina următoare). */
  before?: unknown
  limit?: number
}

/** O zi scrisă „AAAA-LL-ZZ” care există în calendar, altfel null. */
export const parseDay = (value: string | null | undefined): string | null => {
  const text = (value ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null
  const [year, month, day] = text.split('-').map(Number)
  const date = new Date(Date.UTC(year!, month! - 1, day!))
  return date.getUTCFullYear() === year && date.getUTCMonth() === month! - 1 && date.getUTCDate() === day ? text : null
}

/** Același mesaj ca la anulare (`COUNTED_AFTER` din stock-write). */
export const COUNTED_AFTER_HINT = 'După ea s-a făcut un inventar: numără din nou în loc să o anulezi.'

const EMPTY: StockMovementList = { items: [], total: 0, limit: STOCK_MOVEMENTS_LIMIT, nextBefore: null }

const original = alias(stockMovements, 'original')
const undo = alias(stockMovements, 'undo')
const undoUser = alias(users, 'undo_user')

export const listStockMovements = async (
  ctx: ServiceContext,
  filters: StockMovementFilters = {},
): Promise<Result<StockMovementList>> => {
  const allowed = requirePermission(ctx, 'stoc', 'read')
  if (!allowed.ok) return allowed
  const seesSuppliers = can(ctx.actor, 'furnizori', 'read')
  const seesRequests = can(ctx.actor, 'cereri', 'read')

  const conditions: SQL[] = []
  const productId = filters.productId === undefined || filters.productId === null || filters.productId === '' ? null : parseId(filters.productId)
  if (filters.productId !== undefined && filters.productId !== null && filters.productId !== '' && productId === null) {
    return ok(EMPTY)
  }
  if (productId !== null) conditions.push(eq(stockMovements.productId, productId))
  if (filters.kind && (STOCK_MOVEMENT_KINDS as readonly string[]).includes(filters.kind)) {
    conditions.push(eq(stockMovements.kind, filters.kind as StockMovementKind))
  }
  const from = parseDay(filters.from)
  const to = parseDay(filters.to)
  // Ziua din București, nu din UTC.
  if (from) conditions.push(sql`${stockMovements.createdAt} >= ((${from}::date)::timestamp at time zone 'Europe/Bucharest')`)
  if (to) conditions.push(sql`${stockMovements.createdAt} < (((${to}::date) + 1)::timestamp at time zone 'Europe/Bucharest')`)
  if (seesRequests && filters.requestId !== undefined && filters.requestId !== null && filters.requestId !== '') {
    const requestId = parseId(filters.requestId)
    if (requestId === null) return ok(EMPTY)
    conditions.push(eq(stockMovements.requestId, requestId))
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined
  const limit = Math.min(Math.max(Math.trunc(filters.limit ?? STOCK_MOVEMENTS_LIMIT) || STOCK_MOVEMENTS_LIMIT, 1), STOCK_MOVEMENTS_LIMIT)
  // Pagina: `total` le numără pe toate (cu filtrele), lista începe de la `before`.
  const before = filters.before === undefined || filters.before === null || filters.before === '' ? null : parseId(filters.before)
  const pageWhere = before === null ? where : and(...conditions, lt(stockMovements.id, before))

  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: stockMovements.id,
        kind: stockMovements.kind,
        productId: stockMovements.productId,
        productTitle: products.title,
        productKind: products.kind,
        priceUnit: products.priceUnit,
        lengthM: productLengths.lengthM,
        quantity: stockMovements.quantity,
        countedQuantity: stockMovements.countedQuantity,
        createdAt: stockMovements.createdAt,
        createdByName: users.name,
        supplierName: suppliers.name,
        requestId: quoteRequests.id,
        requestName: quoteRequests.name,
        reference: stockMovements.reference,
        note: stockMovements.note,
        originalKind: original.kind,
        originalQuantity: original.quantity,
        originalCreatedAt: original.createdAt,
        undoAt: undo.createdAt,
        undoByName: undoUser.name,
        // Un inventar neanulat de după ea, pe același loc (scris de mână, cu numele tabelelor).
        countedAfter: sql<boolean>`exists (select 1 from stock_movements lc left join stock_movements lu on lu.reverses_id = lc.id
          where lc.product_id = "stock_movements"."product_id"
            and lc.product_length_id is not distinct from "stock_movements"."product_length_id"
            and lc.kind = 'inventar' and lc.id > "stock_movements"."id" and lu.id is null)`,
      })
      .from(stockMovements)
      .innerJoin(products, eq(products.id, stockMovements.productId))
      .leftJoin(productLengths, eq(productLengths.id, stockMovements.productLengthId))
      .leftJoin(users, eq(users.id, stockMovements.createdById))
      .leftJoin(suppliers, eq(suppliers.id, stockMovements.supplierId))
      .leftJoin(quoteRequests, eq(quoteRequests.id, stockMovements.requestId))
      .leftJoin(original, eq(original.id, stockMovements.reversesId))
      .leftJoin(undo, eq(undo.reversesId, stockMovements.id))
      .leftJoin(undoUser, eq(undoUser.id, undo.createdById))
      .where(pageWhere)
      .orderBy(desc(stockMovements.id))
      // Unul în plus: spune dacă mai sunt mișcări după pagina asta.
      .limit(limit + 1),
    ctx.db.select({ total: count() }).from(stockMovements).where(where),
  ])

  const more = rows.length > limit
  const page = more ? rows.slice(0, limit) : rows
  return ok({
    items: page.map((row) => ({
      id: row.id,
      kind: row.kind,
      productId: row.productId,
      productTitle: row.productTitle,
      lengthM: row.lengthM,
      quantity: row.quantity,
      countedQuantity: row.countedQuantity,
      unit: stockUnit({ kind: row.productKind, priceUnit: row.priceUnit }),
      createdAt: row.createdAt,
      createdByName: row.createdByName ?? 'Automat',
      supplierName: seesSuppliers ? row.supplierName : null,
      request: seesRequests && row.requestId !== null ? { id: row.requestId, name: row.requestName ?? '' } : null,
      reference: row.reference,
      note: row.note,
      reverses:
        row.originalKind !== null && row.originalQuantity !== null && row.originalCreatedAt !== null
          ? { kind: row.originalKind, quantity: row.originalQuantity, createdAt: row.originalCreatedAt }
          : null,
      reversed: row.undoAt ? { at: row.undoAt, byName: row.undoByName ?? 'Automat' } : null,
      reversible: row.kind !== 'anulare' && row.quantity !== 0 && !row.undoAt && !row.countedAfter,
      reverseBlocked:
        row.kind !== 'anulare' && row.quantity !== 0 && !row.undoAt && row.countedAfter ? COUNTED_AFTER_HINT : null,
    })),
    total: totals[0]?.total ?? 0,
    limit,
    nextBefore: more ? page.at(-1)!.id : null,
  })
}
