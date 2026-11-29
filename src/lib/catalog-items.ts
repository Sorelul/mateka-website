/**
 * Ce primește browserul despre fiecare produs din listări: doar câmpurile afișate, filtrate sau
 * căutate, nu tot documentul Payload. Se construiește pe server, din produsele publicate.
 * Componentele din browser importă de aici doar tipul `CatalogItem`.
 */
import 'server-only'

import { cache } from 'react'

import type { Category, Product } from '@/payload-types'

import { asMedia, getAllCategories } from './catalog'
import { getPayloadClient } from './payload'
import { formatDecimal, formatSection, lumberTypeLabel } from './lumber'
import { availabilityText, formatPrice, PRICE_UNIT_LABEL, visiblePrice } from './product-labels'
import { normalizeSearch, type SearchableText } from './search'

export type CatalogItem = {
  id: number
  slug: string
  title: string
  kind: Product['kind']
  description: string | null
  image: { url: string; alt: string } | null
  /** Categoria produsului (de obicei subcategoria): „Sisteme de pavaj și borduri”. */
  categoryId: number | null
  categoryTitle: string | null
  brand: string | null
  availability: Product['availability']
  availabilityText: string
  /** „700,00 lei / palet”; null = preț la cerere. */
  priceText: string | null
  unitLabel: string | null
  /** La cherestea: lungimile disponibile, „3 m, 4 m”. */
  lengthsText: string | null
  specs: { label: string; value: string }[]
  search: SearchableText
}

/** O relație spre categorie, fie deja încărcată, fie doar id-ul ei. */
const resolveCategory = (
  value: number | Category | null | undefined,
  categoriesById: Map<number, Category>,
): Category | null => {
  if (value && typeof value === 'object') return value
  return typeof value === 'number' ? (categoriesById.get(value) ?? null) : null
}

/** Unele descrieri vin de pe site-ul vechi scrise doar cu majuscule („ELEGANȚĂ NATURALĂ”): le aducem la normal. */
const calmCaps = (text: string): string => {
  const letters = text.replace(/[^\p{L}]/gu, '')
  if (letters.length <= 3 || letters !== letters.toLocaleUpperCase('ro')) return text
  const lower = text.toLocaleLowerCase('ro')
  return lower.charAt(0).toLocaleUpperCase('ro') + lower.slice(1)
}

const brandTitle = (product: Product): string | null =>
  product.brand && typeof product.brand === 'object' ? product.brand.name || null : null

export const toCatalogItem = (product: Product, categoriesById: Map<number, Category>): CatalogItem => {
  const category = resolveCategory(product.category, categoriesById)
  const parent = resolveCategory(category?.parent, categoriesById)
  const image = asMedia(product.images?.[0])
  const price = visiblePrice(product)
  const brand = brandTitle(product)
  const specs = (product.specs ?? []).map((spec) => ({ label: spec.label, value: spec.value }))
  const lumber = product.kind === 'lumber' ? product.lumber : null
  const lengths = (lumber?.lengthsM ?? []).filter((length): length is number => typeof length === 'number')

  const titleWords = [product.title]
  const restWords = [
    category?.title,
    parent?.title,
    brand,
    product.shortDescription,
    ...specs.map((spec) => `${spec.label} ${spec.value}`),
  ]
  if (lumber?.thicknessCm && lumber.widthCm) {
    titleWords.push(lumberTypeLabel(lumber.lumberType), formatSection(lumber.thicknessCm, lumber.widthCm))
    restWords.push('cherestea lemn', ...lengths.map((length) => `${formatDecimal(length)} m`))
  }

  return {
    id: product.id,
    slug: product.slug ?? '',
    title: product.title,
    kind: product.kind,
    description: product.shortDescription?.trim() ? calmCaps(product.shortDescription.trim()) : null,
    image: image?.url ? { url: image.url, alt: image.alt || product.title } : null,
    categoryId: category?.id ?? null,
    categoryTitle: category?.title ?? null,
    brand,
    availability: product.availability,
    availabilityText: availabilityText(product),
    priceText:
      price !== null
        ? `${product.priceNote ? `${product.priceNote} ` : ''}${formatPrice(price)}${product.priceUnit ? ` / ${PRICE_UNIT_LABEL[product.priceUnit]}` : ''}`
        : null,
    unitLabel: product.priceUnit ? PRICE_UNIT_LABEL[product.priceUnit] : null,
    lengthsText: lengths.length ? lengths.map((length) => `${formatDecimal(length)} m`).join(', ') : null,
    specs,
    search: {
      title: normalizeSearch(titleWords.filter(Boolean).join(' ')),
      rest: normalizeSearch(restWords.filter(Boolean).join(' ')),
    },
  }
}

/** Toate produsele publicate, gata pentru listări și căutare (o singură interogare pe randare). */
export const getCatalogItems = cache(async (): Promise<CatalogItem[]> => {
  const [payload, categories] = await Promise.all([getPayloadClient(), getAllCategories()])
  const { docs } = await payload.find({
    collection: 'products',
    sort: 'title',
    depth: 1,
    limit: 1000,
    pagination: false,
    overrideAccess: false,
  })
  const categoriesById = new Map(categories.map((category) => [category.id, category]))
  return docs.map((product) => toCatalogItem(product, categoriesById))
})

/** Câte produse are fiecare categorie, inclusiv cele din subcategorii (pentru părinți). */
export const countByCategory = (items: CatalogItem[], categories: Category[]): Map<number, number> => {
  const counts = new Map<number, number>()
  for (const item of items) {
    if (item.categoryId === null) continue
    counts.set(item.categoryId, (counts.get(item.categoryId) ?? 0) + 1)
  }
  for (const category of categories) {
    const parent = category.parent
    const parentId = parent && typeof parent === 'object' ? parent.id : parent
    if (typeof parentId === 'number') counts.set(parentId, (counts.get(parentId) ?? 0) + (counts.get(category.id) ?? 0))
  }
  return counts
}
