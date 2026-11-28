import type { CollectionBeforeChangeHook, PayloadRequest } from 'payload'

import { formatSection, lumberTypeLabel } from '@/lib/lumber'
import { chargedTransport, computeQuote } from '@/lib/quote-offer'
import type { Product, QuoteRequest } from '@/payload-types'

type QuoteItem = NonNullable<QuoteRequest['items']>[number]

const findProduct = async (item: QuoteItem, req: PayloadRequest): Promise<Product | null> => {
  if (item.product && typeof item.product === 'object') return item.product
  if (!item.product) return null
  return req.payload
    .findByID({ collection: 'products', id: item.product, depth: 0, req, overrideAccess: true, disableErrors: true })
    .catch(() => null)
}

/**
 * Rândurile adăugate de mână în admin (de exemplu după poza clientului) pot veni doar cu produsul
 * și cantitatea: completăm grosimea și lățimea din produsul de cherestea ales și descrierea.
 */
const completeItem = async (item: QuoteItem, req: PayloadRequest): Promise<QuoteItem> => {
  const needsDimensions = item.kind === 'lumber' && (!item.thicknessCm || !item.widthCm)
  const needsLabel = !item.label?.trim()
  if (!needsDimensions && !needsLabel) return item

  const product = await findProduct(item, req)
  const lumber = product?.kind === 'lumber' ? product.lumber : null
  const thicknessCm = item.thicknessCm || lumber?.thicknessCm || null
  const widthCm = item.widthCm || lumber?.widthCm || null

  let label = item.label?.trim() || ''
  if (!label && item.kind === 'lumber' && thicknessCm && widthCm) {
    const type = lumber ? lumberTypeLabel(lumber.lumberType) : 'Cherestea'
    label = `${type} ${formatSection(thicknessCm, widthCm)}${item.lengthM ? ` · ${item.lengthM} m` : ''}`
  }
  if (!label) label = product?.title || 'Rând fără descriere'

  return { ...item, thicknessCm, widthCm, label }
}

/**
 * La fiecare salvare a unei cereri de ofertă: completează rândurile adăugate de mână și recalculează
 * volumele, valoarea pe rând, totalurile și totalul ofertei. Ce vine din formular pentru câmpurile
 * calculate se ignoră. La actualizările parțiale (fără rânduri, de exemplu doar statusul) nu face nimic.
 */
export const computeQuoteRequest: CollectionBeforeChangeHook<QuoteRequest> = async ({
  data,
  originalDoc,
  operation,
  req,
}) => {
  if (!Array.isArray(data.items)) return data

  const items = await Promise.all(data.items.map((item) => completeItem(item, req)))
  const delivery = data.delivery ?? originalDoc?.delivery
  const deliveryCost = data.offer ? data.offer.deliveryCost : originalDoc?.offer?.deliveryCost
  const computed = computeQuote(items, chargedTransport(delivery, deliveryCost))

  data.items = computed.items
  data.totalPieces = computed.totalPieces
  data.totalVolumeM3 = computed.totalVolumeM3
  if (operation === 'create' || data.offer) data.offer = { ...data.offer, total: computed.offerTotal }
  return data
}
