import type { Product } from '@/payload-types'

export const AVAILABILITY_LABEL: Record<Product['availability'], string> = {
  in_stock: 'În stoc',
  on_order: 'La comandă',
  on_request: 'La cerere',
}

export const PRICE_UNIT_LABEL: Record<NonNullable<Product['priceUnit']>, string> = {
  buc: 'bucată',
  sac: 'sac',
  m: 'metru',
  m2: 'm²',
  m3: 'm³',
  kg: 'kg',
  l: 'litru',
  set: 'set',
  palet: 'palet',
}

const priceFormatter = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const formatPrice = (value: number): string => `${priceFormatter.format(value)} lei`

/** Prețul se arată doar dacă proprietarul a ales „Preț afișat” și l-a completat. Cheresteaua, niciodată. */
export const visiblePrice = (product: Pick<Product, 'kind' | 'saleMode' | 'price'>): number | null =>
  product.kind !== 'lumber' && product.saleMode !== 'quote' && typeof product.price === 'number' && product.price > 0
    ? product.price
    : null

export const availabilityText = (product: Pick<Product, 'availability' | 'leadTimeDays'>): string =>
  product.availability === 'on_order' && product.leadTimeDays
    ? `${AVAILABILITY_LABEL.on_order} · ${product.leadTimeDays} zile`
    : AVAILABILITY_LABEL[product.availability]
