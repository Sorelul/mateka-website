import { countRo } from '@mateka/core/format'
import { can } from '@mateka/core/permissions'
import { listCategories, type CategoryListItem } from '@mateka/core/services/categories'
import { ChevronRight, Folder, Plus } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { CatalogTabs } from './catalog-tabs'

export const metadata: Metadata = { title: 'Categorii' }

const meta = (category: CategoryListItem) =>
  [
    category.productCount === 0 ? 'niciun produs' : countRo(category.productCount, 'un produs', 'produse'),
    category.childCount > 0 ? countRo(category.childCount, 'o subcategorie', 'subcategorii') : null,
    `ordinea ${category.sortOrder}`,
  ]
    .filter(Boolean)
    .join(' · ')

const Row = ({ category, child }: { category: CategoryListItem; child?: boolean }) => (
  <Link
    href={`/categorii/${category.id}`}
    className="flex min-h-14 items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-paper/70 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
  >
    <span className="flex min-w-0 flex-1 flex-col">
      <span className={child ? 'text-base font-semibold' : 'text-lg font-bold'}>{category.title}</span>
      <span className="text-[15px] text-muted-foreground">{meta(category)}</span>
    </span>
    <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
  </Link>
)

export default async function CategoriesPage() {
  const actor = await requireActor()
  if (!can(actor, 'categorii', 'read')) notFound()

  const result = await listCategories(await serviceContext())
  if (!result.ok) notFound()
  const { items, total, limit } = result.data
  const canCreate = can(actor, 'categorii', 'create')
  const ids = new Set(items.map((item) => item.id))
  const roots = items.filter((item) => item.parentId === null || !ids.has(item.parentId))

  const addButton = canCreate ? (
    <Button asChild>
      <Link href="/categorii/nou">
        <Plus aria-hidden />
        Adaugă categorie
      </Link>
    </Button>
  ) : null

  return (
    <>
      <PageHeader
        title="Categorii și mărci"
        description="Cum e împărțit catalogul de pe site: categorii principale și subcategorii."
        actions={items.length === 0 ? null : addButton}
      />
      <CatalogTabs current="categorii" />

      {canCreate ? null : (
        <p className="text-base text-muted-foreground">
          Poți doar să vezi categoriile. Ca să adaugi sau să schimbi ceva, cere-i unui administrator dreptul.
        </p>
      )}

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
              <Folder aria-hidden className="size-6" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold">Încă nu e nicio categorie</h2>
              <p className="max-w-xl text-base text-text-2">
                {canCreate ? 'Adaug-o pe prima. Subcategoriile le pui sub ea.' : 'Când cineva adaugă o categorie, apare aici.'}
              </p>
            </div>
            {addButton}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="px-2 py-2 sm:px-3 sm:py-3">
            {total > items.length ? (
              <p className="px-3 py-2 text-base text-text-2">Se văd primele {limit} categorii.</p>
            ) : null}
            <ul aria-label="Categoriile" className="flex flex-col divide-y divide-line">
              {roots.map((root) => {
                const children = items.filter((item) => item.parentId === root.id)
                return (
                  <li key={root.id} className="py-1">
                    <Row category={root} />
                    {children.length > 0 ? (
                      <ul aria-label={`Subcategoriile din ${root.title}`} className="ml-4 border-l-2 border-line pl-2 sm:ml-6">
                        {children.map((child) => (
                          <li key={child.id}>
                            <Row category={child} child />
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}
    </>
  )
}
