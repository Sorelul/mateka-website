import { productToForm } from '@mateka/core/forms/products'
import { can } from '@mateka/core/permissions'
import { getProduct, productFormOptions } from '@mateka/core/services/products'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { HistoryList } from '@/components/history'
import { requireActor, serviceContext } from '@/lib/session'

import { ProductEditor } from '../product-editor'
import { siteOrigin } from '../site'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getProduct(await serviceContext(), (await params).id)
  return { title: result.ok ? result.data.title : 'Produs' }
}

export default async function ProductPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'produse', 'read')) notFound()

  const ctx = await serviceContext()
  const [result, options] = await Promise.all([getProduct(ctx, (await params).id), productFormOptions(ctx)])
  if (!result.ok || !options.ok) notFound()
  const product = result.data

  return (
    <ProductEditor
      mode="edit"
      product={{
        id: product.id,
        version: product.version,
        title: product.title,
        slug: product.slug,
        published: product.published,
        archived: product.archivedAt !== null,
        categoryLabel: product.categoryLabel,
        requestCount: product.requestCount,
        images: product.images,
        redirects: product.redirects,
      }}
      initial={productToForm(product)}
      options={options.data}
      canSave={can(actor, 'produse', 'update')}
      canDelete={can(actor, 'produse', 'delete')}
      siteOrigin={siteOrigin()}
      history={<HistoryList entity="product" entityId={product.id} />}
    />
  )
}
