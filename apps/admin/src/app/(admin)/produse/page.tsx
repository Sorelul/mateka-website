import { countRo } from '@mateka/core/format'
import { can } from '@mateka/core/permissions'
import { listProducts, productFormOptions } from '@mateka/core/services/products'
import { Package, Plus } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { ProductFilters, type ProductFilterValues } from './product-filters'
import { ProductsTable } from './products-table'

export const metadata: Metadata = { title: 'Produse' }

type SearchParams = Record<string, string | string[] | undefined>
type Props = { searchParams: Promise<SearchParams> }

const one = (value: string | string[] | undefined) => ((Array.isArray(value) ? value[0] : value) ?? '').trim()

const readFilters = (params: SearchParams): ProductFilterValues => {
  const fel = one(params.fel)
  const peSite = one(params['pe-site'])
  return {
    cauta: one(params.cauta).slice(0, 200),
    categorie: /^\d{1,10}$/.test(one(params.categorie)) ? one(params.categorie) : '',
    fel: fel === 'cherestea' || fel === 'produs' ? fel : '',
    peSite: peSite === 'da' || peSite === 'nu' ? peSite : '',
    arhivate: one(params.arhivate) === '1',
  }
}

export default async function ProductsPage({ searchParams }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'produse', 'read')) notFound()

  const filters = readFilters(await searchParams)
  const ctx = await serviceContext()
  const [result, options] = await Promise.all([
    listProducts(ctx, {
      search: filters.cauta,
      categoryId: filters.categorie || null,
      kind: filters.fel === 'cherestea' ? 'lumber' : filters.fel === 'produs' ? 'product' : null,
      published: filters.peSite === 'da' ? true : filters.peSite === 'nu' ? false : null,
      archived: filters.arhivate,
    }),
    productFormOptions(ctx),
  ])
  if (!result.ok || !options.ok) notFound()
  const { items: rows, total, limit } = result.data
  const filtered = Boolean(filters.cauta || filters.categorie || filters.fel || filters.peSite || filters.arhivate)
  const canCreate = can(actor, 'produse', 'create')
  const empty = total === 0 && !filtered
  const truncated = total > rows.length

  const addButton = canCreate ? (
    <Button asChild>
      <Link href="/produse/nou">
        <Plus aria-hidden />
        Adaugă produs
      </Link>
    </Button>
  ) : null

  return (
    <>
      <PageHeader
        title="Produse"
        description="Produsele și cheresteaua de pe site: prețuri, poze, descrieri, ce se vede pe site."
        actions={empty ? null : addButton}
      />

      {canCreate ? null : (
        <p className="-mt-2 text-base text-muted-foreground">
          Poți doar să vezi produsele. Ca să adaugi sau să schimbi ceva, cere-i unui administrator dreptul.
        </p>
      )}

      {empty ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
              <Package aria-hidden className="size-6" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold">Încă nu e niciun produs</h2>
              <p className="max-w-xl text-base text-text-2">
                {canCreate
                  ? 'Adaugă-l pe primul: numele, categoria și prețul (sau „Cere ofertă”). Pozele le pui după.'
                  : 'Când cineva adaugă un produs, apare aici.'}
              </p>
            </div>
            {addButton}
          </CardContent>
        </Card>
      ) : (
        <section aria-label="Lista produselor" className="flex flex-col gap-4">
          <ProductFilters initial={filters} categories={options.data.categories} />
          <p className="text-base text-muted-foreground" aria-live="polite">
            {filtered ? countRo(total, 'Un produs găsit', 'produse găsite') : countRo(total, 'Un produs', 'produse')}
            {filters.arhivate ? ', scoase din vânzare' : ''}
          </p>
          {truncated ? (
            <p className="text-base text-text-2">
              Se văd primele {limit} (în ordinea numelui). Caută sau alege o categorie ca să le găsești pe celelalte.
            </p>
          ) : null}
          {total === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3">
                <p className="text-base text-text-2">
                  {filters.cauta ? `Niciun produs nu se potrivește cu „${filters.cauta}”.` : 'Niciun produs nu se potrivește.'}
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link href="/produse">Arată toate produsele</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <ProductsTable rows={rows} />
          )}
        </section>
      )}
    </>
  )
}
