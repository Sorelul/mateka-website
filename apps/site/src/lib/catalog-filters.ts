/**
 * Filtrele din listări se construiesc din date: un filtru apare doar dacă desparte produsele
 * paginii (măcar două valori). Azi asta înseamnă mai ales căutarea și subcategoriile; marca,
 * disponibilitatea, prețul afișat și caracteristicile (din câmpul „Caracteristici” al produsului)
 * apar singure pe măsură ce se completează în admin sau prin importuri.
 */
import type { CatalogItem } from './catalog-mapping'
import { AVAILABILITY_LABEL } from './product-display'
import { normalizeSearch } from './search'

export type FacetOption = { value: string; label: string }

export type Facet = {
  id: string
  /** Numele parametrului din adresă: ?marca=bostik */
  param: string
  label: string
  options: FacetOption[]
  valuesOf: (item: CatalogItem) => string[]
}

/** Valorile bifate, pe filtru. */
export type Selection = Record<string, string[]>

const toSlug = (value: string): string => normalizeSearch(value).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const byLabel = (a: FacetOption, b: FacetOption) => a.label.localeCompare(b.label, 'ro', { numeric: true })

/** Câte caracteristici devin filtre, cel mult; cele prezente la cele mai multe produse câștigă. */
const MAX_SPEC_FACETS = 3
const SPEC_MIN_ITEMS = 3
const SPEC_MAX_VALUES = 12

export const buildFacets = (items: CatalogItem[]): Facet[] => {
  const facets: Facet[] = []

  const brands = new Map<string, string>()
  for (const item of items) if (item.brand) brands.set(toSlug(item.brand), item.brand)
  if (brands.size >= 2) {
    facets.push({
      id: 'brand',
      param: 'marca',
      label: 'Marcă',
      options: [...brands].map(([value, label]) => ({ value, label })).sort(byLabel),
      valuesOf: (item) => (item.brand ? [toSlug(item.brand)] : []),
    })
  }

  const availabilities = new Set(items.map((item) => item.availability))
  if (availabilities.size >= 2) {
    facets.push({
      id: 'availability',
      param: 'disponibil',
      label: 'Disponibilitate',
      options: (['in_stock', 'on_order', 'on_request'] as const)
        .filter((value) => availabilities.has(value))
        .map((value) => ({ value: toSlug(value), label: AVAILABILITY_LABEL[value] })),
      valuesOf: (item) => [toSlug(item.availability)],
    })
  }

  // Un filtru „Cu preț afișat” cu un singur produs ar fi mai mult zgomot decât ajutor.
  const pricedCount = items.filter((item) => item.priceText).length
  if (pricedCount >= 3 && pricedCount < items.length) {
    facets.push({
      id: 'price',
      param: 'pret',
      label: 'Preț',
      options: [{ value: 'afisat', label: 'Cu preț afișat' }],
      valuesOf: (item) => (item.priceText ? ['afisat'] : []),
    })
  }

  const specs = new Map<string, { label: string; values: Map<string, string>; itemCount: number }>()
  for (const item of items) {
    for (const spec of item.specs) {
      const key = toSlug(spec.label)
      if (!key) continue
      const entry = specs.get(key) ?? { label: spec.label, values: new Map<string, string>(), itemCount: 0 }
      entry.values.set(toSlug(spec.value), spec.value)
      entry.itemCount += 1
      specs.set(key, entry)
    }
  }
  const specFacets = [...specs]
    .filter(([, spec]) => spec.itemCount >= SPEC_MIN_ITEMS && spec.values.size >= 2 && spec.values.size <= SPEC_MAX_VALUES)
    .sort(([, a], [, b]) => b.itemCount - a.itemCount)
    .slice(0, MAX_SPEC_FACETS)
  for (const [key, spec] of specFacets) {
    facets.push({
      id: `spec:${key}`,
      param: key,
      label: spec.label,
      options: [...spec.values].map(([value, label]) => ({ value, label })).sort(byLabel),
      valuesOf: (item) => item.specs.filter((entry) => toSlug(entry.label) === key).map((entry) => toSlug(entry.value)),
    })
  }

  return facets
}

/** Produsul trece de filtrele bifate: „și” între filtre, „sau” între valorile aceluiași filtru. */
export const matchesSelection = (
  item: CatalogItem,
  facets: Facet[],
  selection: Selection,
  ignoreFacetId?: string,
): boolean =>
  facets.every((facet) => {
    const chosen = selection[facet.id]
    if (facet.id === ignoreFacetId || !chosen?.length) return true
    return facet.valuesOf(item).some((value) => chosen.includes(value))
  })

export const selectionFromParams = (facets: Facet[], params: URLSearchParams | null): Selection => {
  const selection: Selection = {}
  for (const facet of facets) {
    const known = new Set(facet.options.map((option) => option.value))
    const values = (params?.get(facet.param) ?? '').split(',').filter((value) => known.has(value))
    if (values.length) selection[facet.id] = values
  }
  return selection
}
