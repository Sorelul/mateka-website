import { can } from '@mateka/core/permissions'
import { getRequest } from '@mateka/core/services/requests'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { HistoryList } from '@/components/history'
import { requireActor, serviceContext } from '@/lib/session'

import { RequestWorkspace } from './workspace'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getRequest(await serviceContext(), (await params).id)
  return { title: result.ok ? `Cererea lui ${result.data.name}` : 'Cerere' }
}

/**
 * O cerere și oferta ei (ecranul aprobat „Cerere”). Pagina citește cererea pe server; lucrul pe ea
 * (prețuri, livrare, pași, client, notițe, fișiere, trimiterea ofertei) e în `RequestWorkspace`.
 */
export default async function RequestPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'cereri', 'read')) notFound()

  const ctx = await serviceContext()
  const result = await getRequest(ctx, (await params).id)
  if (!result.ok) notFound()
  const request = result.data

  return (
    <RequestWorkspace
      // O cerere nouă (alt id) = pagină nouă, fără ce era scris în căsuțe.
      key={request.id}
      request={request}
      actorId={actor.id}
      rights={{
        update: can(actor, 'cereri', 'update'),
        delete: can(actor, 'cereri', 'delete'),
        seesCustomers: can(actor, 'clienti', 'read'),
        stockOut: can(actor, 'stoc', 'create'),
      }}
      emailReady={Boolean(process.env.RESEND_API_KEY)}
      now={ctx.now.toISOString()}
      history={<HistoryList entity="quote_request" entityId={request.id} />}
    />
  )
}
