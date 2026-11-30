import { formatAgo, formatDate } from '@mateka/core/format'
import { VEHICLE_KIND_LABELS } from '@mateka/core/forms/fleet'
import { can } from '@mateka/core/permissions'
import { getVehicle } from '@mateka/core/services/fleet'
import { Archive } from 'lucide-react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { HistoryList } from '@/components/history'
import { PageHeader } from '@/components/shell/page-header'
import { Alert } from '@/components/ui/alert'
import { requireActor, serviceContext } from '@/lib/session'

import { VehicleForm } from '../vehicle-form'
import { KmCard } from './km-card'
import { toSeriesView } from './paper-view'
import { PapersCard } from './papers-card'
import { VehicleDangerZone } from './vehicle-danger-zone'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getVehicle(await serviceContext(), (await params).id)
  return { title: result.ok ? result.data.label : 'Mașină' }
}

/**
 * Pagina unei mașini. Pe ecran foarte lat (xl): actele și istoricul în stânga; kilometrii, datele și scoaterea
 * din folosință în dreapta. Mai îngust (telefon, laptop cu meniul deschis), unul sub altul, cu actele primele.
 * Cardurile nu se refac la o versiune nouă a mașinii: primesc versiunea ca prop, iar ce a scris omul rămâne.
 */
export default async function VehiclePage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'flota', 'read')) notFound()

  const ctx = await serviceContext()
  const result = await getVehicle(ctx, (await params).id)
  if (!result.ok) notFound()
  const vehicle = result.data

  const rights = {
    create: can(actor, 'flota', 'create'),
    update: can(actor, 'flota', 'update'),
    delete: can(actor, 'flota', 'delete'),
  }
  const archived = vehicle.archivedAt !== null
  const documentCount = vehicle.series.reduce((sum, series) => sum + 1 + series.older.length, 0)
  const description = [
    vehicle.plate ? vehicle.name : null,
    VEHICLE_KIND_LABELS[vehicle.kind],
    [vehicle.brand, vehicle.model, vehicle.year].filter(Boolean).join(' ') || null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <>
      <PageHeader back={{ href: '/masini', label: 'Mașini' }} title={vehicle.plate ?? vehicle.name ?? 'Mașină'} description={description} />

      {archived ? (
        <Alert variant="info">
          <Archive aria-hidden />
          <p>
            Scoasă din folosință pe {formatDate(vehicle.archivedAt!)}. Nu apare în listă și nu dă alerte.
          </p>
        </Alert>
      ) : null}
      {rights.create || rights.update || rights.delete ? null : (
        <p className="-mt-2 text-base text-muted-foreground">
          Poți doar să vezi mașina. Ca să schimbi ceva, cere-i unui administrator dreptul.
        </p>
      )}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(360px,2fr)] xl:items-start">
        <div className="flex min-w-0 flex-col gap-5 xl:col-start-1 xl:row-start-1">
          <PapersCard
            vehicleId={vehicle.id}
            vehicleKind={vehicle.kind}
            archived={archived}
            today={vehicle.today}
            series={vehicle.series.map(toSeriesView)}
            missing={vehicle.missing}
            rights={rights}
          />
        </div>

        <div className="flex min-w-0 flex-col gap-5 xl:col-start-2 xl:row-span-2 xl:row-start-1">
          <KmCard
            vehicleId={vehicle.id}
            version={vehicle.version}
            kind={vehicle.kind}
            km={vehicle.km}
            updatedText={vehicle.kmUpdatedAt ? formatAgo(vehicle.kmUpdatedAt, ctx.now) : null}
            canUpdate={rights.update}
          />
          <VehicleForm
            mode="edit"
            vehicleId={vehicle.id}
            version={vehicle.version}
            canUpdate={rights.update}
            initial={{
              kind: vehicle.kind,
              plate: vehicle.plate ?? '',
              name: vehicle.name ?? '',
              brand: vehicle.brand ?? '',
              model: vehicle.model ?? '',
              year: vehicle.year ? String(vehicle.year) : '',
              vin: vehicle.vin ?? '',
              note: vehicle.note ?? '',
            }}
          />
          <VehicleDangerZone
            vehicleId={vehicle.id}
            label={vehicle.label}
            version={vehicle.version}
            archived={archived}
            documentCount={documentCount}
            canUpdate={rights.update}
            canDelete={rights.delete}
          />
        </div>

        <div className="min-w-0 xl:col-start-1 xl:row-start-2">
          <HistoryList entity="vehicle" entityId={vehicle.id} />
        </div>
      </div>
    </>
  )
}
