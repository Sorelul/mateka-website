/**
 * Cum arată pe site prețul, unitatea și disponibilitatea unui produs din baza nouă. Aceleași cuvinte
 * și același format ca până acum („700,00 lei / palet”, „La comandă · 5 zile”). Regula de preț e cea
 * nouă: prețul vine din bază doar la „Preț afișat” (`price`), la orice produs, inclusiv cheresteaua.
 * Fără nimic de pe server: se folosește și în browser.
 */
import type { Availability, PriceUnit } from '@mateka/db/values'

export const AVAILABILITY_LABEL: Record<Availability, string> = {
  in_stock: 'În stoc',
  on_order: 'La comandă',
  on_request: 'La cerere',
}

export const PRICE_UNIT_LABEL: Record<PriceUnit, string> = {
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

/** Bani (cu TVA) → „1.450,00 lei”, la fel ca prețurile de până acum. */
export const formatPriceBani = (bani: number): string => `${priceFormatter.format(bani / 100)} lei`

export type DisplayPrice = { bani: number; unit: PriceUnit | null; note: string | null }

/** „de la 700,00 lei / palet”; null = „Preț la cerere”. */
export const priceText = (price: DisplayPrice | null): string | null =>
  price
    ? `${price.note ? `${price.note} ` : ''}${formatPriceBani(price.bani)}${price.unit ? ` / ${PRICE_UNIT_LABEL[price.unit]}` : ''}`
    : null

/** „În stoc”, „La comandă”, „La comandă · 5 zile”, „La cerere”. */
export const availabilityText = (product: { availability: Availability; leadTimeDays: number | null }): string =>
  product.availability === 'on_order' && product.leadTimeDays
    ? `${AVAILABILITY_LABEL.on_order} · ${product.leadTimeDays} zile`
    : AVAILABILITY_LABEL[product.availability]

/** Adresa unei poze publice: o servește site-ul, după id (src/app/poze/[id]/route.ts). */
export const imageSrc = (fileId: number): string => `/poze/${fileId}`
