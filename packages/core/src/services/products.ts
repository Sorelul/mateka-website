/**
 * Produsele și cheresteaua: lista cu căutare și filtre, un produs, adăugare, schimbare, scoatere din
 * vânzare și ștergere. Ca la Furnizori (modulul-model):
 * - drepturile se verifică primele (`produse`), intrarea trece prin zod, id-urile prin `parseId`;
 * - schimbarea cere versiunea văzută (`WHERE id = ? AND version = ?`, altfel `conflict`);
 * - istoricul se scrie în aceeași tranzacție; un eșec se întoarce doar înainte de prima scriere;
 * - după salvare se anunță site-ul (`revalidateCatalog`), fără ca salvarea să depindă de el.
 *
 * Reguli de catalog (schema.md):
 * - „Se vede pe site” cere categorie (și baza o cere, prin CHECK); un produs scos din vânzare nu se publică;
 * - prețul se alege la fiecare produs, și la cherestea: prețul afișat sau „Cere ofertă”; banii în bani;
 * - lungimile sunt rânduri (`product_lengths`) cu id stabil: la schimbare se șterg doar cele scoase;
 * - adresa veche a unui produs rămâne ca redirect (`product_slug_redirects`); o adresă veche nu e
 *   niciodată egală cu adresa unui produs de acum. Scrierile de adrese trec printr-un singur lacăt
 *   (`pg_advisory_xact_lock`), pentru că regula leagă două tabele și niciun index nu o poate ține;
 * - un produs folosit în cereri nu se șterge: se scoate din vânzare.
 *
 * Stocul (valul 4): un produs cu mișcări de stoc nu se șterge (se scoate din vânzare), nu-și schimbă
 * felul și nici unitatea în care se ține stocul; o lungime cu mișcări scoasă de la produs primește
 * `archivedAt` (rămâne pentru mișcările vechi, dar nu mai apare nicăieri), iar adăugată din nou, revine.
 */
import type { DbOrTx } from '@mateka/db'
import {
  brands,
  categories,
  files,
  productImages,
  productLengths,
  products,
  productSlugRedirects,
  quoteRequestItems,
  stockMovements,
  suppliers,
} from '@mateka/db/schema'
import type { AuditChanges, ProductSpec } from '@mateka/db/values'
import { and, asc, count, eq, inArray, isNotNull, isNull, like, ne, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { countRo, parseLei } from '../format'
import {
  emptyProductForm,
  formatLength,
  joinRo,
  LOCKABLE_FIELDS,
  parseDecimal,
  PRICE_UNIT_LABELS,
  PRODUCT_FIELD_WORDS,
  PRODUCT_KINDS,
  productFormSchema,
  type Availability,
  type LockableField,
  type LumberType,
  type PriceUnit,
  type ProductFormSource,
  type ProductImagePlacement,
  type ProductKind,
  type SaleMode,
} from '../forms/products'
import { sanitizeProductHtml } from '../html'
import { can } from '../permissions'
import { searchTermPatterns, searchTerms, slugify } from '../search'
import {
  conflict,
  fail,
  invalid,
  invalidInput,
  notFound,
  ok,
  parseId,
  requirePermission,
  uniqueViolation,
  type Failure,
  type Result,
  type ServiceContext,
} from './context'
import { deleteUnusedFiles, removeFromDisk } from './images'
import {
  foreignKeyViolation,
  lockProduct,
  PRODUCT_CONFLICT,
  PRODUCT_NOT_FOUND,
  productRefSchema,
  productSearchText,
  refuseIfLinked,
  revalidateCatalog,
  searchNames,
  vanishedReference,
} from './products-shared'

export { PRODUCT_CONFLICT, PRODUCT_NOT_FOUND, productSearchText }

// ——— Tipuri ———

export type ProductListItem = {
  id: number
  title: string
  slug: string
  kind: ProductKind
  categoryId: number | null
  /** „Cherestea › Dulap”. */
  categoryLabel: string | null
  published: boolean
  archived: boolean
  saleMode: SaleMode
  priceBani: number | null
  priceUnit: PriceUnit | null
  priceNote: string | null
  availability: Availability
  leadTimeDays: number | null
  /** Prima poză din galerie (cea din catalog). */
  imageFileId: number | null
}

export type ProductList = { items: ProductListItem[]; total: number; limit: number }

export type ProductListFilters = {
  search?: string | null
  /** Categoria aleasă; o categorie principală le cuprinde și pe cele de sub ea. */
  categoryId?: unknown
  kind?: string | null
  /** true = doar cele de pe site, false = doar cele ascunse. */
  published?: boolean | null
  /** true = doar cele scoase din vânzare; altfel doar cele în vânzare. */
  archived?: boolean
}

export type ProductImage = {
  fileId: number
  placement: ProductImagePlacement
  position: number
  alt: string | null
  width: number | null
  height: number | null
}

export type Product = ProductFormSource & {
  id: number
  version: number
  archivedAt: Date | null
  createdAt: Date
  updatedAt: Date
  categoryLabel: string | null
  brandName: string | null
  supplierName: string | null
  images: ProductImage[]
  /** Adresele vechi care trimit la produs (/produs/<adresă>). */
  redirects: string[]
  /** În câte rânduri de cerere apare (atunci nu se poate șterge, doar scoate din vânzare). */
  requestCount: number
}

export type CategoryOption = { id: number; title: string; parentId: number | null; label: string }
export type ProductFormOptions = {
  categories: CategoryOption[]
  brands: { id: number; name: string }[]
  /** Gol pentru cine nu are „Vede” la Furnizori. */
  suppliers: { id: number; name: string }[]
  canSeeSuppliers: boolean
}

/** Furnizorii (nume, coduri) îi vede doar cine are „Vede” la Furnizori. */
const seesSuppliers = (ctx: ServiceContext): boolean => can(ctx.actor, 'furnizori', 'read')

/** Câte produse întoarce lista deodată. Peste atât, ecranul spune „primele 500” și cere căutare. */
export const PRODUCT_LIST_LIMIT = 500

const BAD_REFERENCE = 'Nu știm ce produs vrei să schimbi. Reîncarcă pagina și încearcă din nou.'
const CHECK_FIELDS = 'Verifică ce e marcat cu roșu și încearcă din nou.'
const ARCHIVED_NO_PUBLISH =
  'Produsul e scos din vânzare, deci nu se poate pune pe site. Pune-l întâi înapoi în vânzare.'

/** Același lacăt pentru orice scriere de adresă de produs (produs nou, adresă schimbată, redirect scos). */
const SLUG_LOCK_KEY = 7_204_311

const lockSlugs = (tx: DbOrTx) => tx.execute(sql`select pg_advisory_xact_lock(${SLUG_LOCK_KEY})`)

// ——— Câmpurile ———

/** Produsul cum se scrie în bază (fără adresă, care se hotărăște în tranzacție). */
type ProductFields = {
  title: string
  kind: ProductKind
  categoryId: number | null
  brandId: number | null
  shortDescription: string | null
  descriptionHtml: string | null
  specs: ProductSpec[]
  lumberType: LumberType | null
  thicknessCm: number | null
  widthCm: number | null
  species: string | null
  lengthsM: number[]
  saleMode: SaleMode
  priceBani: number | null
  priceUnit: PriceUnit | null
  priceNote: string | null
  availability: Availability
  leadTimeDays: number | null
  supplierId: number | null
  supplierCode: string | null
  sku: string | null
  lockedFields: LockableField[]
  metaTitle: string | null
  metaDescription: string | null
  published: boolean
}

type ReadFields = { fields: ProductFields; requestedSlug: string }

const orNull = (value: string) => (value ? value : null)
const idOrNull = (value: string) => (value ? Number(value) : null)

/** Lungimile: rotunjite la cm, fără dubluri, crescător. */
const normalizeLengths = (lengths: number[]): number[] =>
  [...new Set(lengths.map((length) => Math.round(length * 100)))].sort((a, b) => a - b).map((cm) => cm / 100)

/** La adăugare, câmpurile lipsă iau valorile goale; la schimbare trebuie să vină toate. */
const formInput = (input: unknown, fillMissing: boolean): Record<string, unknown> => {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return Object.fromEntries(
    Object.entries(emptyProductForm).map(([key, empty]) => [key, source[key] ?? (fillMissing ? empty : undefined)]),
  )
}

const readFields = (input: unknown, fillMissing: boolean): Result<ReadFields> => {
  const parsed = productFormSchema.safeParse(formInput(input, fillMissing))
  if (!parsed.success) return invalidInput(parsed.error)
  const form = parsed.data
  const lumber = form.kind === 'lumber'
  const requestedSlug = form.slug ? slugify(form.slug) : ''
  if (form.slug && !requestedSlug) {
    return invalid(CHECK_FIELDS, { slug: 'Adresa trebuie să aibă și litere sau cifre.' })
  }
  const descriptionHtml = sanitizeProductHtml(form.descriptionHtml)
  return ok({
    requestedSlug,
    fields: {
      title: form.title,
      kind: form.kind,
      categoryId: idOrNull(form.categoryId),
      brandId: idOrNull(form.brandId),
      shortDescription: orNull(form.shortDescription),
      descriptionHtml: descriptionHtml || null,
      specs: form.specs.map((spec) => ({ label: spec.label, value: spec.value })),
      // Câmpurile de cherestea există doar la cherestea.
      lumberType: lumber && form.lumberType ? form.lumberType : null,
      thicknessCm: lumber ? parseDecimal(form.thicknessCm) : null,
      widthCm: lumber ? parseDecimal(form.widthCm) : null,
      species: lumber ? orNull(form.species) : null,
      lengthsM: lumber ? normalizeLengths(form.lengthsM) : [],
      saleMode: form.saleMode,
      // Prețul rămâne și la „Cere ofertă”: e doar pentru voi (oferte), pe site nu apare.
      priceBani: form.price ? parseLei(form.price) : null,
      priceUnit: form.priceUnit || null,
      priceNote: orNull(form.priceNote),
      availability: form.availability,
      // „Îl aducem” fără zile: gol (pe site, „La comandă”).
      leadTimeDays: form.availability === 'on_order' && form.leadTimeDays ? Number(form.leadTimeDays) : null,
      supplierId: idOrNull(form.supplierId),
      supplierCode: orNull(form.supplierCode),
      sku: orNull(form.sku),
      lockedFields: LOCKABLE_FIELDS.filter((field) => form.lockedFields.includes(field)),
      metaTitle: orNull(form.metaTitle),
      metaDescription: orNull(form.metaDescription),
      published: form.published,
    },
  })
}

/** Ce se scrie în tabelul `products` (fără lungimi, care au tabelul lor). */
const productColumns = ({ lengthsM: _lengths, ...rest }: ProductFields) => rest

/** Categoria, marca și furnizorul aleși există (altfel mesaj pe câmp, înainte de orice scriere). */
const checkReferences = async (db: DbOrTx, fields: ProductFields): Promise<Failure | null> => {
  const problems: Record<string, string> = {}
  if (fields.categoryId !== null) {
    const [row] = await db.select({ id: categories.id }).from(categories).where(eq(categories.id, fields.categoryId))
    if (!row) problems.categoryId = 'Categoria aleasă nu mai există. Alege alta.'
  }
  if (fields.brandId !== null) {
    const [row] = await db.select({ id: brands.id }).from(brands).where(eq(brands.id, fields.brandId))
    if (!row) problems.brandId = 'Marca aleasă nu mai există. Alege alta.'
  }
  if (fields.supplierId !== null) {
    const [row] = await db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.id, fields.supplierId))
    if (!row) problems.supplierId = 'Furnizorul ales nu mai există. Alege altul.'
  }
  return Object.keys(problems).length > 0 ? invalid(CHECK_FIELDS, problems) : null
}

const duplicateSupplierCode = (title: string | null): Failure =>
  fail('conflict', 'Furnizorul are deja un produs cu codul ăsta.', {
    supplierCode: title
      ? `Codul e deja la produsul „${title}” al aceluiași furnizor.`
      : 'Tocmai a primit alt produs al furnizorului codul ăsta. Verifică codul.',
  })

const supplierCodeHolder = async (db: DbOrTx, fields: ProductFields, exceptId?: number): Promise<string | null> => {
  if (fields.supplierId === null || fields.supplierCode === null) return null
  const conditions = [eq(products.supplierId, fields.supplierId), eq(products.supplierCode, fields.supplierCode)]
  if (exceptId) conditions.push(ne(products.id, exceptId))
  const [row] = await db.select({ title: products.title }).from(products).where(and(...conditions)).limit(1)
  return row?.title ?? null
}

// ——— Adresa pe site ———

const slugConflict = (message: string): Failure => fail('conflict', 'Adresa pe site e deja folosită.', { slug: message })

/**
 * Adresa cerută de om (verificată) sau una liberă, făcută din nume. O adresă veche a aceluiași produs
 * se poate lua înapoi; cea a altui produs, nu (trimite deja la el).
 */
const resolveSlug = async (
  tx: DbOrTx,
  requested: string,
  title: string,
  productId: number | null,
): Promise<Result<string>> => {
  if (requested) {
    const [holder] = await tx
      .select({ id: products.id, title: products.title })
      .from(products)
      .where(eq(products.slug, requested))
    if (holder && holder.id !== productId) {
      return slugConflict(`Adresa asta e deja a produsului „${holder.title}”. Alege alta.`)
    }
    const [redirect] = await tx
      .select({ productId: productSlugRedirects.productId, title: products.title })
      .from(productSlugRedirects)
      .innerJoin(products, eq(products.id, productSlugRedirects.productId))
      .where(eq(productSlugRedirects.oldSlug, requested))
    if (redirect && redirect.productId !== productId) {
      return slugConflict(
        `Adresa asta e o adresă veche a produsului „${redirect.title}” și trimite la el. Alege alta sau scoate-o întâi de la produsul acela.`,
      )
    }
    return ok(requested)
  }

  const base = slugify(title) || 'produs'
  const pattern = or(eq(products.slug, base), like(products.slug, `${base}-%`))
  const taken = new Set(
    (
      await tx
        .select({ slug: products.slug })
        .from(products)
        .where(productId ? and(pattern, ne(products.id, productId)) : pattern)
    ).map((row) => row.slug),
  )
  const redirectPattern = or(eq(productSlugRedirects.oldSlug, base), like(productSlugRedirects.oldSlug, `${base}-%`))
  for (const row of await tx
    .select({ slug: productSlugRedirects.oldSlug })
    .from(productSlugRedirects)
    .where(productId ? and(redirectPattern, ne(productSlugRedirects.productId, productId)) : redirectPattern)) {
    taken.add(row.slug)
  }
  if (!taken.has(base)) return ok(base)
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return ok(`${base}-${suffix}`)
}

// ——— Lungimile ———

/**
 * Lungimile dorite, cu id-urile rândurilor păstrate pentru cele care rămân (stocul se leagă de ele).
 * O lungime scoasă care are mișcări de stoc nu se șterge: primește `archivedAt` (mișcările vechi rămân
 * legate de ea). Adăugată din nou, același rând revine (indexul unic pe produs + lungime nu lasă altul).
 */
const syncLengths = async (tx: DbOrTx, productId: number, wanted: number[], now: Date): Promise<void> => {
  const existing = await tx
    .select({
      id: productLengths.id,
      lengthM: productLengths.lengthM,
      position: productLengths.position,
      archivedAt: productLengths.archivedAt,
    })
    .from(productLengths)
    .where(eq(productLengths.productId, productId))
  const key = (meters: number) => Math.round(meters * 100)
  const wantedKeys = new Set(wanted.map(key))
  const removed = existing.filter((row) => !row.archivedAt && !wantedKeys.has(key(row.lengthM))).map((row) => row.id)
  if (removed.length > 0) {
    // Produsul e blocat (lockProduct), iar orice scriere de stoc îl blochează întâi: lista nu se schimbă până la sfârșit.
    const used = new Set(
      (
        await tx
          .selectDistinct({ id: stockMovements.productLengthId })
          .from(stockMovements)
          .where(and(eq(stockMovements.productId, productId), inArray(stockMovements.productLengthId, removed)))
      ).map((row) => row.id),
    )
    const toDelete = removed.filter((id) => !used.has(id))
    const toArchive = removed.filter((id) => used.has(id))
    if (toDelete.length > 0) await tx.delete(productLengths).where(inArray(productLengths.id, toDelete))
    if (toArchive.length > 0) await tx.update(productLengths).set({ archivedAt: now }).where(inArray(productLengths.id, toArchive))
  }
  const byKey = new Map(existing.map((row) => [key(row.lengthM), row]))
  for (const [position, lengthM] of wanted.entries()) {
    const row = byKey.get(key(lengthM))
    if (!row) await tx.insert(productLengths).values({ productId, lengthM, position })
    else if (row.archivedAt) {
      await tx.update(productLengths).set({ archivedAt: null, position }).where(eq(productLengths.id, row.id))
    } else if (row.position !== position) await tx.update(productLengths).set({ position }).where(eq(productLengths.id, row.id))
  }
}

/** Lungimile de acum ale produsului (fără cele scoase, păstrate doar pentru stocul vechi). */
const lengthsOf = async (db: DbOrTx, productId: number): Promise<number[]> =>
  (
    await db
      .select({ lengthM: productLengths.lengthM })
      .from(productLengths)
      .where(and(eq(productLengths.productId, productId), isNull(productLengths.archivedAt)))
      .orderBy(asc(productLengths.position), asc(productLengths.lengthM))
  ).map((row) => row.lengthM)

// ——— Stocul ———

export const HAS_STOCK_MOVEMENTS = 'Produsul are mișcări de stoc. Scoate-l din vânzare în loc să-l ștergi.'

const hasStockMovements = async (db: DbOrTx, productId: number): Promise<boolean> => {
  const [row] = await db
    .select({ id: stockMovements.id })
    .from(stockMovements)
    .where(eq(stockMovements.productId, productId))
    .limit(1)
  return Boolean(row)
}

/**
 * Are mișcări care încă contează: nu o anulare și neanulată. O greșeală anulată nu blochează felul sau
 * unitatea produsului pentru totdeauna (ștergerea rămâne oprită de orice mișcare, prin cheia din bază).
 */
const hasLiveStockMovements = async (db: DbOrTx, productId: number): Promise<boolean> => {
  const rows = await db.execute<{ found: number }>(sql`select 1 as found from stock_movements m
    where m.product_id = ${productId} and m.kind <> 'anulare'
      and not exists (select 1 from stock_movements r where r.reverses_id = m.id)
    limit 1`)
  return rows.rows.length > 0
}

/** Unitatea în care se ține stocul (bucăți la cherestea, altfel unitatea produsului): ca în `forms/stock`. */
const stockUnitOf = (fields: { kind: ProductKind; priceUnit: PriceUnit | null }): PriceUnit =>
  fields.kind === 'lumber' ? 'buc' : (fields.priceUnit ?? 'buc')

/**
 * Un produs cu mișcări de stoc nu-și schimbă felul (cheresteaua se ține pe lungimi, restul fără) și nici
 * unitatea stocului: mișcările vechi ar însemna altceva. La cherestea, unitatea prețului se poate schimba
 * (stocul e oricum în bucăți).
 */
const stockLockedChange = (before: ProductFields, after: ProductFields): Failure | null => {
  if (before.kind !== after.kind) {
    return fail('conflict', 'Produsul are mișcări de stoc, deci felul lui nu se mai poate schimba.', {
      kind: 'Produsul are mișcări de stoc: cheresteaua se ține pe lungimi, în bucăți, iar restul produselor fără lungimi. Lasă felul cum era sau adaugă un produs nou.',
    })
  }
  const unit = stockUnitOf(before)
  if (unit !== stockUnitOf(after)) {
    const label = PRICE_UNIT_LABELS[unit]
    return fail('conflict', 'Produsul are mișcări de stoc, deci unitatea nu se mai poate schimba.', {
      priceUnit: `Stocul lui se ține în „${label}”: altă unitate ar face stocul greșit. Lasă „${label}” sau adaugă un produs nou.`,
    })
  }
  return null
}

/** Cheile spre stoc, prinse dacă totuși cad (cu produsul blocat nu ar trebui): `conflict` cu mesaj, nu eroare 500. */
const STOCK_LINKS: Record<string, string> = {
  stock_movements_product_id_products_id_fk: HAS_STOCK_MOVEMENTS,
  stock_movements_product_length_fk:
    'O lungime pe care ai scos-o tocmai a primit mișcări de stoc. Reîncarcă pagina și încearcă din nou.',
  stock_minimums_product_length_fk: 'Stocul minim al unei lungimi tocmai s-a schimbat. Reîncarcă pagina și încearcă din nou.',
}

const stockLinkConflict = (error: unknown): Failure | null => {
  const constraint = foreignKeyViolation(error)
  return constraint && STOCK_LINKS[constraint] ? conflict(STOCK_LINKS[constraint]) : null
}

// ——— Istoricul ———

const parentCategory = alias(categories, 'parent_category')

const categoryLabels = async (db: DbOrTx, ids: number[]): Promise<Map<number, string>> => {
  if (ids.length === 0) return new Map()
  const rows = await db
    .select({ id: categories.id, title: categories.title, parentTitle: parentCategory.title })
    .from(categories)
    .leftJoin(parentCategory, eq(parentCategory.id, categories.parentId))
    .where(inArray(categories.id, ids))
  return new Map(rows.map((row) => [row.id, row.parentTitle ? `${row.parentTitle} › ${row.title}` : row.title]))
}

/** În istoric, categoria, marca și furnizorul apar cu numele lor, nu doar cu id-ul. */
const withNames = async (db: DbOrTx, changes: AuditChanges): Promise<AuditChanges> => {
  const result: AuditChanges = { ...changes }
  const idsOf = (key: string) =>
    [changes[key]?.from, changes[key]?.to].filter((value): value is number => typeof value === 'number')
  const named = (key: string, names: Map<number, string>) => {
    const change = changes[key]
    if (!change) return
    const label = (value: unknown) =>
      typeof value === 'number' ? { id: value, name: names.get(value) ?? `#${value}` } : null
    result[key] = { from: label(change.from), to: label(change.to) }
  }
  if (changes.categoryId) named('categoryId', await categoryLabels(db, idsOf('categoryId')))
  if (changes.brandId) {
    const ids = idsOf('brandId')
    const rows = ids.length ? await db.select({ id: brands.id, name: brands.name }).from(brands).where(inArray(brands.id, ids)) : []
    named('brandId', new Map(rows.map((row) => [row.id, row.name])))
  }
  if (changes.supplierId) {
    const ids = idsOf('supplierId')
    const rows = ids.length
      ? await db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(inArray(suppliers.id, ids))
      : []
    named('supplierId', new Map(rows.map((row) => [row.id, row.name])))
  }
  return result
}

/** „A schimbat prețul și disponibilitatea.”, „L-a pus pe site.”, „A adăugat lungimea de 6 m.” */
export const summarizeProductChanges = (changes: AuditChanges): string => {
  const keys = Object.keys(changes)
  const sentences: string[] = []
  const rest = keys.filter((key) => key !== 'published')

  if (rest.length === 1 && rest[0] === 'lengthsM') {
    const before = (changes.lengthsM!.from as number[] | null) ?? []
    const after = (changes.lengthsM!.to as number[] | null) ?? []
    const added = after.filter((length) => !before.includes(length))
    const removed = before.filter((length) => !after.includes(length))
    if (added.length > 0 && removed.length === 0) {
      sentences.push(
        added.length === 1
          ? `A adăugat lungimea de ${formatLength(added[0]!)}.`
          : `A adăugat lungimile de ${joinRo(added.map(formatLength))}.`,
      )
    } else if (removed.length > 0 && added.length === 0) {
      sentences.push(
        removed.length === 1
          ? `A scos lungimea de ${formatLength(removed[0]!)}.`
          : `A scos lungimile de ${joinRo(removed.map(formatLength))}.`,
      )
    } else sentences.push('A schimbat lungimile.')
  } else if (rest.length > 0) {
    const words = rest.map((key) => PRODUCT_FIELD_WORDS[key as keyof typeof PRODUCT_FIELD_WORDS] ?? key)
    sentences.push(`A schimbat ${joinRo(words)}.`)
  }
  if (changes.published) sentences.push(changes.published.to ? 'L-a pus pe site.' : 'L-a scos de pe site.')
  return sentences.join(' ')
}

// ——— Citire ———

const listColumns = {
  id: products.id,
  title: products.title,
  slug: products.slug,
  kind: products.kind,
  categoryId: products.categoryId,
  categoryTitle: categories.title,
  parentCategoryTitle: parentCategory.title,
  published: products.published,
  archivedAt: products.archivedAt,
  saleMode: products.saleMode,
  priceBani: products.priceBani,
  priceUnit: products.priceUnit,
  priceNote: products.priceNote,
  availability: products.availability,
  leadTimeDays: products.leadTimeDays,
  // Scris de mână, cu numele tabelelor: în subinterogare, „id” fără tabel ar fi al pozei.
  imageFileId: sql<number | null>`(select pi.file_id from product_images pi where pi.product_id = "products"."id" and pi.placement = 'gallery' order by pi.position, pi.file_id limit 1)`,
}

type ListRow = {
  categoryTitle: string | null
  parentCategoryTitle: string | null
  archivedAt: Date | null
} & Omit<ProductListItem, 'categoryLabel' | 'archived'>

const toListItem = ({ categoryTitle, parentCategoryTitle, archivedAt, ...row }: ListRow): ProductListItem => ({
  ...row,
  categoryLabel: categoryTitle ? (parentCategoryTitle ? `${parentCategoryTitle} › ${categoryTitle}` : categoryTitle) : null,
  archived: archivedAt !== null,
})

const listConditions = (db: DbOrTx, filters: ProductListFilters): SQL | undefined => {
  const conditions: SQL[] = []
  // Fiecare cuvânt: oriunde, sau după rădăcină (pluralul și forma articulată: „pavele” găsește „Pavaj”).
  for (const term of searchTerms(filters.search)) {
    conditions.push(or(...searchTermPatterns(term).map((pattern) => like(products.searchText, pattern)))!)
  }
  const categoryId = filters.categoryId === undefined || filters.categoryId === null || filters.categoryId === '' ? null : parseId(filters.categoryId)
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
  if (filters.kind && (PRODUCT_KINDS as readonly string[]).includes(filters.kind)) {
    conditions.push(eq(products.kind, filters.kind as ProductKind))
  }
  if (filters.published === true || filters.published === false) conditions.push(eq(products.published, filters.published))
  conditions.push(filters.archived ? isNotNull(products.archivedAt) : isNull(products.archivedAt))
  return and(...conditions)
}

export const listProducts = async (
  ctx: ServiceContext,
  filters: ProductListFilters = {},
): Promise<Result<ProductList>> => {
  const allowed = requirePermission(ctx, 'produse', 'read')
  if (!allowed.ok) return allowed

  const where = listConditions(ctx.db, filters)
  const [rows, totals] = await Promise.all([
    ctx.db
      .select(listColumns)
      .from(products)
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .leftJoin(parentCategory, eq(parentCategory.id, categories.parentId))
      .where(where)
      .orderBy(asc(sql`lower(${products.title})`), asc(products.id))
      .limit(PRODUCT_LIST_LIMIT),
    ctx.db
      .select({ total: count() })
      .from(products)
      .leftJoin(categories, eq(categories.id, products.categoryId))
      .where(where),
  ])
  return ok({ items: rows.map(toListItem), total: totals[0]?.total ?? 0, limit: PRODUCT_LIST_LIMIT })
}

export const getProduct = async (ctx: ServiceContext, id: unknown): Promise<Result<Product>> => {
  const allowed = requirePermission(ctx, 'produse', 'read')
  if (!allowed.ok) return allowed

  const productId = parseId(id)
  if (productId === null) return notFound(PRODUCT_NOT_FOUND)

  const [row] = await ctx.db
    .select({
      product: products,
      categoryTitle: categories.title,
      parentCategoryTitle: parentCategory.title,
      brandName: brands.name,
      supplierName: suppliers.name,
    })
    .from(products)
    .leftJoin(categories, eq(categories.id, products.categoryId))
    .leftJoin(parentCategory, eq(parentCategory.id, categories.parentId))
    .leftJoin(brands, eq(brands.id, products.brandId))
    .leftJoin(suppliers, eq(suppliers.id, products.supplierId))
    .where(eq(products.id, productId))
  if (!row) return notFound(PRODUCT_NOT_FOUND)

  const [lengthsM, images, redirects, requests] = await Promise.all([
    lengthsOf(ctx.db, productId),
    ctx.db
      .select({
        fileId: productImages.fileId,
        placement: productImages.placement,
        position: productImages.position,
        alt: files.alt,
        width: files.width,
        height: files.height,
      })
      .from(productImages)
      .innerJoin(files, eq(files.id, productImages.fileId))
      .where(eq(productImages.productId, productId))
      .orderBy(asc(productImages.placement), asc(productImages.position), asc(productImages.fileId)),
    ctx.db
      .select({ oldSlug: productSlugRedirects.oldSlug })
      .from(productSlugRedirects)
      .where(eq(productSlugRedirects.productId, productId))
      .orderBy(asc(productSlugRedirects.createdAt), asc(productSlugRedirects.oldSlug)),
    ctx.db.select({ total: count() }).from(quoteRequestItems).where(eq(quoteRequestItems.productId, productId)),
  ])

  const { product } = row
  return ok({
    id: product.id,
    version: product.version,
    title: product.title,
    slug: product.slug,
    kind: product.kind,
    categoryId: product.categoryId,
    brandId: product.brandId,
    shortDescription: product.shortDescription,
    descriptionHtml: product.descriptionHtml,
    specs: product.specs,
    lumberType: product.lumberType,
    thicknessCm: product.thicknessCm,
    widthCm: product.widthCm,
    species: product.species,
    lengthsM,
    saleMode: product.saleMode,
    priceBani: product.priceBani,
    priceUnit: product.priceUnit,
    priceNote: product.priceNote,
    availability: product.availability,
    leadTimeDays: product.leadTimeDays,
    supplierId: product.supplierId,
    sku: product.sku,
    lockedFields: product.lockedFields,
    metaTitle: product.metaTitle,
    metaDescription: product.metaDescription,
    published: product.published,
    archivedAt: product.archivedAt,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
    categoryLabel: row.categoryTitle
      ? row.parentCategoryTitle
        ? `${row.parentCategoryTitle} › ${row.categoryTitle}`
        : row.categoryTitle
      : null,
    brandName: row.brandName,
    // Furnizorul (numele și codul lui) îl vede doar cine are „Vede” la Furnizori.
    supplierName: seesSuppliers(ctx) ? row.supplierName : null,
    supplierCode: seesSuppliers(ctx) ? product.supplierCode : null,
    images,
    redirects: redirects.map((redirect) => redirect.oldSlug),
    requestCount: requests[0]?.total ?? 0,
  })
}

/**
 * Ce se poate alege în formularul produsului: categoriile (cu cea de deasupra), mărcile și furnizorii.
 * Lista furnizorilor o primește doar cine are „Vede” la Furnizori; ceilalți nu primesc niciun furnizor
 * (nici pe cel al produsului), iar serviciul le păstrează furnizorul neschimbat la salvare.
 */
export const productFormOptions = async (ctx: ServiceContext): Promise<Result<ProductFormOptions>> => {
  const allowed = requirePermission(ctx, 'produse', 'read')
  if (!allowed.ok) return allowed

  const supplierRows = seesSuppliers(ctx)
    ? ctx.db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).orderBy(asc(sql`lower(${suppliers.name})`))
    : Promise.resolve([])
  const [categoryRows, brandRows, supplierList] = await Promise.all([
    ctx.db
      .select({
        id: categories.id,
        title: categories.title,
        parentId: categories.parentId,
        sortOrder: categories.sortOrder,
      })
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(sql`lower(${categories.title})`)),
    ctx.db.select({ id: brands.id, name: brands.name }).from(brands).orderBy(asc(sql`lower(${brands.name})`)),
    supplierRows,
  ])
  // Părinții în ordinea lor, fiecare urmat de subcategoriile lui.
  const titleOf = new Map(categoryRows.map((row) => [row.id, row.title]))
  const roots = categoryRows.filter((row) => row.parentId === null || !titleOf.has(row.parentId))
  const ordered: CategoryOption[] = []
  for (const root of roots) {
    ordered.push({ id: root.id, title: root.title, parentId: null, label: root.title })
    for (const child of categoryRows.filter((row) => row.parentId === root.id)) {
      ordered.push({ id: child.id, title: child.title, parentId: root.id, label: `${root.title} › ${child.title}` })
    }
  }
  return ok({ categories: ordered, brands: brandRows, suppliers: supplierList, canSeeSuppliers: seesSuppliers(ctx) })
}

// ——— Scriere ———

export type SavedProduct = { id: number; version: number; slug: string }

const translateUnique = (error: unknown): Failure | null => {
  const stock = stockLinkConflict(error)
  if (stock) return stock
  const constraint = uniqueViolation(error)
  if (constraint === 'products_supplier_code_unique') return duplicateSupplierCode(null)
  if (constraint === 'products_slug_unique' || constraint === 'product_slug_redirects_pkey') {
    return slugConflict('Tocmai a luat cineva adresa asta. Alege alta.')
  }
  // Categoria, marca sau furnizorul ales a fost șters între verificare și salvare.
  return vanishedReference(foreignKeyViolation(error))
}

/**
 * Cine nu vede furnizorii nu-i poate nici schimba prin formularul produsului: la adăugare produsul
 * rămâne fără furnizor, la schimbare se păstrează cel de acum (formularul lui nu are câmpurile).
 */
const keepSupplier = (
  ctx: ServiceContext,
  fields: ProductFields,
  current: { supplierId: number | null; supplierCode: string | null } = { supplierId: null, supplierCode: null },
): ProductFields => (seesSuppliers(ctx) ? fields : { ...fields, supplierId: current.supplierId, supplierCode: current.supplierCode })

export const createProduct = async (ctx: ServiceContext, input: unknown): Promise<Result<SavedProduct>> => {
  const allowed = requirePermission(ctx, 'produse', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const read = readFields(input, true)
  if (!read.ok) return read
  const { requestedSlug } = read.data
  const fields = keepSupplier(ctx, read.data.fields)

  try {
    const result = await ctx.db.transaction(async (tx): Promise<Result<SavedProduct>> => {
      const problem = await checkReferences(tx, fields)
      if (problem) return problem
      const codeHolder = await supplierCodeHolder(tx, fields)
      if (codeHolder) return duplicateSupplierCode(codeHolder)

      await lockSlugs(tx)
      const slug = await resolveSlug(tx, requestedSlug, fields.title, null)
      if (!slug.ok) return slug

      const names = await searchNames(tx, fields.categoryId, fields.brandId)
      const [row] = await tx
        .insert(products)
        .values({
          ...productColumns(fields),
          slug: slug.data,
          searchText: productSearchText(fields, names),
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returning({ id: products.id, version: products.version })
      const id = row!.id
      await syncLengths(tx, id, fields.lengthsM, ctx.now)

      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'product',
        entityId: id,
        action: 'create',
        summary: `A adăugat produsul „${fields.title}”${fields.published ? ' și l-a pus pe site' : ''}.`,
        at: ctx.now,
      })
      return ok({ id, version: row!.version, slug: slug.data })
    })
    if (result.ok && fields.published) await revalidateCatalog(ctx.db, [result.data.slug])
    return result
  } catch (error) {
    const translated = translateUnique(error)
    if (translated) return translated
    throw error
  }
}

/** Valorile de acum ale produsului, în forma câmpurilor, ca să se vadă ce s-a schimbat. */
const currentFields = (row: typeof products.$inferSelect, lengthsM: number[]): ProductFields => ({
  title: row.title,
  kind: row.kind,
  categoryId: row.categoryId,
  brandId: row.brandId,
  shortDescription: row.shortDescription,
  descriptionHtml: row.descriptionHtml,
  specs: row.specs,
  lumberType: row.lumberType,
  thicknessCm: row.thicknessCm,
  widthCm: row.widthCm,
  species: row.species,
  // Ordinea din bază nu contează la comparare (lungimile copiate pot fi în altă ordine): crescător.
  lengthsM: normalizeLengths(lengthsM),
  saleMode: row.saleMode,
  priceBani: row.priceBani,
  priceUnit: row.priceUnit,
  priceNote: row.priceNote,
  availability: row.availability,
  leadTimeDays: row.leadTimeDays,
  supplierId: row.supplierId,
  supplierCode: row.supplierCode,
  sku: row.sku,
  lockedFields: row.lockedFields,
  metaTitle: row.metaTitle,
  metaDescription: row.metaDescription,
  published: row.published,
})

/** `input` = câmpurile formularului (toate) plus `id` și `version` (versiunea citită când s-a deschis pagina). */
export const updateProduct = async (ctx: ServiceContext, input: unknown): Promise<Result<SavedProduct>> => {
  const allowed = requirePermission(ctx, 'produse', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = productRefSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const read = readFields(input, false)
  if (!read.ok) return read
  const { requestedSlug } = read.data

  try {
    const result = await ctx.db.transaction(
      async (tx): Promise<Result<SavedProduct & { oldSlug: string; changed: boolean }>> => {
        const locked = await lockProduct(tx, id, version)
        if (!locked.ok) return locked
        const current = locked.data
        const fields = keepSupplier(ctx, read.data.fields, current)

        if (fields.published && current.archivedAt) {
          return invalid(ARCHIVED_NO_PUBLISH, { published: ARCHIVED_NO_PUBLISH })
        }

        const before = currentFields(current, await lengthsOf(tx, id))
        const slugChanging = requestedSlug !== current.slug
        let slug = current.slug
        if (slugChanging) {
          await lockSlugs(tx)
          const resolved = await resolveSlug(tx, requestedSlug, fields.title, id)
          if (!resolved.ok) return resolved
          slug = resolved.data
        }

        const fieldChanges = diffChanges(before, fields)
        const changes: AuditChanges = { ...(fieldChanges ?? {}) }
        if (slug !== current.slug) changes.slug = { from: current.slug, to: slug }
        if (Object.keys(changes).length === 0) {
          return ok({ id, version, slug, oldSlug: current.slug, changed: false })
        }

        const problem = await checkReferences(tx, fields)
        if (problem) return problem
        const stockProblem = stockLockedChange(before, fields)
        if (stockProblem && (await hasLiveStockMovements(tx, id))) return stockProblem
        if (changes.supplierId || changes.supplierCode) {
          const codeHolder = await supplierCodeHolder(tx, fields, id)
          if (codeHolder) return duplicateSupplierCode(codeHolder)
        }

        // De aici încolo se scrie: orice problemă se aruncă, ca tranzacția să se anuleze.
        if (slug !== current.slug) {
          // Înapoi la o adresă veche a lui: nu mai e adresă veche.
          await tx
            .delete(productSlugRedirects)
            .where(and(eq(productSlugRedirects.oldSlug, slug), eq(productSlugRedirects.productId, id)))
          await tx
            .insert(productSlugRedirects)
            .values({ oldSlug: current.slug, productId: id, createdAt: ctx.now })
            .onConflictDoUpdate({ target: productSlugRedirects.oldSlug, set: { productId: id, createdAt: ctx.now } })
        }

        const names = await searchNames(tx, fields.categoryId, fields.brandId)
        const [saved] = await tx
          .update(products)
          .set({
            ...productColumns(fields),
            slug,
            searchText: productSearchText(fields, names),
            version: sql`${products.version} + 1`,
            updatedAt: ctx.now,
          })
          .where(and(eq(products.id, id), eq(products.version, version)))
          .returning({ version: products.version })
        if (!saved) throw new Error(PRODUCT_CONFLICT)
        if (changes.lengthsM) await syncLengths(tx, id, fields.lengthsM, ctx.now)

        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'product',
          entityId: id,
          action: 'update',
          summary: summarizeProductChanges(changes),
          changes: await withNames(tx, changes),
          at: ctx.now,
        })
        return ok({ id, version: saved.version, slug, oldSlug: current.slug, changed: true })
      },
    )
    if (!result.ok) return result
    const { oldSlug, changed, ...saved } = result.data
    if (changed) await revalidateCatalog(ctx.db, [saved.slug, oldSlug])
    return ok(saved)
  } catch (error) {
    const translated = translateUnique(error)
    if (translated) return translated
    throw error
  }
}

/** Scoate o adresă veche (redirectul) de la produs, ca adresa să poată fi folosită de alt produs. */
export const removeSlugRedirect = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'produse', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = productRefSchema.extend({ oldSlug: z.string().trim().min(1).max(300) }).safeParse(input)
  if (!parsed.success) return invalid('Nu știm ce adresă veche vrei să scoți. Reîncarcă pagina.')
  const { id, version, oldSlug } = parsed.data

  const result = await ctx.db.transaction(async (tx): Promise<Result<{ version: number; slug: string }>> => {
    const locked = await lockProduct(tx, id, version)
    if (!locked.ok) return locked
    await lockSlugs(tx)
    const [removed] = await tx
      .delete(productSlugRedirects)
      .where(and(eq(productSlugRedirects.oldSlug, oldSlug), eq(productSlugRedirects.productId, id)))
      .returning({ oldSlug: productSlugRedirects.oldSlug })
    if (!removed) return notFound('Adresa veche nu mai e la produs. Reîncarcă pagina.')

    const [saved] = await tx
      .update(products)
      .set({ version: sql`${products.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(products.id, id), eq(products.version, version)))
      .returning({ version: products.version })
    if (!saved) throw new Error(PRODUCT_CONFLICT)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'product',
      entityId: id,
      action: 'update',
      summary: `A scos adresa veche /produs/${oldSlug}: nu mai trimite la produs.`,
      changes: { redirects: { from: oldSlug, to: null } },
      at: ctx.now,
    })
    return ok({ version: saved.version, slug: locked.data.slug })
  })
  if (!result.ok) return result
  await revalidateCatalog(ctx.db, [oldSlug])
  return ok({ version: result.data.version })
}

const changeArchive = async (
  ctx: ServiceContext,
  input: unknown,
  archive: boolean,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'produse', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = productRefSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const result = await ctx.db.transaction(
    async (tx): Promise<Result<{ id: number; version: number; slug: string; changed: boolean }>> => {
      const locked = await lockProduct(tx, id, version)
      if (!locked.ok) return locked
      const current = locked.data
      if ((current.archivedAt !== null) === archive) return ok({ id, version, slug: current.slug, changed: false })

      const archivedAt = archive ? ctx.now : null
      // Scos din vânzare = nu se mai vede nici pe site. Pus înapoi: rămâne ascuns până îl pornește cineva.
      const published = archive ? false : current.published
      const [saved] = await tx
        .update(products)
        .set({ archivedAt, published, version: sql`${products.version} + 1`, updatedAt: ctx.now })
        .where(and(eq(products.id, id), eq(products.version, version)))
        .returning({ version: products.version })
      if (!saved) throw new Error(PRODUCT_CONFLICT)

      const changes: AuditChanges = { archivedAt: { from: current.archivedAt, to: archivedAt } }
      if (published !== current.published) changes.published = { from: current.published, to: published }
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'product',
        entityId: id,
        action: 'update',
        summary: archive
          ? `L-a scos din vânzare${current.published ? ' (și de pe site)' : ''}.`
          : 'L-a pus înapoi în vânzare. Pe site apare după ce îl pornește cineva.',
        changes,
        at: ctx.now,
      })
      return ok({ id, version: saved.version, slug: current.slug, changed: true })
    },
  )
  if (!result.ok) return result
  if (result.data.changed) await revalidateCatalog(ctx.db, [result.data.slug])
  return ok({ id, version: result.data.version })
}

/** „Scoate din vânzare”: nu mai apare pe site și nici la cereri noi, dar rămâne pentru cererile vechi. */
export const archiveProduct = (ctx: ServiceContext, input: unknown) => changeArchive(ctx, input, true)

/** „Pune înapoi în vânzare”: rămâne ascuns de pe site până îl pornește cineva. */
export const restoreProduct = (ctx: ServiceContext, input: unknown) => changeArchive(ctx, input, false)

export const usedInRequestsMessage = (count: number): string =>
  `Produsul e în ${countRo(count, 'o cerere', 'cereri')}, deci nu se poate șterge. Scoate-l din vânzare: dispare de pe site, iar cererile îl păstrează.`

/**
 * Șterge produsul, doar dacă n-a fost niciodată într-o cerere. Lungimile, adresele vechi și legăturile
 * cu pozele pleacă odată cu el; pozele pe care nu le mai folosește nimeni se șterg și de pe disc.
 */
export const deleteProduct = async (
  ctx: ServiceContext,
  input: unknown,
  options: { root?: string } = {},
): Promise<Result<{ id: number; title: string }>> => {
  const allowed = requirePermission(ctx, 'produse', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = productRefSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce produs vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  // Cheia din stoc are mesajul ei (prinsă înaintea celei generale din `refuseIfLinked`).
  const withStockMessage = async <T>(work: () => Promise<Result<T>>): Promise<Result<T>> => {
    try {
      return await work()
    } catch (error) {
      const stock = stockLinkConflict(error)
      if (stock) return stock
      throw error
    }
  }

  const result = await refuseIfLinked(() => withStockMessage(() => ctx.db.transaction(
    async (tx): Promise<Result<{ id: number; title: string; slugs: string[]; removedKeys: string[] }>> => {
      // Cu produsul blocat, o cerere (sau o mișcare de stoc) nu-l poate folosi până la sfârșitul tranzacției.
      const locked = await lockProduct(tx, id, version)
      if (!locked.ok) return locked
      const current = locked.data

      const [used] = await tx.select({ total: count() }).from(quoteRequestItems).where(eq(quoteRequestItems.productId, id))
      if ((used?.total ?? 0) > 0) return conflict(usedInRequestsMessage(used!.total))
      if (await hasStockMovements(tx, id)) return conflict(HAS_STOCK_MOVEMENTS)

      // Pe rând: o tranzacție are o singură conexiune.
      const lengthsM = await lengthsOf(tx, id)
      const imageRows = await tx
        .select({ fileId: productImages.fileId, placement: productImages.placement })
        .from(productImages)
        .where(eq(productImages.productId, id))
      const redirectRows = await tx
        .select({ oldSlug: productSlugRedirects.oldSlug })
        .from(productSlugRedirects)
        .where(eq(productSlugRedirects.productId, id))

      await tx.delete(products).where(eq(products.id, id))
      const removedKeys = await deleteUnusedFiles(
        tx,
        imageRows.map((image) => image.fileId),
      )

      const { searchText: _search, version: _version, ...snapshot } = current
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'product',
        entityId: id,
        action: 'delete',
        summary: `A șters produsul „${current.title}”.`,
        changes: {
          ...Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [key, { from: value, to: null }])),
          lengthsM: { from: lengthsM, to: null },
          images: { from: imageRows, to: null },
          redirects: { from: redirectRows.map((row) => row.oldSlug), to: null },
        },
        at: ctx.now,
      })
      return ok({
        id,
        title: current.title,
        // Adresa de acum și cele vechi (care trimiteau la el) se reîmprospătează pe site.
        slugs: [current.slug, ...redirectRows.map((row) => row.oldSlug)],
        removedKeys,
      })
    },
  )), 'products', 'Între timp s-a legat ceva de produs. Reîncarcă pagina și încearcă din nou.')
  if (!result.ok) return result
  await removeFromDisk(result.data.removedKeys, options.root)
  await revalidateCatalog(ctx.db, result.data.slugs)
  return ok({ id, title: result.data.title })
}
