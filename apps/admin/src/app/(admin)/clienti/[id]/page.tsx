import { formatDate } from '@mateka/core/format'
import { CUSTOMER_SOURCE_LABELS } from '@mateka/core/forms/customers'
import { can } from '@mateka/core/permissions'
import { customerMergeCandidates, getCustomer } from '@mateka/core/services/customers'
import { Pencil } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { requireActor, serviceContext } from '@/lib/session'

import { ContactCard } from './contact-card'
import { FilesCard } from './files-card'
import { MergePanel } from './merge-panel'
import { NoteBox } from './note-box'
import { SummaryCard } from './summary-card'
import { Timeline } from './timeline'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getCustomer(await serviceContext(), (await params).id)
  return { title: result.ok ? result.data.name : 'Client' }
}

/**
 * Pagina unui client. Pe ecran mare: notițele și istoricul în stânga; contactul, rezumatul, fișierele și
 * „Client dublat?” în dreapta. Pe telefon, unul sub altul: contactul (cu „Sună”) primul.
 */
export default async function CustomerPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'clienti', 'read')) notFound()

  const ctx = await serviceContext()
  const result = await getCustomer(ctx, (await params).id)
  if (!result.ok) notFound()
  const customer = result.data

  const canUpdate = can(actor, 'clienti', 'update')
  const canDelete = can(actor, 'clienti', 'delete')
  const canMerge = canUpdate && canDelete
  const suggestions = canMerge ? await customerMergeCandidates(ctx, { customerId: customer.id }) : null
  const now = ctx.now.toISOString()

  return (
    <>
      <PageHeader
        back={{ href: '/clienti', label: 'Clienți' }}
        title={customer.name}
        description={`${CUSTOMER_SOURCE_LABELS[customer.source]} · client din ${formatDate(customer.createdAt)}`}
        actions={
          <Button asChild variant="outline">
            <Link href={`/clienti/${customer.id}/date`}>
              <Pencil aria-hidden />
              {canUpdate ? 'Schimbă datele' : 'Vezi toate datele'}
            </Link>
          </Button>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(300px,2fr)] lg:grid-rows-[auto_1fr] lg:items-start">
        <div className="flex min-w-0 flex-col gap-5 lg:col-start-2 lg:row-start-1">
          <ContactCard customer={customer} />
          {customer.sales ? <SummaryCard sales={customer.sales} /> : null}
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:col-start-1 lg:row-span-2 lg:row-start-1">
          <NoteBox
            customerId={customer.id}
            latest={customer.notes[0] ?? null}
            noteCount={customer.notes.length}
            canWrite={canUpdate}
            now={now}
          />
          <Timeline customer={customer} now={ctx.now} />
        </div>

        <div className="flex min-w-0 flex-col gap-5 lg:col-start-2 lg:row-start-2">
          <FilesCard customerId={customer.id} files={customer.files} canUpload={canUpdate} canRemove={canDelete} now={now} />
          {canUpdate ? (
            <MergePanel
              // Altă versiune (după o unire) = panou nou, fără rezultatele vechi ale căutării.
              key={customer.version}
              keep={{
                id: customer.id,
                name: customer.name,
                version: customer.version,
                primaryPhone: customer.primaryPhone,
                requestCount: customer.requestCount,
              }}
              suggestions={suggestions?.ok ? suggestions.data.items : []}
              canMerge={canMerge}
            />
          ) : null}
        </div>
      </div>
    </>
  )
}
