import { can } from '@mateka/core/permissions'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor } from '@/lib/session'

import { BrandForm } from '../brand-form'

export const metadata: Metadata = { title: 'Marcă nouă' }

export default async function NewBrandPage() {
  const actor = await requireActor()
  if (!can(actor, 'categorii', 'create')) notFound()

  return (
    <>
      <PageHeader
        back={{ href: '/categorii/marci', label: 'Mărci' }}
        title="Marcă nouă"
        description="Doar numele e obligatoriu. Sigla o pui după ce o adaugi."
      />
      <BrandForm mode="create" />
    </>
  )
}
