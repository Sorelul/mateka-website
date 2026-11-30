import type { MetadataRoute } from 'next'

import { getAllCategories, getCatalogProducts, productPath } from '@/lib/catalog'

import { PRIVACY_PATH, TERMS_PATH } from './(frontend)/_legal/legal'

// Plasa de siguranță: cel mult 5 minute vechi, chiar dacă anunțul adminului a ajuns la alt proces (CACHE_SECONDS).
export const revalidate = 300

const SITE = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Doar produsele care se văd pe site (publicate, nescoase din vânzare). Momentele vin ca text ISO.
  const [categories, products] = await Promise.all([getAllCategories(), getCatalogProducts()])

  return [
    { url: `${SITE}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/oferta`, changeFrequency: 'monthly', priority: 0.9 },
    { url: `${SITE}/catalog`, changeFrequency: 'weekly', priority: 0.8 },
    { url: `${SITE}/contact`, changeFrequency: 'yearly', priority: 0.6 },
    { url: `${SITE}${TERMS_PATH}`, changeFrequency: 'yearly', priority: 0.3 },
    { url: `${SITE}${PRIVACY_PATH}`, changeFrequency: 'yearly', priority: 0.3 },
    ...categories.map((category) => ({
      url: `${SITE}${category.path}`,
      lastModified: category.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
    ...products.map((product) => ({
      url: `${SITE}${productPath(product)}`,
      lastModified: product.updatedAt,
      changeFrequency: 'monthly' as const,
      priority: 0.6,
    })),
  ]
}
