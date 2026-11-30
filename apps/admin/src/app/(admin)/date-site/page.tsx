import { formatWhen } from '@mateka/core/format'
import { settingsToForm } from '@mateka/core/forms/settings'
import { can } from '@mateka/core/permissions'
import { getSiteSettings } from '@mateka/core/services/settings'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { SettingsForm } from './settings-form'

export const metadata: Metadata = { title: 'Date de pe site' }

export default async function SiteSettingsPage() {
  const actor = await requireActor()
  if (!can(actor, 'setari', 'read')) notFound()

  const ctx = await serviceContext()
  const result = await getSiteSettings(ctx)
  if (!result.ok) notFound()
  const { fields, version, updatedAt, updatedByName } = result.data

  const lastChange = updatedAt
    ? `Schimbate ultima dată ${formatWhen(updatedAt, ctx.now)}${updatedByName ? `, de ${updatedByName}` : ''}.`
    : 'Nu le-a completat încă nimeni aici.'

  return (
    <>
      <PageHeader
        title="Date de pe site"
        description={`Telefoanele, adresa, programul, datele firmei și textele pe care le văd clienții, plus cine primește cererile. ${lastChange}`}
      />
      <SettingsForm
        // Altă versiune = formular nou, cu valorile din bază.
        key={version}
        initial={settingsToForm(fields)}
        version={version}
        canUpdate={can(actor, 'setari', 'update')}
      />
    </>
  )
}
