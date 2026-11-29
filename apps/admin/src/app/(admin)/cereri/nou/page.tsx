import { can } from '@mateka/core/permissions'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor } from '@/lib/session'

import { PhoneRequestForm } from './phone-request-form'

export const metadata: Metadata = { title: 'Cerere primită la telefon' }

/** „Cerere primită la telefon”: cere „Adaugă” la Cereri (altfel pagina nu există). */
export default async function NewPhoneRequestPage() {
  const actor = await requireActor()
  if (!can(actor, 'cereri', 'create')) notFound()

  return (
    <>
      <PageHeader
        back={{ href: '/cereri', label: 'Cereri' }}
        title="Cerere primită la telefon"
        description="Scrie cine a sunat și ce vrea. Se leagă singură de client după telefon; prețurile le pui după, pe pagina cererii."
      />
      <PhoneRequestForm />
    </>
  )
}
