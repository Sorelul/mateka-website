/**
 * Datele structurate (schema.org, JSON-LD) din care Google înțelege ce e pe pagină: firma (adresă,
 * telefoane), drumul până la pagină (breadcrumbs) și produsele cu preț afișat.
 */
import type { Product, SiteSetting } from '@/payload-types'

import { toE164 } from './contact'

export const SITE_URL = (process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/$/, '')

export const absoluteUrl = (path: string): string => (path.startsWith('http') ? path : `${SITE_URL}${path}`)

/**
 * Partea comună din previzualizarea linkurilor (WhatsApp, Facebook). Next înlocuiește tot blocul
 * `openGraph` când o pagină îl definește, deci paginile cu imagine proprie pornesc de aici.
 */
export const baseOpenGraph = {
  locale: 'ro_RO',
  siteName: 'Mateka Pro Distribution',
  type: 'website' as const,
}

export const DEFAULT_SHARE_IMAGE = { url: '/images/depozit-curte.jpg', alt: 'Depozitul Mateka Pro Distribution din Tulcea' }

/** Același @id leagă firma de oriunde apare (prima pagină, contact, ofertele produselor). */
export const BUSINESS_ID = `${SITE_URL}/#firma`

export const businessJsonLd = (settings: SiteSetting, phones: string[]) => ({
  '@context': 'https://schema.org',
  '@type': 'HardwareStore',
  '@id': BUSINESS_ID,
  name: 'Mateka Pro Distribution',
  url: `${SITE_URL}/`,
  logo: absoluteUrl('/images/logo-mateka.png'),
  image: absoluteUrl('/images/depozit-curte.jpg'),
  telephone: phones.map(toE164),
  email: settings.email || undefined,
  foundingDate: '2014',
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'Str. Taberei 47',
    addressLocality: 'Tulcea',
    addressRegion: 'Tulcea',
    postalCode: '820237',
    addressCountry: 'RO',
  },
  areaServed: { '@type': 'AdministrativeArea', name: 'Județul Tulcea' },
  sameAs: [settings.facebookUrl, settings.instagramUrl].filter(Boolean),
})

export const breadcrumbJsonLd = (items: { name: string; path: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    name: item.name,
    item: absoluteUrl(item.path),
  })),
})

const AVAILABILITY_SCHEMA: Record<Product['availability'], string> = {
  in_stock: 'https://schema.org/InStock',
  on_order: 'https://schema.org/BackOrder',
  on_request: 'https://schema.org/InStoreOnly',
}

/**
 * Produsul, doar când are preț afișat: Google cere un preț (sau recenzii) pentru fișele de produs,
 * iar la produsele „la cerere” ar raporta erori în Search Console.
 */
export const productJsonLd = ({
  product,
  path,
  price,
  imageUrls,
  categoryTitle,
  brandName,
  description,
}: {
  product: Product
  path: string
  price: number | null
  imageUrls: string[]
  categoryTitle?: string | null
  brandName?: string | null
  description?: string
}) => {
  if (price === null) return null
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    url: absoluteUrl(path),
    image: imageUrls.map(absoluteUrl),
    description,
    sku: product.sku || undefined,
    category: categoryTitle || undefined,
    brand: brandName ? { '@type': 'Brand', name: brandName } : undefined,
    offers: {
      '@type': 'Offer',
      url: absoluteUrl(path),
      price: price.toFixed(2),
      priceCurrency: 'RON',
      availability: AVAILABILITY_SCHEMA[product.availability],
      seller: { '@id': BUSINESS_ID },
    },
  }
}
