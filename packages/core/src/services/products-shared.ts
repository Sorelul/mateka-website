/**
 * Piese comune pentru serviciile de catalog (produse, poze, categorii, mărci): blocarea produsului cu
 * versiunea văzută, creșterea versiunii, textul de căutare și anunțul către site.
 * Fără verificări de drepturi: le face serviciul care le cheamă.
 */
import type { DbOrTx } from '@mateka/db'
import { brands, categories, productLengths, products } from '@mateka/db/schema'
import type { LumberType, ProductKind } from '@mateka/db/values'
import { and, asc, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { z } from 'zod'

import { LUMBER_TYPE_LABELS } from '../forms/products'
import { revalidateSite } from '../outbox'
import { buildSearchText } from '../search'
import { conflict, fail, idSchema, notFound, ok, type Failure, type Result } from './context'

/**
 * Eroare Postgres de cheie străină (23503), cu numele constrângerii: un lucru legat (categoria, marca,
 * furnizorul) a fost șters în aceeași clipă, sau unul nou s-a legat de ce se șterge.
 */
export const foreignKeyViolation = (error: unknown): string | null => {
  const cause = (error as { cause?: unknown })?.cause ?? error
  const pg = cause as { code?: string; constraint?: string }
  return pg?.code === '23503' ? (pg.constraint ?? '') : null
}

const VANISHED: Record<string, [field: string, message: string]> = {
  products_category_id_categories_id_fk: ['categoryId', 'Categoria aleasă tocmai a fost ștearsă. Alege alta.'],
  products_brand_id_brands_id_fk: ['brandId', 'Marca aleasă tocmai a fost ștearsă. Alege alta.'],
  products_supplier_id_suppliers_id_fk: ['supplierId', 'Furnizorul ales tocmai a fost șters. Alege altul.'],
  categories_parent_id_categories_id_fk: ['parentId', 'Categoria de deasupra tocmai a fost ștearsă. Alege alta.'],
}

/**
 * Mesajul pe câmp pentru o categorie, marcă sau un furnizor ales, șters între verificare și salvare.
 * Null pentru orice altă cheie (de exemplu istoricul, cu un coleg care nu există): eroarea merge mai departe.
 */
export const vanishedReference = (constraint: string | null): Failure | null => {
  const known = constraint === null ? undefined : VANISHED[constraint]
  return known ? fail('conflict', 'Ce ai ales tocmai a fost șters de altcineva.', { [known[0]]: known[1] }) : null
}

/**
 * O ștergere în care, în aceeași clipă, cineva a legat ceva de lucrul șters (un produs de categorie, o
 * subcategorie): Postgres refuză (23503) și totul se anulează; omul primește `conflict`, nu eroare 500.
 * Doar cheile spre tabelul șters (`…_<tabel>_id_fk`); restul (de exemplu istoricul) merge mai departe.
 */
export const refuseIfLinked = async <T>(
  work: () => Promise<Result<T>>,
  table: string,
  message: string,
): Promise<Result<T>> => {
  try {
    return await work()
  } catch (error) {
    if (foreignKeyViolation(error)?.endsWith(`_${table}_id_fk`)) return conflict(message)
    throw error
  }
}

export const PRODUCT_CONFLICT = 'Altcineva a schimbat produsul între timp. Reîncarcă pagina.'
export const PRODUCT_NOT_FOUND = 'Produsul nu mai există. Poate l-a șters cineva între timp.'

export const productRefSchema = z.object({ id: idSchema, version: idSchema })

export type LockedProduct = typeof products.$inferSelect

/**
 * Rândul produsului, blocat până la sfârșitul tranzacției, doar dacă are versiunea văzută de om.
 * Două salvări simultane nu trec amândouă: a doua așteaptă și apoi vede versiunea nouă.
 */
export const lockProduct = async (tx: DbOrTx, id: number, version: number): Promise<Result<LockedProduct>> => {
  const [row] = await tx.select().from(products).where(eq(products.id, id)).for('update')
  if (!row) return notFound(PRODUCT_NOT_FOUND)
  if (row.version !== version) return conflict(PRODUCT_CONFLICT)
  return ok(row)
}

/** Versiunea nouă, după o schimbare (poze, adrese vechi). Rândul e deja blocat de `lockProduct`. */
export const bumpProductVersion = async (tx: DbOrTx, id: number, version: number, now: Date): Promise<number> => {
  const [saved] = await tx
    .update(products)
    .set({ version: sql`${products.version} + 1`, updatedAt: now })
    .where(and(eq(products.id, id), eq(products.version, version)))
    .returning({ version: products.version })
  // Rândul e blocat, deci nu se poate întâmpla; dacă totuși se întâmplă, se anulează tot.
  if (!saved) throw new Error(PRODUCT_CONFLICT)
  return saved.version
}

/**
 * Anunță site-ul după ce tranzacția s-a salvat: pagina produsului (și adresele vechi), catalogul și
 * prima pagină. Nu aruncă niciodată (revalidateSite pune anunțul în coadă dacă site-ul nu răspunde).
 */
export const revalidateCatalog = async (db: DbOrTx, productSlugs: string[] = []): Promise<void> => {
  const paths = ['/', '/catalog', ...[...new Set(productSlugs)].filter(Boolean).map((slug) => `/produs/${slug}`)]
  await revalidateSite(db, { paths, tags: ['catalog'] })
}

// ——— Textul de căutare ———

export type SearchTextSource = {
  title: string
  kind: ProductKind
  sku: string | null
  supplierCode: string | null
  lumberType: LumberType | null
  thicknessCm: number | null
  widthCm: number | null
  species: string | null
  lengthsM: number[]
}

export type SearchTextNames = { category?: string | null; parentCategory?: string | null; brand?: string | null }

/**
 * Valoarea `products.search_text`: numele, categoria (și cea de deasupra), marca, codurile și, la
 * cherestea, tipul, secțiunea („5x15”) și lungimile. Exportat ca și copierea din Payload să scrie la fel.
 */
export const productSearchText = (product: SearchTextSource, names: SearchTextNames = {}): string => {
  const lumber =
    product.kind === 'lumber'
      ? [
          'cherestea',
          product.lumberType ? LUMBER_TYPE_LABELS[product.lumberType] : null,
          product.thicknessCm && product.widthCm ? `${product.thicknessCm}x${product.widthCm}` : null,
          product.species,
          ...product.lengthsM.map((length) => `${length} m`),
        ]
      : []
  return buildSearchText(
    product.title,
    names.category,
    names.parentCategory,
    names.brand,
    product.sku,
    product.supplierCode,
    ...lumber,
  )
}

/** Numele categoriei (cu cea de deasupra) și ale mărcii, pentru textul de căutare. */
export const searchNames = async (
  db: DbOrTx,
  categoryId: number | null,
  brandId: number | null,
): Promise<SearchTextNames> => {
  const parent = alias(categories, 'parent_category')
  const [category] = categoryId
    ? await db
        .select({ title: categories.title, parentTitle: parent.title })
        .from(categories)
        .leftJoin(parent, eq(parent.id, categories.parentId))
        .where(eq(categories.id, categoryId))
    : []
  const [brand] = brandId ? await db.select({ name: brands.name }).from(brands).where(eq(brands.id, brandId)) : []
  return { category: category?.title ?? null, parentCategory: category?.parentTitle ?? null, brand: brand?.name ?? null }
}

/**
 * Refă textul de căutare al produselor dintr-o categorie (și din subcategoriile ei) sau al unei mărci,
 * după ce i s-a schimbat numele. Fără versiune nouă și fără istoric: produsele nu s-au schimbat.
 */
export const refreshProductSearchText = async (
  tx: DbOrTx,
  scope: { categoryIds?: number[]; brandIds?: number[] },
): Promise<number> => {
  const conditions: SQL[] = []
  if (scope.categoryIds?.length) {
    const ids = scope.categoryIds
    conditions.push(
      inArray(
        products.categoryId,
        tx.select({ id: categories.id }).from(categories).where(or(inArray(categories.id, ids), inArray(categories.parentId, ids))),
      ),
    )
  }
  if (scope.brandIds?.length) conditions.push(inArray(products.brandId, scope.brandIds))
  if (conditions.length === 0) return 0

  const parent = alias(categories, 'parent_category')
  const rows = await tx
    .select({
      id: products.id,
      title: products.title,
      kind: products.kind,
      sku: products.sku,
      supplierCode: products.supplierCode,
      lumberType: products.lumberType,
      thicknessCm: products.thicknessCm,
      widthCm: products.widthCm,
      species: products.species,
      searchText: products.searchText,
      category: categories.title,
      parentCategory: parent.title,
      brand: brands.name,
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(parent, eq(parent.id, categories.parentId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(or(...conditions))
  if (rows.length === 0) return 0

  const lengths = await tx
    .select({ productId: productLengths.productId, lengthM: productLengths.lengthM })
    .from(productLengths)
    .where(
      and(
        inArray(
          productLengths.productId,
          rows.map((row) => row.id),
        ),
        // Lungimile scoase de la produs (păstrate doar pentru stocul vechi) nu se mai caută.
        isNull(productLengths.archivedAt),
      ),
    )
    .orderBy(asc(productLengths.position))
  const lengthsOf = new Map<number, number[]>()
  for (const length of lengths) lengthsOf.set(length.productId, [...(lengthsOf.get(length.productId) ?? []), length.lengthM])

  let changed = 0
  for (const row of rows) {
    const searchText = productSearchText(
      { ...row, lengthsM: lengthsOf.get(row.id) ?? [] },
      { category: row.category, parentCategory: row.parentCategory, brand: row.brand },
    )
    if (searchText === row.searchText) continue
    // `updatedAt` rămâne cel vechi (altfel $onUpdate l-ar pune pe acum).
    await tx.update(products).set({ searchText, updatedAt: sql`${products.updatedAt}` }).where(eq(products.id, row.id))
    changed += 1
  }
  return changed
}
