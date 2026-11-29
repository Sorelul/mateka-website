import type { ServerProps } from 'payload'
import { formatAdminURL } from 'payload/shared'
import type { Where } from 'payload'

import { can } from '@/access'

/**
 * Sus pe panoul adminului: unde e nevoie de cineva acum (cereri noi, în lucru) și cum merge luna.
 * Fiecare cifră duce la lista filtrată.
 */
export async function DashboardStats({ payload, user }: ServerProps) {
  // Cifrele sunt despre cereri: cine nu le vede nu primește nici numerele.
  if (!can(user, 'cereri', 'read')) return null
  const adminRoute = payload.config.routes.admin
  const monthStart = new Date()
  monthStart.setDate(1)
  monthStart.setHours(0, 0, 0, 0)
  const since = monthStart.toISOString()

  const stats: { label: string; hint: string; where: Where; query: string; urgent?: boolean }[] = [
    {
      label: 'Cereri noi',
      hint: 'de sunat',
      where: { status: { equals: 'new' } },
      query: 'where[status][equals]=new',
      urgent: true,
    },
    {
      label: 'În lucru',
      hint: 'ofertă de trimis',
      where: { status: { equals: 'in_progress' } },
      query: 'where[status][equals]=in_progress',
    },
    {
      label: 'Primite luna asta',
      hint: 'toate cererile',
      where: { createdAt: { greater_than_equal: since } },
      query: `where[createdAt][greater_than_equal]=${encodeURIComponent(since)}`,
    },
    {
      label: 'Oferte trimise',
      hint: 'luna asta',
      where: { 'offer.sentAt': { greater_than_equal: since } },
      query: `where[offer.sentAt][greater_than_equal]=${encodeURIComponent(since)}`,
    },
  ]

  const counts = await Promise.all(
    stats.map((stat) => payload.count({ collection: 'quote-requests', where: stat.where }).then((result) => result.totalDocs)),
  )
  const listHref = formatAdminURL({ adminRoute, path: '/collections/quote-requests' })

  return (
    <section className="mateka-stats" aria-label="Cereri de ofertă">
      <h2 className="mateka-stats__title">Cereri de ofertă</h2>
      <ul className="mateka-stats__grid">
        {stats.map((stat, index) => (
          <li key={stat.label}>
            <a
              href={`${listHref}?${stat.query}`}
              className={`mateka-stats__card${stat.urgent && counts[index] > 0 ? ' mateka-stats__card--urgent' : ''}`}
            >
              <span className="mateka-stats__value">{counts[index]}</span>
              <span className="mateka-stats__label">{stat.label}</span>
              <span className="mateka-stats__hint">{stat.hint}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
