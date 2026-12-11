/**
 * Din ce citește site-ul din baza nouă (@mateka/core/site/catalog) în ce primesc paginile și browserul:
 * produsele pentru listări și căutare (`CatalogItem`), adresele categoriilor, cheresteaua pe tipuri.
 * Funcții pure, fără server-only și fără cache: le folosesc paginile (prin lib/catalog.ts) și testele.
 */
import type { SiteCategory, SiteProductSummary } from '@mateka/core/site/catalog'
import type { ProductKind } from '@mateka/db/values'

import { formatDecimal, formatSection, LUMBER_TYPES, lumberTypeLabel, type LumberType } from './lumber'
import { availabilityText, imageSrc, PRICE_UNIT_LABEL, priceText } from './product-display'
import { normalizeSearch, type SearchableText } from './search'

/** O categorie cu adresa ei de pe site. */
export type CategoryView = SiteCategory & { path: string }

/**
 * Ce primește browserul despre fiecare produs din listări: doar câmpurile afișate, filtrate sau
 * căutate. Prețul e deja text și există doar la „Preț afișat”.
 */
export type CatalogItem = {
  id: number
  slug: string
  title: string
  kind: ProductKind
  description: string | null
  image: { url: string; alt: string } | null
  /** Categoria produsului (de obicei subcategoria): „Sisteme de pavaj și borduri”. */
  categoryId: number | null
  categoryTitle: string | null
  brand: string | null
  availability: SiteProductSummary['availability']
  availabilityText: string
  /** „700,00 lei / palet”; null = preț la cerere. */
  priceText: string | null
  unitLabel: string | null
  /** La cherestea: lungimile disponibile, „3 m, 4 m”. */
  lengthsText: string | null
  specs: { label: string; value: string }[]
  search: SearchableText
}

export type LumberSection = {
  productId: number
  slug: string
  label: string
  thicknessCm: number
  widthCm: number
  lengthsM: number[]
  /** Doar la „Preț afișat” („2.400,00 lei / m³”); la „Cere ofertă” prețul nici nu e citit din bază. */
  priceText: string | null
}

export type LumberCatalogType = {
  type: LumberType
  label: string
  sections: LumberSection[]
}

/** URL-urile de categorie păstrează forma de pe site-ul vechi: /catalog/părinte/copil. */
export const withPaths = (categories: SiteCategory[]): CategoryView[] => {
  const byId = new Map(categories.map((category) => [category.id, category]))
  return categories.map((category) => {
    const parent = category.parentId !== null ? byId.get(category.parentId) : undefined
    return { ...category, path: parent ? `/catalog/${parent.slug}/${category.slug}` : `/catalog/${category.slug}` }
  })
}

export const productPath = (product: { slug: string }): string => `/produs/${product.slug}`

/** Unele descrieri vin de pe site-ul vechi scrise doar cu majuscule („ELEGANȚĂ NATURALĂ”): le aducem la normal. */
const calmCaps = (text: string): string => {
  const letters = text.replace(/[^\p{L}]/gu, '')
  if (letters.length <= 3 || letters !== letters.toLocaleUpperCase('ro')) return text
  const lower = text.toLocaleLowerCase('ro')
  return lower.charAt(0).toLocaleUpperCase('ro') + lower.slice(1)
}

export const toCatalogItem = (product: SiteProductSummary, categoriesById: Map<number, SiteCategory>): CatalogItem => {
  const category = categoriesById.get(product.categoryId) ?? null
  const parent = category?.parentId != null ? (categoriesById.get(category.parentId) ?? null) : null
  const specs = product.specs.map((spec) => ({ label: spec.label, value: spec.value }))
  const lumber = product.lumber
  const lengths = lumber?.lengthsM ?? []

  // Același text de căutare ca înainte: numele (cu tipul și secțiunea la cherestea) și restul.
  const titleWords = [product.title]
  const restWords = [
    category?.title,
    parent?.title,
    product.brandName,
    product.shortDescription,
    ...specs.map((spec) => `${spec.label} ${spec.value}`),
  ]
  if (lumber?.thicknessCm && lumber.widthCm) {
    titleWords.push(lumberTypeLabel(lumber.type), formatSection(lumber.thicknessCm, lumber.widthCm))
    restWords.push('cherestea lemn', ...lengths.map((length) => `${formatDecimal(length)} m`))
  }

  return {
    id: product.id,
    slug: product.slug,
    title: product.title,
    kind: product.kind,
    description: product.shortDescription?.trim() ? calmCaps(product.shortDescription.trim()) : null,
    image: product.image ? { url: imageSrc(product.image.id), alt: product.image.alt || product.title } : null,
    categoryId: category?.id ?? null,
    categoryTitle: category?.title ?? null,
    brand: product.brandName,
    availability: product.availability,
    availabilityText: availabilityText(product),
    priceText: priceText(product.price),
    unitLabel: product.unit ? PRICE_UNIT_LABEL[product.unit] : null,
    lengthsText: lengths.length ? lengths.map((length) => `${formatDecimal(length)} m`).join(', ') : null,
    specs,
    search: {
      title: normalizeSearch(titleWords.filter(Boolean).join(' ')),
      rest: normalizeSearch(restWords.filter(Boolean).join(' ')),
    },
  }
}

/** Câte produse are fiecare categorie, inclusiv cele din subcategorii (pentru părinți). */
export const countByCategory = (items: CatalogItem[], categories: SiteCategory[]): Map<number, number> => {
  const counts = new Map<number, number>()
  for (const item of items) {
    if (item.categoryId === null) continue
    counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1)
  }
  for (const category of categories) {
    if (category.parentId !== null) {
      counts.set(category.parentId, (counts.get(category.parentId) ?? 0) + (counts.get(category.id) ?? 0))
    }
  }
  return counts
}

/** Cheresteaua, grupată pe tip → secțiuni → lungimi. Doar combinațiile care există. */
export const groupLumber = (products: SiteProductSummary[]): LumberCatalogType[] => {
  const byType = new Map<LumberType, LumberSection[]>()
  for (const product of products) {
    const lumber = product.lumber
    const type = lumber?.type
    if (product.kind !== 'lumber' || !type || !lumber.thicknessCm || !lumber.widthCm || lumber.lengthsM.length === 0) {
      continue
    }
    const sections = byType.get(type) ?? []
    sections.push({
      productId: product.id,
      slug: product.slug,
      label: formatSection(lumber.thicknessCm, lumber.widthCm),
      thicknessCm: lumber.thicknessCm,
      widthCm: lumber.widthCm,
      lengthsM: [...lumber.lengthsM].sort((a, b) => a - b),
      priceText: priceText(product.price),
    })
    byType.set(type, sections)
  }

  return LUMBER_TYPES.filter(({ value }) => byType.has(value)).map(({ value, label }) => ({
    type: value,
    label,
    sections: (byType.get(value) ?? []).sort((a, b) => a.thicknessCm - b.thicknessCm || a.widthCm - b.widthCm),
  }))
}
