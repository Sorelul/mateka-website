import 'server-only'

import {
  getSiteProduct,
  listHomeBrands,
  listProductRedirects,
  listSiteCategories,
  listSiteProducts,
} from '@mateka/core/site/catalog'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

import { withPaths, type CategoryView } from './catalog-mapping'
import { CACHE_SECONDS, CACHE_TAGS, siteDb } from './new-db'

export { productPath, type CategoryView } from './catalog-mapping'

/**
 * Citirile catalogului din baza nouă, ținute în cache-ul Next sub eticheta `catalog`: adminul o trimite
 * la `/api/revalidate` după orice schimbare de produs, categorie, marcă sau poză. `cache` din React
 * le citește o singură dată pe randare. Rezultatele sunt JSON (momentele ca text ISO).
 * Prețul intern de la „Cere ofertă” nu e în ele: nu se citește deloc din bază (@mateka/core/site/catalog).
 */
const catalogCache = { tags: [CACHE_TAGS.catalog], revalidate: CACHE_SECONDS }

const cachedCategories = unstable_cache(() => listSiteCategories(siteDb()), ['site-categories-v1'], catalogCache)
const cachedProducts = unstable_cache(() => listSiteProducts(siteDb()), ['site-products-v1'], catalogCache)
const cachedProduct = unstable_cache((slug: string) => getSiteProduct(siteDb(), slug), ['site-product-v1'], catalogCache)
const cachedRedirects = unstable_cache(() => listProductRedirects(siteDb()), ['site-product-redirects-v1'], catalogCache)
const cachedHomeBrands = unstable_cache(() => listHomeBrands(siteDb()), ['site-home-brands-v1'], catalogCache)

/** Toate categoriile, cu adresa fiecăreia. */
export const getAllCategories = cache(async (): Promise<CategoryView[]> => withPaths(await cachedCategories()))

export const getTopCategories = cache(async (): Promise<CategoryView[]> =>
  (await getAllCategories()).filter((category) => category.parentId === null),
)

export const getCategoryBySlug = cache(async (slug: string) => {
  const categories = await getAllCategories()
  const category = categories.find((item) => item.slug === slug)
  if (!category) return null
  const parent = category.parentId !== null ? (categories.find((item) => item.id === category.parentId) ?? null) : null
  const children = categories.filter((item) => item.parentId === category.id)
  return { category, parent, children }
})

/** Produsele care se văd pe site, după nume. */
export const getCatalogProducts = cache(() => cachedProducts())

/**
 * Pagina produsului. Se caută întâi în lista produselor vizibile (deja în cache), ca o adresă greșită
 * (roboți, linkuri stricate) să nu lase câte o intrare nouă în cache.
 */
export const getProductBySlug = cache(async (slug: string) => {
  const exists = (await getCatalogProducts()).some((product) => product.slug === slug)
  return exists ? cachedProduct(slug) : null
})

/** Slug-ul de acum al produsului care preia o adresă veche (/produs/<slug-vechi>); null dacă nu e. */
export const getProductRedirect = cache(
  async (oldSlug: string): Promise<string | null> =>
    (await cachedRedirects()).find((redirect) => redirect.oldSlug === oldSlug)?.slug ?? null,
)

export const getHomeBrands = cache(() => cachedHomeBrands())
