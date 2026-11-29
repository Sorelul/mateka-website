import { countRo } from '@mateka/core/format'
import { displayWebsite } from '@mateka/core/forms/brands'
import { can } from '@mateka/core/permissions'
import { listBrands } from '@mateka/core/services/brands'
import { ChevronRight, Plus, Tag } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { CatalogTabs } from '../catalog-tabs'

export const metadata: Metadata = { title: 'Mărci' }

export default async function BrandsPage() {
  const actor = await requireActor()
  if (!can(actor, 'categorii', 'read')) notFound()

  const result = await listBrands(await serviceContext())
  if (!result.ok) notFound()
  const { items, total, limit } = result.data
  const canCreate = can(actor, 'categorii', 'create')

  const addButton = canCreate ? (
    <Button asChild>
      <Link href="/categorii/marci/nou">
        <Plus aria-hidden />
        Adaugă marcă
      </Link>
    </Button>
  ) : null

  return (
    <>
      <PageHeader
        title="Categorii și mărci"
        description="Mărcile de pe site, cu sigla lor. Cele bifate apar pe prima pagină."
        actions={items.length === 0 ? null : addButton}
      />
      <CatalogTabs current="marci" />

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
              <Tag aria-hidden className="size-6" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold">Încă nu e nicio marcă</h2>
              <p className="max-w-xl text-base text-text-2">
                {canCreate ? 'Adaug-o pe prima: numele și sigla.' : 'Când cineva adaugă o marcă, apare aici.'}
              </p>
            </div>
            {addButton}
          </CardContent>
        </Card>
      ) : (
        <>
          {total > items.length ? <p className="text-base text-text-2">Se văd primele {limit} mărci.</p> : null}
          <ul aria-label="Mărcile" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {items.map((brand) => (
              <li key={brand.id}>
                <Link
                  href={`/categorii/marci/${brand.id}`}
                  className="flex min-h-20 items-center gap-3 rounded-xl border border-line bg-white p-3.5 hover:bg-paper/50 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
                >
                  <span className="inline-flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-white text-muted-foreground">
                    {brand.logoFileId ? (
                      // Pozele vin prin /poze/[id] (doar pentru colegi în cont): fără next/image.
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={`/poze/${brand.logoFileId}`} alt="" loading="lazy" className="size-full object-contain" />
                    ) : (
                      <Tag aria-hidden className="size-5" />
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-lg font-semibold">{brand.name}</span>
                    <span className="text-[15px] text-text-2">
                      {brand.productCount === 0 ? 'Niciun produs' : countRo(brand.productCount, 'Un produs', 'produse')}
                      {brand.showOnHome ? ' · pe prima pagină' : ''}
                    </span>
                    {brand.website ? (
                      <span className="truncate text-sm text-muted-foreground">{displayWebsite(brand.website)}</span>
                    ) : null}
                  </span>
                  <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  )
}
