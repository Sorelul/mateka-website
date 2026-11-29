import { countRo, formatWhen } from '@mateka/core/format'
import { displayWebsite } from '@mateka/core/forms/brands'
import { can } from '@mateka/core/permissions'
import { brandDeleteBlocker, getBrand } from '@mateka/core/services/brands'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { HistoryList } from '@/components/history'
import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { BrandForm } from '../brand-form'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getBrand(await serviceContext(), (await params).id)
  return { title: result.ok ? result.data.name : 'Marcă' }
}

export default async function BrandPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'categorii', 'read')) notFound()

  const ctx = await serviceContext()
  const result = await getBrand(ctx, (await params).id)
  if (!result.ok) notFound()
  const brand = result.data
  const products = brand.productCount === 0 ? 'Niciun produs' : countRo(brand.productCount, 'Un produs', 'produse')

  return (
    <>
      <PageHeader
        back={{ href: '/categorii/marci', label: 'Mărci' }}
        title={brand.name}
        description={`${products} · schimbată ultima dată ${formatWhen(brand.updatedAt, ctx.now)}`}
      />
      <div className="flex flex-wrap items-start gap-5">
        <div className="min-w-0 flex-[3_1_560px]">
          <BrandForm
            mode="edit"
            brand={{
              id: brand.id,
              version: brand.version,
              name: brand.name,
              logoFileId: brand.logoFileId,
              deleteBlocked: brandDeleteBlocker(brand.productCount),
            }}
            initial={{
              name: brand.name,
              slug: brand.slug,
              website: displayWebsite(brand.website),
              description: brand.description ?? '',
              showOnHome: brand.showOnHome,
              sortOrder: String(brand.sortOrder),
            }}
            canUpdate={can(actor, 'categorii', 'update')}
            canDelete={can(actor, 'categorii', 'delete')}
          />
        </div>
        <HistoryList entity="brand" entityId={brand.id} className="min-w-0 flex-[2_1_300px]" />
      </div>
    </>
  )
}
