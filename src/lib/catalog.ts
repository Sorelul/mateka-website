import 'server-only'

import { cache } from 'react'

import type { Category, Media, Product } from '@/payload-types'

import { getPayloadClient } from './payload'

const asCategory = (value: number | Category | null | undefined): Category | null =>
  value && typeof value === 'object' ? value : null

export const asMedia = (value: number | Media | null | undefined): Media | null =>
  value && typeof value === 'object' ? value : null

/** URL-urile de categorie păstrează forma de pe site-ul vechi: /catalog/părinte/copil. */
export const categoryPath = (category: Category): string => {
  const parent = asCategory(category.parent)
  return parent ? `/catalog/${parent.slug}/${category.slug}` : `/catalog/${category.slug}`
}

export const productPath = (product: Pick<Product, 'slug'>): string => `/produs/${product.slug}`

export const firstImage = (product: Pick<Product, 'images'>): Media | null => asMedia(product.images?.[0])

export const getAllCategories = cache(async (): Promise<Category[]> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({ collection: 'categories', depth: 1, limit: 500, pagination: false, sort: 'order' })
  return docs
})

export const getCategoryBySlug = cache(async (slug: string) => {
  const categories = await getAllCategories()
  const category = categories.find((item) => item.slug === slug)
  if (!category) return null
  const children = categories.filter((item) => asCategory(item.parent)?.id === category.id)
  return { category, parent: asCategory(category.parent), children }
})

export const getProductsInCategories = cache(async (categoryIds: number[]): Promise<Product[]> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: { category: { in: categoryIds } },
    sort: 'title',
    depth: 1,
    limit: 500,
    pagination: false,
    overrideAccess: false,
  })
  return docs
})

export const getProductBySlug = cache(async (slug: string): Promise<Product | null> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: { slug: { equals: slug } },
    depth: 2,
    limit: 1,
    overrideAccess: false,
  })
  return docs[0] ?? null
})

/** Produsul nou care preia o adresă de pe site-ul vechi (ex.: cheresteaua grupată pe secțiuni). */
export const getProductByLegacySlug = cache(async (slug: string): Promise<Pick<Product, 'slug'> | null> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: { legacySlugs: { equals: slug } },
    depth: 0,
    limit: 1,
    overrideAccess: false,
    select: { slug: true },
  })
  return docs[0] ?? null
})
