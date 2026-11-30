import { can } from '@mateka/core/permissions'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor } from '@/lib/session'

import { VehicleForm } from '../vehicle-form'

export const metadata: Metadata = { title: 'Mașină nouă' }

export default async function NewVehiclePage() {
  const actor = await requireActor()
  if (!can(actor, 'flota', 'create')) notFound()

  return (
    <>
      <PageHeader
        back={{ href: '/masini', label: 'Mașini' }}
        title="Mașină nouă"
        description="Felul și numărul ajung. Actele (ITP, RCA, rovinieta) le pui pe pagina mașinii, după ce o adaugi."
      />
      <VehicleForm mode="create" />
    </>
  )
}
