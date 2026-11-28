import type { MetadataRoute } from 'next'

import { categoryPath, getAllCategories } from '@/lib/catalog'
import { getPayloadClient } from '@/lib/payload'

export const revalidate = 3600

const SITE = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const payload = await getPayloadClient()
  const [categories, { docs: products }] = await Promise.all([
    getAllCategories(),
    payload.find({
      collection: 'products',
      depth: 0,
      limit: 2000,
      pagination: false,
      overrideAccess: false,
      select: { slug: true, updatedAt: true },
    }),
  ])

  return [
    { url: `${SITE}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/oferta`, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${SITE}/catalog`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE}/contact`, changeFrequency: 'yearly', priority: 0.6 },
    ...categories.map((category) => ({
      url: `${SITE}${categoryPath(category)}`,
      lastModified: category.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    ...products.map((product) => ({
      url: `${SITE}/produs/${product.slug}`,
      lastModified: product.updatedAt,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
  ]
}
