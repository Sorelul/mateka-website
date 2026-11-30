/**
 * Pagina comună pentru „Intrare marfă” și „Ieșire”: cere „Adaugă” la Stoc (altfel 404), citește ce se
 * poate alege și ce vine din adresă (?produs=12 de pe pagina unui produs, ?cerere=34 la ieșire).
 */
import { can } from '@mateka/core/permissions'
import { searchStockProducts, stockOptions } from '@mateka/core/services/stock'
import { requestLinesForStock } from '@mateka/core/services/stock-requests'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { MovementForm } from './movement-form'
import { one, type SearchParams } from './read-filters'

const INFO = {
  intrare: {
    title: 'Intrare marfă',
    description: 'Ce a venit în depozit: produsele, lungimile și cantitățile, de la cine și cu ce aviz.',
  },
  iesire: {
    title: 'Ieșire',
    description: 'Ce a plecat din depozit. Dacă pleacă pentru o cerere, alege cererea: rândurile vin completate.',
  },
} as const

export const MovementPage = async ({ mode, params }: { mode: 'intrare' | 'iesire'; params: SearchParams }) => {
  const actor = await requireActor()
  if (!can(actor, 'stoc', 'create')) notFound()

  const ctx = await serviceContext()
  const productId = one(params.produs)
  const requestId = one(params.cerere)
  const [options, products, request] = await Promise.all([
    stockOptions(ctx),
    productId ? searchStockProducts(ctx, null, { ids: [productId] }) : null,
    mode === 'iesire' && requestId && can(actor, 'cereri', 'read') ? requestLinesForStock(ctx, requestId) : null,
  ])
  if (!options.ok) notFound()
  const backHref = productId && products?.ok && products.data.length > 0 ? `/stoc/${productId}` : '/stoc'

  return (
    <>
      <PageHeader title={INFO[mode].title} description={INFO[mode].description} back={{ href: backHref, label: 'Înapoi la stoc' }} />
      <MovementForm
        mode={mode}
        initialProducts={products?.ok ? products.data : []}
        suppliers={options.data.suppliers}
        canSeeSuppliers={options.data.canSeeSuppliers}
        canSeeRequests={options.data.canSeeRequests}
        initialRequest={request?.ok ? request.data : null}
        backHref={backHref}
      />
    </>
  )
}
