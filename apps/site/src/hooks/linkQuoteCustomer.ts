import type { CollectionBeforeChangeHook } from 'payload'

import { linkCustomer } from '@/lib/customers'
import type { QuoteRequest } from '@/payload-types'

const idOf = (value: QuoteRequest['customer']): number | null =>
  value && typeof value === 'object' ? value.id : (value ?? null)

/**
 * Leagă cererea de client: la o cerere nouă (de pe site sau scrisă de un coleg în admin) și la una
 * mai veche fără client. Dacă cineva alege de mână alt client, marcajul „de verificat” dispare.
 * Hook-ul scrie doar în clienți (contactele noi); colecția clienților nu scrie înapoi în cereri.
 */
export const linkQuoteCustomer: CollectionBeforeChangeHook<QuoteRequest> = async ({
  data,
  originalDoc,
  operation,
  req,
}) => {
  const chosen = data.customer !== undefined ? idOf(data.customer) : idOf(originalDoc?.customer ?? null)
  const before = idOf(originalDoc?.customer ?? null)

  if (operation === 'update' && chosen !== before) {
    data.customerReview = null
    return data
  }
  if (chosen) return data

  const name = data.name ?? originalDoc?.name
  const phone = data.phone ?? originalDoc?.phone
  if (!name || !phone) return data

  const link = await linkCustomer(req, {
    name,
    phone,
    email: data.email !== undefined ? data.email : originalDoc?.email,
    address: data.address !== undefined ? data.address : originalDoc?.address,
  })
  if (link) {
    data.customer = link.customerId
    data.customerReview = link.review
  }
  return data
}
