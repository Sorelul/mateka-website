import { countRo, formatWhen } from '@mateka/core/format'
import { can } from '@mateka/core/permissions'
import { lockedSlugReason } from '@mateka/core/forms/categories'
import { categoryDeleteBlocker, getCategory, listCategories } from '@mateka/core/services/categories'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { HistoryList } from '@/components/history'
import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { CategoryForm } from '../category-form'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getCategory(await serviceContext(), (await params).id)
  return { title: result.ok ? result.data.title : 'Categorie' }
}

export default async function CategoryPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'categorii', 'read')) notFound()

  const ctx = await serviceContext()
  const [result, list] = await Promise.all([getCategory(ctx, (await params).id), listCategories(ctx)])
  if (!result.ok || !list.ok) notFound()
  const category = result.data
  const parentSlug = list.data.items.find((item) => item.id === category.parentId)?.slug ?? null
  const parents = list.data.items
    .filter((item) => item.parentId === null && item.id !== category.id)
    .map(({ id, title }) => ({ id, title }))

  const products =
    category.productCount === 0 ? 'Niciun produs' : countRo(category.productCount, 'Un produs', 'produse')

  return (
    <>
      <PageHeader
        back={{ href: '/categorii', label: 'Categorii' }}
        title={category.title}
        description={`${category.parentTitle ? `Sub „${category.parentTitle}” · ` : ''}${products} · schimbată ultima dată ${formatWhen(category.updatedAt, ctx.now)}`}
      />
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[3_1_560px]">
          <CategoryForm
            mode="edit"
            parents={parents}
            category={{
              id: category.id,
              version: category.version,
              title: category.title,
              imageFileId: category.imageFileId,
              imageAlt: category.imageAlt,
              childCount: category.childCount,
              deleteBlocked: categoryDeleteBlocker(category.productCount, category.childCount),
              path: parentSlug ? `/catalog/${parentSlug}/${category.slug}` : `/catalog/${category.slug}`,
              slugLocked: lockedSlugReason(category.slug),
            }}
            initial={{
              title: category.title,
              slug: category.slug,
              parentId: category.parentId ? String(category.parentId) : '',
              sortOrder: String(category.sortOrder),
              description: category.description ?? '',
              metaTitle: category.metaTitle ?? '',
              metaDescription: category.metaDescription ?? '',
            }}
            canUpdate={can(actor, 'categorii', 'update')}
            canDelete={can(actor, 'categorii', 'delete')}
          />
        </div>
        <HistoryList entity="category" entityId={category.id} className="min-w-0 flex-[2_1_300px]" />
      </div>
    </>
  )
}
