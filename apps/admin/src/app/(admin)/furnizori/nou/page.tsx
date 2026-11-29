import { can } from '@mateka/core/permissions'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor } from '@/lib/session'

import { SupplierForm } from '../supplier-form'

export const metadata: Metadata = { title: 'Furnizor nou' }

export default async function NewSupplierPage() {
  const actor = await requireActor()
  if (!can(actor, 'furnizori', 'create')) notFound()

  return (
    <>
      <PageHeader
        back={{ href: '/furnizori', label: 'Furnizori' }}
        title="Furnizor nou"
        description="Doar numele e obligatoriu. Restul îl poți completa și mai târziu."
      />
      <SupplierForm mode="create" />
    </>
  )
}
