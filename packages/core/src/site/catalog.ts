/**
 * Ce citește site-ul public din catalog. E intrare publică: fără coleg, deci fără drepturi, dar și
 * fără nimic din ce nu se vede pe site:
 * - produsele cu „Se vede pe site” și nescoase din vânzare (`published`, fără `archivedAt`);
 * - prețul doar la „Preț afișat” (`saleMode = 'price'`). La „Cere ofertă” prețul e intern (pentru
 *   oferte): nu se citește deloc din bază, deci nu poate ajunge în pagină, în JSON-LD sau în browser;
 * - fără furnizor, codul de la furnizor, `searchText` (are coduri interne) și `lockedFields`.
 * Categoriile n-au „ascunsă” în schemă: se văd toate, ca în Payload.
 *
 * Rezultatele sunt date simple (momentele ca text ISO), ca site-ul să le poată ține în cache-ul Next.
 * Doar pe server.
 */
import type { DbOrTx } from '@mateka/db'
import { brands, categories, files, productImages, productLengths, products, productSlugRedirects } from '@mateka/db/schema'
import type {
  Availability,
  LumberType,
  PriceUnit,
  ProductImagePlacement,
  ProductKind,
  ProductSpec,
} from '@mateka/db/values'
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm'

import { sanitizeProductHtml } from '../html'

/** O poză publică: se servește după `id`. `alt` gol = site-ul pune titlul. */
export type SiteImage = { id: number; alt: string | null; width: number | null; height: number | null }

export type SiteCategory = {
  id: number
  title: string
  slug: string
  parentId: number | null
  sortOrder: number
  description: string | null
  metaTitle: string | null
  metaDescription: string | null
  image: SiteImage | null
  updatedAt: string
}

export type SiteBrand = { id: number; name: string; slug: string; logo: SiteImage | null }

/** Prețul afișat: există doar la „Preț afișat” cu preț completat. Cu TVA, în bani. */
export type SitePrice = { bani: number; unit: PriceUnit | null; note: string | null }

export type SiteLumber = {
  type: LumberType | null
  thicknessCm: number | null
  widthCm: number | null
  /** Lungimile pe care le aveți, în ordinea din admin. */
  lengthsM: number[]
}

/** Un produs din listări (catalog, căutare, cherestea, sitemap). */
export type SiteProductSummary = {
  id: number
  slug: string
  title: string
  kind: ProductKind
  categoryId: number
  brandName: string | null
  shortDescription: string | null
  specs: ProductSpec[]
  availability: Availability
  leadTimeDays: number | null
  /** Null la „Cere ofertă” (și la „Preț afișat” fără preț): pe site apare „Preț la cerere”. */
  price: SitePrice | null
  /** Unitatea în care se vinde produsul (eticheta cantității); nu e un preț. */
  unit: PriceUnit | null
  /** Doar la cherestea. */
  lumber: SiteLumber | null
  /** Prima poză din galerie. */
  image: SiteImage | null
  updatedAt: string
}

/** Pagina produsului. */
export type SiteProduct = SiteProductSummary & {
  sku: string | null
  metaTitle: string | null
  metaDescription: string | null
  /** HTML curățat cu `sanitizeProductHtml`; gol = fără descriere. */
  descriptionHtml: string
  brand: { id: number; name: string; slug: string } | null
  gallery: SiteImage[]
  descriptionImages: SiteImage[]
}

/** Ce se vede pe site: publicat, nescos din vânzare și cu categorie. */
export const visibleProduct = () =>
  and(eq(products.published, true), isNull(products.archivedAt), isNotNull(products.categoryId))

/**
 * Prețul se alege în SQL: la „Cere ofertă” coloana nu ajunge niciodată în procesul site-ului.
 * Un preț 0 nu se arată („0,00 lei” ar fi o greșeală de completare).
 */
const shownPriceBani = sql<number | null>`case when ${products.saleMode} = 'price' and ${products.priceBani} > 0 then ${products.priceBani} end`
const shownPriceNote = sql<string | null>`case when ${products.saleMode} = 'price' and ${products.priceBani} > 0 then ${products.priceNote} end`

const summaryColumns = {
  id: products.id,
  slug: products.slug,
  title: products.title,
  kind: products.kind,
  categoryId: products.categoryId,
  brandName: brands.name,
  shortDescription: products.shortDescription,
  specs: products.specs,
  availability: products.availability,
  leadTimeDays: products.leadTimeDays,
  priceBani: shownPriceBani,
  priceNote: shownPriceNote,
  priceUnit: products.priceUnit,
  lumberType: products.lumberType,
  thicknessCm: products.thicknessCm,
  widthCm: products.widthCm,
  updatedAt: products.updatedAt,
}

type SummaryRow = {
  id: number
  slug: string
  title: string
  kind: ProductKind
  categoryId: number | null
  brandName: string | null
  shortDescription: string | null
  specs: ProductSpec[]
  availability: Availability
  leadTimeDays: number | null
  priceBani: number | null
  priceNote: string | null
  priceUnit: PriceUnit | null
  lumberType: LumberType | null
  thicknessCm: number | null
  widthCm: number | null
  updatedAt: Date
}

const blank = (value: string | null | undefined): string | null => (value && value.trim() ? value : null)

const toImage = (row: { id: number; alt: string | null; width: number | null; height: number | null }): SiteImage => ({
  id: row.id,
  alt: blank(row.alt),
  width: row.width,
  height: row.height,
})

const toSummary = (row: SummaryRow, lengthsM: number[], image: SiteImage | null): SiteProductSummary => ({
  id: row.id,
  slug: row.slug,
  title: row.title,
  kind: row.kind,
  // `visibleProduct` cere categoria; `?? 0` doar pentru tip.
  categoryId: row.categoryId ?? 0,
  brandName: blank(row.brandName),
  shortDescription: blank(row.shortDescription),
  specs: (row.specs ?? [])
    .filter((spec) => spec && typeof spec.label === 'string' && typeof spec.value === 'string')
    .map((spec) => ({ label: spec.label, value: spec.value })),
  availability: row.availability,
  leadTimeDays: row.leadTimeDays,
  price:
    row.priceBani !== null && row.priceBani !== undefined
      ? { bani: Number(row.priceBani), unit: row.priceUnit, note: blank(row.priceNote) }
      : null,
  unit: row.priceUnit,
  lumber:
    row.kind === 'lumber'
      ? { type: row.lumberType, thicknessCm: row.thicknessCm, widthCm: row.widthCm, lengthsM }
      : null,
  image,
  updatedAt: row.updatedAt.toISOString(),
})

/** Lungimile de cherestea ale produselor date, în ordinea din admin. */
const lengthsByProduct = async (db: DbOrTx, productIds: number[]): Promise<Map<number, number[]>> => {
  const result = new Map<number, number[]>()
  if (productIds.length === 0) return result
  const rows = await db
    .select({ productId: productLengths.productId, lengthM: productLengths.lengthM })
    .from(productLengths)
    // Fără lungimile scoase de la produs (păstrate în admin doar pentru stocul vechi).
    .where(and(inArray(productLengths.productId, productIds), isNull(productLengths.archivedAt)))
    .orderBy(asc(productLengths.productId), asc(productLengths.position), asc(productLengths.lengthM))
  for (const row of rows) result.set(row.productId, [...(result.get(row.productId) ?? []), Number(row.lengthM)])
  return result
}

/** Pozele produselor date, pe loc (galerie / sub descriere), în ordine. Doar fișiere publice. */
const imagesByProduct = async (
  db: DbOrTx,
  productIds: number[],
  placement?: ProductImagePlacement,
): Promise<Map<number, { placement: ProductImagePlacement; image: SiteImage }[]>> => {
  const result = new Map<number, { placement: ProductImagePlacement; image: SiteImage }[]>()
  if (productIds.length === 0) return result
  const rows = await db
    .select({
      productId: productImages.productId,
      placement: productImages.placement,
      id: files.id,
      alt: files.alt,
      width: files.width,
      height: files.height,
    })
    .from(productImages)
    .innerJoin(files, eq(files.id, productImages.fileId))
    .where(
      and(
        inArray(productImages.productId, productIds),
        eq(files.visibility, 'public'),
        placement ? eq(productImages.placement, placement) : undefined,
      ),
    )
    .orderBy(asc(productImages.productId), asc(productImages.placement), asc(productImages.position), asc(files.id))
  for (const row of rows) {
    const list = result.get(row.productId) ?? []
    list.push({ placement: row.placement, image: toImage(row) })
    result.set(row.productId, list)
  }
  return result
}

/** Toate produsele care se văd pe site, după nume (ca în catalogul de azi). */
export const listSiteProducts = async (db: DbOrTx): Promise<SiteProductSummary[]> => {
  const rows: SummaryRow[] = await db
    .select(summaryColumns)
    .from(products)
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(visibleProduct())
    .orderBy(asc(products.title), asc(products.id))
  const ids = rows.map((row) => row.id)
  const lumberIds = rows.filter((row) => row.kind === 'lumber').map((row) => row.id)
  const [lengths, images] = await Promise.all([lengthsByProduct(db, lumberIds), imagesByProduct(db, ids, 'gallery')])
  return rows.map((row) => toSummary(row, lengths.get(row.id) ?? [], images.get(row.id)?.[0]?.image ?? null))
}

/** Produsul de la /produs/<slug>, dacă se vede pe site. */
export const getSiteProduct = async (db: DbOrTx, slug: string): Promise<SiteProduct | null> => {
  if (!slug || slug.length > 300) return null
  const [row] = await db
    .select({
      ...summaryColumns,
      sku: products.sku,
      metaTitle: products.metaTitle,
      metaDescription: products.metaDescription,
      descriptionHtml: products.descriptionHtml,
      brandId: brands.id,
      brandSlug: brands.slug,
    })
    .from(products)
    .leftJoin(brands, eq(brands.id, products.brandId))
    .where(and(eq(products.slug, slug), visibleProduct()))
    .limit(1)
  if (!row) return null
  const [lengths, images] = await Promise.all([
    row.kind === 'lumber' ? lengthsByProduct(db, [row.id]) : Promise.resolve(new Map<number, number[]>()),
    imagesByProduct(db, [row.id]),
  ])
  const all = images.get(row.id) ?? []
  const gallery = all.filter((entry) => entry.placement === 'gallery').map((entry) => entry.image)
  return {
    ...toSummary(row, lengths.get(row.id) ?? [], gallery[0] ?? null),
    sku: blank(row.sku),
    metaTitle: blank(row.metaTitle),
    metaDescription: blank(row.metaDescription),
    // Curățat la salvare; încă o dată aici, ca o descriere scrisă pe altă cale să nu poată strica pagina.
    descriptionHtml: sanitizeProductHtml(row.descriptionHtml),
    brand: row.brandId !== null && row.brandName ? { id: row.brandId, name: row.brandName, slug: row.brandSlug ?? '' } : null,
    gallery,
    descriptionImages: all.filter((entry) => entry.placement === 'description').map((entry) => entry.image),
  }
}

/**
 * O adresă veche de produs (/produs/<slug-vechi>): slug-ul de acum al produsului, doar dacă produsul
 * se vede pe site. Un slug de acum câștigă mereu (site-ul îl caută întâi pe el).
 */
export const findProductRedirect = async (db: DbOrTx, oldSlug: string): Promise<string | null> => {
  if (!oldSlug || oldSlug.length > 300) return null
  const [row] = await db
    .select({ slug: products.slug })
    .from(productSlugRedirects)
    .innerJoin(products, eq(products.id, productSlugRedirects.productId))
    .where(and(eq(productSlugRedirects.oldSlug, oldSlug), visibleProduct()))
    .limit(1)
  return row && row.slug !== oldSlug ? row.slug : null
}

/**
 * Toate adresele vechi care duc la produse vizibile (câteva zeci), ca site-ul să le țină într-o singură
 * intrare de cache, nu câte una pentru fiecare adresă greșită încercată de roboți.
 */
export const listProductRedirects = async (db: DbOrTx): Promise<{ oldSlug: string; slug: string }[]> => {
  const rows = await db
    .select({ oldSlug: productSlugRedirects.oldSlug, slug: products.slug })
    .from(productSlugRedirects)
    .innerJoin(products, eq(products.id, productSlugRedirects.productId))
    .where(visibleProduct())
    .orderBy(asc(productSlugRedirects.oldSlug))
  return rows.filter((row) => row.oldSlug !== row.slug)
}

/** Categoriile, în ordinea din admin (părinții și copiii amestecați; site-ul îi desparte după `parentId`). */
export const listSiteCategories = async (db: DbOrTx): Promise<SiteCategory[]> => {
  const rows = await db
    .select({
      id: categories.id,
      title: categories.title,
      slug: categories.slug,
      parentId: categories.parentId,
      sortOrder: categories.sortOrder,
      description: categories.description,
      metaTitle: categories.metaTitle,
      metaDescription: categories.metaDescription,
      updatedAt: categories.updatedAt,
      imageId: files.id,
      imageAlt: files.alt,
      imageWidth: files.width,
      imageHeight: files.height,
    })
    .from(categories)
    .leftJoin(files, and(eq(files.id, categories.imageId), eq(files.visibility, 'public')))
    .orderBy(asc(categories.sortOrder), asc(categories.title), asc(categories.id))
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    slug: row.slug,
    parentId: row.parentId,
    sortOrder: row.sortOrder,
    description: blank(row.description),
    metaTitle: blank(row.metaTitle),
    metaDescription: blank(row.metaDescription),
    image:
      row.imageId !== null
        ? toImage({ id: row.imageId, alt: row.imageAlt, width: row.imageWidth, height: row.imageHeight })
        : null,
    updatedAt: row.updatedAt.toISOString(),
  }))
}

/** Mărcile de pe prima pagină („Furnizori și branduri”), în ordinea din admin. */
export const listHomeBrands = async (db: DbOrTx): Promise<SiteBrand[]> => {
  const rows = await db
    .select({
      id: brands.id,
      name: brands.name,
      slug: brands.slug,
      logoId: files.id,
      logoAlt: files.alt,
      logoWidth: files.width,
      logoHeight: files.height,
    })
    .from(brands)
    .leftJoin(files, and(eq(files.id, brands.logoId), eq(files.visibility, 'public')))
    .where(eq(brands.showOnHome, true))
    .orderBy(asc(brands.sortOrder), asc(brands.name), asc(brands.id))
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    slug: row.slug,
    logo:
      row.logoId !== null ? toImage({ id: row.logoId, alt: row.logoAlt, width: row.logoWidth, height: row.logoHeight }) : null,
  }))
}
