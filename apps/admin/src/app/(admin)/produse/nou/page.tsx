import { emptyProductForm } from '@mateka/core/forms/products'
import { can } from '@mateka/core/permissions'
import { productFormOptions } from '@mateka/core/services/products'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { requireActor, serviceContext } from '@/lib/session'

import { siteOrigin } from '../site'
import { ProductEditor } from '../product-editor'

export const metadata: Metadata = { title: 'Produs nou' }

export default async function NewProductPage() {
  const actor = await requireActor()
  if (!can(actor, 'produse', 'create')) notFound()

  const options = await productFormOptions(await serviceContext())
  if (!options.ok) notFound()

  return (
    <ProductEditor
      mode="create"
      initial={emptyProductForm}
      options={options.data}
      canSave
      canDelete={false}
      siteOrigin={siteOrigin()}
    />
  )
}
