/**
 * Lista mașinilor: câte un card pe mașină, cu numărul, numele, felul și bulinele actelor („ITP până la
 * 12.03.2027”). Cele mai urgente sunt primele: acte expirate, apoi pe terminate, apoi lipsă.
 * Termenele le socotește serviciul, pe ziua din București.
 */
import { countRo } from '@mateka/core/format'
import { VEHICLE_KIND_LABELS } from '@mateka/core/forms/fleet'
import { can } from '@mateka/core/permissions'
import { listVehicles, type VehicleListItem } from '@mateka/core/services/fleet'
import { Car, ChevronRight, Plus } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'
import { cn } from '@/lib/utils'

import { chipText, PaperChip } from './paper-chip'
import { VehicleFilters, type VehicleFilterValues } from './vehicle-filters'

export const metadata: Metadata = { title: 'Mașini' }

type SearchParams = Record<string, string | string[] | undefined>
type Props = { searchParams: Promise<SearchParams> }

const one = (value: string | string[] | undefined) => ((Array.isArray(value) ? value[0] : value) ?? '').trim()

const readFilters = (params: SearchParams): VehicleFilterValues => ({
  cauta: one(params.cauta).slice(0, 200),
  scoase: one(params.scoase) === '1',
})

/** „Dubă · Ford Transit” sub număr (și numele, dacă are și număr). */
const subtitle = (vehicle: VehicleListItem): string =>
  [
    vehicle.plate ? vehicle.name : null,
    VEHICLE_KIND_LABELS[vehicle.kind],
    [vehicle.brand, vehicle.model].filter(Boolean).join(' ') || null,
  ]
    .filter(Boolean)
    .join(' · ')

const VehicleCard = ({ vehicle }: { vehicle: VehicleListItem }) => (
  <Link
    href={`/masini/${vehicle.id}`}
    className={cn(
      'flex items-center gap-3 rounded-xl border border-line bg-white p-4 hover:border-line-strong focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none sm:px-5',
      vehicle.archived && 'bg-paper',
    )}
  >
    <span className="flex min-w-0 flex-1 flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
      <span className="flex min-w-0 flex-col gap-0.5 lg:w-72 lg:shrink-0">
        <span className="font-display text-[26px] leading-tight font-bold tracking-wide">
          {vehicle.plate ?? vehicle.name}
        </span>
        <span className="text-[15px] text-text-2">{subtitle(vehicle)}</span>
      </span>
      <span className="flex flex-wrap gap-2">
        {vehicle.archived ? (
          <span className="inline-flex min-h-8 items-center rounded-full border border-line-strong bg-white px-2.5 text-[14px] font-semibold text-muted-foreground">
            Scoasă din folosință · fără alerte
          </span>
        ) : vehicle.chips.length === 0 ? (
          <span className="text-[15px] text-muted-foreground">Fără acte cu termen</span>
        ) : (
          vehicle.chips.map((chip) => (
            <PaperChip key={chip.key} state={chip.state}>
              {chipText(chip)}
            </PaperChip>
          ))
        )}
      </span>
    </span>
    <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
  </Link>
)

const Summary = ({ counts }: { counts: { expired: number; soon: number; missing: number } }) => {
  const parts = [
    counts.expired > 0 ? { text: countRo(counts.expired, 'Un act a expirat', 'acte au expirat'), className: 'text-destructive' } : null,
    counts.soon > 0
      ? { text: `${countRo(counts.soon, 'Un act expiră', 'acte expiră')} în cel mult 30 de zile`, className: 'text-[#7a4b00]' }
      : null,
    counts.missing > 0 ? { text: countRo(counts.missing, 'Un act lipsește', 'acte lipsesc'), className: 'text-text-2' } : null,
  ].filter((part) => part !== null)
  if (parts.length === 0) return <p className="text-base font-semibold text-success">Toate actele sunt în regulă.</p>
  return (
    <p className="flex flex-wrap gap-x-4 gap-y-1 text-base font-semibold">
      {parts.map((part) => (
        <span key={part.text} className={part.className}>
          {part.text}.
        </span>
      ))}
    </p>
  )
}

export default async function VehiclesPage({ searchParams }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'flota', 'read')) notFound()

  const filters = readFilters(await searchParams)
  const result = await listVehicles(await serviceContext(), { search: filters.cauta, archived: filters.scoase })
  if (!result.ok) notFound()
  const { items, total, limit, counts } = result.data
  const filtered = Boolean(filters.cauta || filters.scoase)
  const canCreate = can(actor, 'flota', 'create')
  const empty = total === 0 && !filtered
  const truncated = total > items.length

  const addButton = canCreate ? (
    <Button asChild>
      <Link href="/masini/nou">
        <Plus aria-hidden />
        Adaugă mașină
      </Link>
    </Button>
  ) : null

  return (
    <>
      <PageHeader
        title="Mașini"
        description="Mașinile firmei și actele lor. Cele cu acte expirate sau pe terminate sunt primele."
        // Când lista e goală, butonul stă în cardul de mai jos (o singură dată pe ecran).
        actions={empty ? null : addButton}
      />

      {canCreate ? null : (
        <p className="-mt-2 text-base text-muted-foreground">
          Poți doar să vezi mașinile. Ca să adaugi sau să schimbi ceva, cere-i unui administrator dreptul.
        </p>
      )}

      {empty ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
              <Car aria-hidden className="size-6" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold">Încă nu e nicio mașină</h2>
              <p className="max-w-xl text-base text-text-2">
                {canCreate
                  ? 'Adaug-o pe prima: numărul, ce fel de mașină e, apoi actele ei (ITP, RCA, rovinieta).'
                  : 'Când cineva adaugă o mașină, apare aici.'}
              </p>
            </div>
            {addButton}
            <Link href="/masini?scoase=1" className="text-[15px] text-primary-hover underline-offset-4 hover:underline">
              Vezi și mașinile scoase din folosință
            </Link>
          </CardContent>
        </Card>
      ) : (
        <section aria-label="Lista mașinilor" className="flex flex-col gap-4">
          <VehicleFilters initial={filters} />
          <div className="flex flex-col gap-1" aria-live="polite">
            <p className="text-base text-muted-foreground">
              {filters.cauta ? countRo(total, 'O mașină găsită', 'mașini găsite') : countRo(total, 'O mașină', 'mașini')}
              {filters.scoase ? ', cu cele scoase din folosință' : ''}
            </p>
            {items.length > 0 ? <Summary counts={counts} /> : null}
          </div>
          {truncated ? (
            <p className="text-base text-text-2">
              Se văd primele {limit}. Caută după număr, nume sau marcă ca să le găsești pe celelalte.
            </p>
          ) : null}
          {total === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3">
                <p className="text-base text-text-2">
                  {filters.cauta ? `Nicio mașină nu se potrivește cu „${filters.cauta}”.` : 'Nicio mașină nu se potrivește.'}
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link href="/masini">Arată toate mașinile</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <ul className="flex flex-col gap-3">
              {items.map((vehicle) => (
                <li key={vehicle.id}>
                  <VehicleCard vehicle={vehicle} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  )
}
