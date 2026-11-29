import type { UIFieldServerProps } from 'payload'

import { can } from '@/access'
import { countLabel } from '@/lib/lumber'
import { formatPrice } from '@/lib/product-labels'

const dateFormatter = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeZone: 'Europe/Bucharest' })

/** Rezumatul din dreapta, pe pagina unui client: calculat la fiecare deschidere, din cererile lui. */
export async function CustomerSummary({ id, payload, req }: UIFieldServerProps) {
  if (!id) {
    return <p className="mateka-summary__muted">Rezumatul apare după ce salvezi clientul.</p>
  }
  // Rezumatul e făcut din cereri (sume, oferte), deci îl vede doar cine vede cererile.
  if (!can(req.user, 'cereri', 'read')) return null

  const { docs } = await payload.find({
    collection: 'quote-requests',
    where: { customer: { equals: id } },
    sort: 'createdAt',
    limit: 500,
    depth: 0,
    select: { createdAt: true, status: true, offer: { total: true, sentAt: true }, customerReview: true },
    req,
    overrideAccess: true,
  })

  if (docs.length === 0) {
    return (
      <section className="mateka-summary" aria-label="Rezumat client">
        <p className="mateka-summary__muted">Nicio cerere de ofertă încă.</p>
      </section>
    )
  }

  const won = docs.filter((doc) => doc.status === 'won')
  const wonValue = won.reduce((sum, doc) => sum + (doc.offer?.total ?? 0), 0)
  const offersSent = docs.filter((doc) => doc.offer?.sentAt).length
  const toReview = docs.filter((doc) => doc.customerReview).length

  return (
    <section className="mateka-summary" aria-label="Rezumat client">
      <p className="mateka-summary__big">{countLabel(docs.length, 'cerere', 'cereri')}</p>
      <dl className="mateka-summary__list">
        <div>
          <dt>Prima</dt>
          <dd>{dateFormatter.format(new Date(docs[0].createdAt))}</dd>
        </div>
        <div>
          <dt>Ultima</dt>
          <dd>{dateFormatter.format(new Date(docs[docs.length - 1].createdAt))}</dd>
        </div>
        <div>
          <dt>Oferte trimise</dt>
          <dd>{offersSent}</dd>
        </div>
        <div>
          <dt>Câștigate</dt>
          <dd>
            {won.length}
            {wonValue > 0 ? ` · ${formatPrice(wonValue)}` : ''}
          </dd>
        </div>
      </dl>
      {toReview > 0 && (
        <p className="mateka-summary__warning">
          {toReview === 1 ? 'O cerere e legată' : `${toReview} cereri sunt legate`} nesigur de acest client: verifică-le
          în tabul „Cereri”.
        </p>
      )}
    </section>
  )
}
