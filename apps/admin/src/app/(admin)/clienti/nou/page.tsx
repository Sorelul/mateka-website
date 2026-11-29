import { can } from '@mateka/core/permissions'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor } from '@/lib/session'

import { CustomerForm } from '../customer-form'

export const metadata: Metadata = { title: 'Client nou' }

export default async function NewCustomerPage() {
  const actor = await requireActor()
  if (!can(actor, 'clienti', 'create')) notFound()

  return (
    <>
      <PageHeader
        back={{ href: '/clienti', label: 'Clienți' }}
        title="Client nou"
        description="Doar numele e obligatoriu. Cu telefonul, cererile lui viitoare se leagă singure de el."
      />
      <CustomerForm mode="create" />
    </>
  )
}
