import { countRo, formatWhen } from '@mateka/core/format'
import { displayWebsite } from '@mateka/core/forms/suppliers'
import { can } from '@mateka/core/permissions'
import { getSupplier } from '@mateka/core/services/suppliers'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { SupplierForm } from '../supplier-form'

type Props = { params: Promise<{ id: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getSupplier(await serviceContext(), (await params).id)
  return { title: result.ok ? result.data.name : 'Furnizor' }
}

export default async function SupplierPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'furnizori', 'read')) notFound()

  const ctx = await serviceContext()
  const result = await getSupplier(ctx, (await params).id)
  if (!result.ok) notFound()
  const supplier = result.data

  const products =
    supplier.productCount === 0 ? 'Niciun produs în catalog' : `${countRo(supplier.productCount, 'Un produs', 'produse')} în catalog`

  return (
    <>
      <PageHeader
        back={{ href: '/furnizori', label: 'Furnizori' }}
        title={supplier.name}
        description={`${products} · schimbat ultima dată ${formatWhen(supplier.updatedAt, ctx.now)}`}
      />
      <SupplierForm
        // Altă versiune = formular nou, cu valorile din bază.
        key={supplier.version}
        mode="edit"
        supplierId={supplier.id}
        version={supplier.version}
        productCount={supplier.productCount}
        canUpdate={can(actor, 'furnizori', 'update')}
        canDelete={can(actor, 'furnizori', 'delete')}
        initial={{
          name: supplier.name,
          website: displayWebsite(supplier.website),
          importSource: supplier.importSource,
          contact: supplier.contact ?? '',
          notes: supplier.notes ?? '',
        }}
      />
    </>
  )
}
