/**
 * Produsele din listări și căutare, gata pentru browser (doar câmpurile afișate, filtrate sau căutate).
 * Se construiesc pe server, din produsele care se văd pe site; transformarea e în catalog-mapping.ts.
 * Componentele din browser importă de aici doar tipul `CatalogItem`.
 */
import 'server-only'

import { cache } from 'react'

import { getAllCategories, getCatalogProducts } from './catalog'
import { toCatalogItem } from './catalog-mapping'

export { countByCategory, type CatalogItem } from './catalog-mapping'

/** Toate produsele care se văd pe site, gata pentru listări și căutare. */
export const getCatalogItems = cache(async () => {
  const [products, categories] = await Promise.all([getCatalogProducts(), getAllCategories()])
  const categoriesById = new Map(categories.map((category) => [category.id, category]))
  return products.map((product) => toCatalogItem(product, categoriesById))
})
