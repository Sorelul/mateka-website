import type { UIFieldServerProps } from 'payload'
import { formatAdminURL } from 'payload/shared'

import { can } from '@/access'
import { requestOrdinal } from '@/lib/customers'

const dateFormatter = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeZone: 'Europe/Bucharest' })

/**
 * Pe pagina unei cereri, sub câmpul „Client”: cine e și a câta cerere a lui e asta, cu link spre
 * pagina clientului. Se calculează la deschidere, din cererile clientului.
 */
export async function RequestCustomer({ data, payload, req }: UIFieldServerProps) {
  // Fișa clientului (cu link spre pagina lui) o vede doar cine are acces la clienți.
  if (!can(req.user, 'clienti', 'read')) return null
  const customerRef = data?.customer as number | { id: number } | null | undefined
  const customerId = customerRef && typeof customerRef === 'object' ? customerRef.id : customerRef
  if (!customerId) {
    return (
      <p className="mateka-summary__muted">
        Fără client încă. La salvare se leagă singur, după telefon sau email.
      </p>
    )
  }

  const customer = await payload
    .findByID({
      collection: 'customers',
      id: customerId,
      depth: 0,
      req,
      overrideAccess: true,
      disableErrors: true,
      context: { skipCustomerStats: true },
    })
    .catch(() => null)
  if (!customer) return null

  const createdAt = typeof data?.createdAt === 'string' ? data.createdAt : new Date().toISOString()
  const [all, upToThis, first] = await Promise.all([
    payload.count({ collection: 'quote-requests', where: { customer: { equals: customerId } }, req, overrideAccess: true }),
    payload.count({
      collection: 'quote-requests',
      where: { and: [{ customer: { equals: customerId } }, { createdAt: { less_than_equal: createdAt } }] },
      req,
      overrideAccess: true,
    }),
    payload.find({
      collection: 'quote-requests',
      where: { customer: { equals: customerId } },
      sort: 'createdAt',
      limit: 1,
      depth: 0,
      select: { createdAt: true },
      req,
      overrideAccess: true,
    }),
  ])
  const href = formatAdminURL({ adminRoute: payload.config.routes.admin, path: `/collections/customers/${customerId}` })
  const firstAt = first.docs[0]?.createdAt

  return (
    <section className="mateka-summary" aria-label="Clientul cererii">
      <a href={href} className="mateka-summary__link">
        {customer.name}
        {customer.company ? ` · ${customer.company}` : ''}
      </a>
      <p>
        {all.totalDocs <= 1
          ? 'Prima lui cerere.'
          : `${requestOrdinal(upToThis.totalDocs).replace(/^./, (letter) => letter.toUpperCase())} din ${all.totalDocs}${
              firstAt ? `; prima pe ${dateFormatter.format(new Date(firstAt))}` : ''
            }.`}
      </p>
      {typeof data?.customerReview === 'string' && data.customerReview && (
        <p className="mateka-summary__warning">{data.customerReview}</p>
      )}
    </section>
  )
}
