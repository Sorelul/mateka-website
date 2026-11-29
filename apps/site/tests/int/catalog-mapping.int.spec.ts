/**
 * Din ce citește site-ul din baza nouă în ce primește browserul: prețul doar la „Preț afișat”,
 * „La comandă” fără zile, `alt || titlu`, textul de căutare (aceleași potriviri ca înainte),
 * adresele categoriilor și cheresteaua pe tipuri. Fără bază de date și fără Payload.
 */
import type { SiteCategory, SiteProductSummary } from '@mateka/core/site/catalog'
import { describe, expect, it } from 'vitest'

import { countByCategory, groupLumber, toCatalogItem, withPaths } from '@/lib/catalog-mapping'
import { availabilityText, formatPriceBani, priceText } from '@/lib/product-display'
import { searchScore } from '@/lib/search'

const category = (overrides: Partial<SiteCategory>): SiteCategory => ({
  id: 1,
  title: 'Materiale de construcții',
  slug: 'materiale-de-constructii',
  parentId: null,
  sortOrder: 0,
  description: null,
  metaTitle: null,
  metaDescription: null,
  image: null,
  updatedAt: '2026-11-29T10:00:00.000Z',
  ...overrides,
})

const product = (overrides: Partial<SiteProductSummary>): SiteProductSummary => ({
  id: 10,
  slug: 'pavele-unipaver',
  title: 'Pavele Unipaver',
  kind: 'product',
  categoryId: 2,
  brandName: 'Elpreco',
  shortDescription: null,
  specs: [],
  availability: 'in_stock',
  leadTimeDays: null,
  price: null,
  unit: 'm2',
  lumber: null,
  image: null,
  updatedAt: '2026-11-29T10:00:00.000Z',
  ...overrides,
})

const categories = withPaths([
  category({ id: 1 }),
  category({ id: 2, title: 'Sisteme de pavaj și borduri', slug: 'sisteme-de-pavaj-si-borduri', parentId: 1 }),
  category({ id: 3, title: 'Cherestea', slug: 'cherestea' }),
])
const byId = new Map(categories.map((item) => [item.id, item]))

describe('prețul pe site', () => {
  it('„Cere ofertă” (fără preț în date): „Preț la cerere”, fără text de preț', () => {
    const item = toCatalogItem(product({ price: null }), byId)
    expect(item.priceText).toBeNull()
    // Unitatea de vânzare rămâne, pentru cantitate.
    expect(item.unitLabel).toBe('m²')
  })

  it('„Preț afișat”: nota, prețul și unitatea, ca înainte', () => {
    const item = toCatalogItem(product({ price: { bani: 70_000, unit: 'palet', note: 'de la' } }), byId)
    expect(item.priceText).toBe(`de la ${formatPriceBani(70_000)} / palet`)
    expect(formatPriceBani(70_000)).toMatch(/^700,00 lei$/)
  })

  it('cheresteaua cu „Preț afișat” își arată prețul (regula veche „cherestea = fără preț” nu mai e)', () => {
    const item = toCatalogItem(
      product({
        kind: 'lumber',
        categoryId: 3,
        price: { bani: 145_000, unit: 'm3', note: null },
        lumber: { type: 'scandura', thicknessCm: 2.5, widthCm: 15, lengthsM: [3, 4] },
      }),
      byId,
    )
    expect(item.priceText).toBe(`${formatPriceBani(145_000)} / m³`)
  })

  it('priceText(null) e null', () => {
    expect(priceText(null)).toBeNull()
  })
})

describe('disponibilitatea', () => {
  it('„La comandă” fără zile și cu zile', () => {
    expect(availabilityText({ availability: 'on_order', leadTimeDays: null })).toBe('La comandă')
    expect(availabilityText({ availability: 'on_order', leadTimeDays: 5 })).toBe('La comandă · 5 zile')
    expect(availabilityText({ availability: 'in_stock', leadTimeDays: null })).toBe('În stoc')
    expect(availabilityText({ availability: 'on_request', leadTimeDays: null })).toBe('La cerere')
  })
})

describe('pozele', () => {
  it('adresa după id; `alt` gol = titlul', () => {
    const withoutAlt = toCatalogItem(product({ image: { id: 7, alt: null, width: 800, height: 600 } }), byId)
    expect(withoutAlt.image).toEqual({ url: '/poze/7', alt: 'Pavele Unipaver' })
    const withAlt = toCatalogItem(product({ image: { id: 8, alt: 'Pavaj gri', width: null, height: null } }), byId)
    expect(withAlt.image).toEqual({ url: '/poze/8', alt: 'Pavaj gri' })
  })
})

describe('căutarea', () => {
  it('„pavele” găsește după rădăcină și după categorie, „scandura 2,5x15” după secțiune', () => {
    const pavaj = toCatalogItem(product({ title: 'Pavaj Holland' }), byId)
    expect(searchScore(pavaj.search, 'pavele')).toBeGreaterThan(0)
    // Categoria părinte intră și ea în textul de căutare.
    expect(pavaj.search.rest).toContain('materiale de constructii')

    const board = toCatalogItem(
      product({
        id: 11,
        title: 'Scândură 2,5 × 15 cm',
        kind: 'lumber',
        categoryId: 3,
        lumber: { type: 'scandura', thicknessCm: 2.5, widthCm: 15, lengthsM: [4, 3] },
      }),
      byId,
    )
    expect(searchScore(board.search, 'scandura 2,5x15')).toBeGreaterThan(0)
    expect(searchScore(board.search, 'cherestea')).toBeGreaterThan(0)
    expect(board.lengthsText).toBe('4 m, 3 m')
  })
})

describe('categorii și cherestea', () => {
  it('adresele păstrează forma veche /catalog/părinte/copil', () => {
    expect(byId.get(2)!.path).toBe('/catalog/materiale-de-constructii/sisteme-de-pavaj-si-borduri')
    expect(byId.get(3)!.path).toBe('/catalog/cherestea')
  })

  it('părintele numără și produsele subcategoriilor', () => {
    const items = [toCatalogItem(product({ id: 1 }), byId), toCatalogItem(product({ id: 2 }), byId)]
    const counts = countByCategory(items, categories)
    expect(counts.get(2)).toBe(2)
    expect(counts.get(1)).toBe(2)
  })

  it('cheresteaua pe tipuri, secțiuni crescător, lungimi crescător; fără lungimi nu apare', () => {
    const lumber = (id: number, type: 'scandura' | 'rigla', thicknessCm: number, widthCm: number, lengthsM: number[]) =>
      product({ id, slug: `c-${id}`, kind: 'lumber', categoryId: 3, lumber: { type, thicknessCm, widthCm, lengthsM } })
    const groups = groupLumber([
      lumber(1, 'scandura', 2.5, 20, [6, 4]),
      lumber(2, 'scandura', 2.5, 15, [4]),
      lumber(3, 'rigla', 5, 5, [3]),
      lumber(4, 'rigla', 10, 10, []),
      product({ id: 5 }),
    ])
    expect(groups.map((group) => group.type)).toEqual(['scandura', 'rigla'])
    expect(groups[0]!.sections.map((section) => section.productId)).toEqual([2, 1])
    expect(groups[0]!.sections[1]!.lengthsM).toEqual([4, 6])
    expect(groups[1]!.sections.map((section) => section.productId)).toEqual([3])
  })
})
