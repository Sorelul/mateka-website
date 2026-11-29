import { countRo, formatDate, formatLei } from '@mateka/core/format'
import type { CustomerDetail } from '@mateka/core/services/customers'
import { TriangleAlert } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'

/** Rezumatul din cereri (ca CustomerSummary de azi). Doar pentru cine vede cererile. */
export const SummaryCard = ({ sales }: { sales: NonNullable<CustomerDetail['sales']> }) => {
  const { summary } = sales
  if (summary.requestCount === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-1">
          <h2 className="text-xl font-bold">Cereri</h2>
          <p className="text-base text-muted-foreground">Nicio cerere de ofertă încă.</p>
        </CardContent>
      </Card>
    )
  }

  const row = (label: string, value: string) => (
    <div className="flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0">
      <dt className="text-[15px] text-text-2">{label}</dt>
      <dd className="text-right font-semibold tabular-nums">{value}</dd>
    </div>
  )

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <h2 className="font-display text-[32px] leading-none font-bold">{countRo(summary.requestCount, 'O cerere', 'cereri')}</h2>
        <dl className="flex flex-col">
          {summary.firstRequestAt ? row('Prima', formatDate(summary.firstRequestAt)) : null}
          {summary.lastRequestAt ? row('Ultima', formatDate(summary.lastRequestAt)) : null}
          {row('Oferte trimise', String(summary.offersSent))}
          {row('A cumpărat', summary.wonCount > 0 && summary.wonValueBani > 0 ? `${summary.wonCount} · ${formatLei(summary.wonValueBani)}` : String(summary.wonCount))}
        </dl>
        {summary.reviewCount > 0 ? (
          <p className="flex gap-2 rounded-lg bg-primary-soft px-3 py-2 text-[15px] text-ink">
            <TriangleAlert aria-hidden className="mt-0.5 size-5 shrink-0 text-primary-hover" />
            {summary.reviewCount === 1
              ? 'O cerere e legată nesigur de acest client: verific-o în istoricul de mai jos.'
              : `${summary.reviewCount} cereri sunt legate nesigur de acest client: verifică-le în istoricul de mai jos.`}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
