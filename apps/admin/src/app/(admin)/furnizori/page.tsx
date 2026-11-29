import { countRo } from '@mateka/core/format'
import { can } from '@mateka/core/permissions'
import { listSuppliers } from '@mateka/core/services/suppliers'
import { Plus, Truck } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { SearchBox } from './search-box'
import { SuppliersTable } from './suppliers-table'

export const metadata: Metadata = { title: 'Furnizori' }

type Props = { searchParams: Promise<{ cauta?: string | string[] }> }

export default async function SuppliersPage({ searchParams }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'furnizori', 'read')) notFound()

  const { cauta } = await searchParams
  const search = (Array.isArray(cauta) ? cauta[0] : cauta)?.trim() ?? ''
  const result = await listSuppliers(await serviceContext(), { search })
  if (!result.ok) notFound()
  const { items: rows, total, limit } = result.data
  const canCreate = can(actor, 'furnizori', 'create')
  const empty = total === 0 && !search
  const truncated = total > rows.length

  const addButton = canCreate ? (
    <Button asChild>
      <Link href="/furnizori/nou">
        <Plus aria-hidden />
        Adaugă furnizor
      </Link>
    </Button>
  ) : null

  return (
    <>
      <PageHeader
        title="Furnizori"
        description="De la cine vin produsele. Furnizorii nu apar pe site."
        // Când lista e goală, butonul stă în cardul de mai jos (o singură dată pe ecran).
        actions={empty ? null : addButton}
      />

      {canCreate ? null : (
        <p className="-mt-2 text-base text-muted-foreground">
          Poți doar să vezi furnizorii. Ca să adaugi sau să schimbi ceva, cere-i unui administrator dreptul.
        </p>
      )}

      {empty ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
              <Truck aria-hidden className="size-6" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold">Încă nu e niciun furnizor</h2>
              <p className="max-w-xl text-base text-text-2">
                {canCreate
                  ? 'Adaugă-l pe primul: numele, de unde vin produsele lui și cum îl contactezi.'
                  : 'Când cineva adaugă un furnizor, apare aici.'}
              </p>
            </div>
            {addButton}
          </CardContent>
        </Card>
      ) : (
        <section aria-label="Lista furnizorilor" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SearchBox defaultValue={search} />
            <p className="text-base text-muted-foreground" aria-live="polite">
              {search ? countRo(total, 'Un furnizor găsit', 'furnizori găsiți') : countRo(total, 'Un furnizor', 'furnizori')}
            </p>
          </div>
          {truncated ? (
            <p className="text-base text-text-2">
              Se văd primii {limit} (în ordinea numelui). Caută după nume, site sau contact ca să-i găsești pe ceilalți.
            </p>
          ) : null}
          {total === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3">
                <p className="text-base text-text-2">Niciun furnizor nu se potrivește cu „{search}”.</p>
                <Button asChild variant="outline" size="sm">
                  <Link href="/furnizori">Arată toți furnizorii</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <SuppliersTable rows={rows} />
          )}
        </section>
      )}
    </>
  )
}
