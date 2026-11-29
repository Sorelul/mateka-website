/**
 * „Cine ce a schimbat”, pentru orice lucru din admin (produs, categorie, client, cerere…).
 * Componentă de server: citește istoricul prin `@mateka/core/services/history`, care cere dreptul după
 * felul lucrului („Vede” la modulul lui; Echipa doar administratorul). Fără drept, nu arată nimic.
 *
 *   <HistoryList entity="product" entityId={product.id} />
 *
 * Fiecare rând: „Sorin · azi, 10:15”, apoi propoziția („A schimbat prețul.”) și, dacă le știm,
 * valorile schimbate („Prețul: 1.450,00 lei → 1.500,00 lei”).
 */
import { countRo, formatWhen } from '@mateka/core/format'
import { listHistory } from '@mateka/core/services/history'
import type { AuditEntity } from '@mateka/db/values'

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { serviceContext } from '@/lib/session'
import { cn } from '@/lib/utils'

export type HistoryListProps = {
  entity: AuditEntity
  entityId: string | number
  title?: string
  /** Câte rânduri, cele mai noi (implicit 20). */
  limit?: number
  className?: string
}

export const HistoryList = async ({
  entity,
  entityId,
  title = 'Cine ce a schimbat',
  limit = 20,
  className,
}: HistoryListProps) => {
  const ctx = await serviceContext()
  const result = await listHistory(ctx, { entity, entityId, limit })
  if (!result.ok) return null
  const { items, total } = result.data
  const headingId = `istoric-${entity}-${entityId}`

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle id={headingId} className="text-xl">
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent className="pt-3 sm:pt-3">
        {items.length === 0 ? (
          <p className="text-base text-muted-foreground">Încă nu a schimbat nimeni nimic.</p>
        ) : (
          <ol aria-labelledby={headingId} className="flex flex-col gap-3.5">
            {items.map((item) => (
              <li key={item.id} className="flex flex-col gap-0.5 text-[15px]">
                <span className="text-muted-foreground">
                  {item.actorName} · <time dateTime={item.at.toISOString()}>{formatWhen(item.at, ctx.now)}</time>
                </span>
                <span className={cn('text-foreground', item.action === 'delete' && 'font-semibold')}>{item.summary}</span>
                {item.details.length > 0 ? (
                  <ul className="mt-0.5 flex flex-col gap-0.5 text-sm text-text-2">
                    {item.details.map((detail) => (
                      <li key={detail}>{detail}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
        )}
        {total > items.length ? (
          <p className="mt-4 text-sm text-muted-foreground">
            Se văd ultimele {items.length}, din {countRo(total, 'o schimbare', 'schimbări')}.
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
