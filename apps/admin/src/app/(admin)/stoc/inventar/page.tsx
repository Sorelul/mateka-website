import { can } from '@mateka/core/permissions'
import { getStockProduct, listStock, stockOptions } from '@mateka/core/services/stock'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { requireActor, serviceContext } from '@/lib/session'

import { CountForm } from '../count-form'
import { one, readStockFilters, type SearchParams } from '../read-filters'
import { StockFilters } from '../stock-filters'

export const metadata: Metadata = { title: 'Inventar' }

/**
 * „Inventar”: un produs (toate lungimile lui, ?produs=12) sau o listă aleasă cu filtrele stocului
 * (categorie, căutare, „Doar ce n-a fost numărat”).
 */
export default async function StockCountPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor()
  if (!can(actor, 'stoc', 'create')) notFound()

  const params = await searchParams
  const ctx = await serviceContext()
  const productId = one(params.produs)

  if (productId) {
    const product = await getStockProduct(ctx, productId)
    if (!product.ok) notFound()
    return (
      <>
        <PageHeader
          title="Inventar"
          description={`Scrie cât ai numărat din ${product.data.title}. Ce lași gol nu se schimbă.`}
          back={{ href: `/stoc/${product.data.productId}`, label: product.data.title }}
        />
        <CountForm items={[product.data]} backHref={`/stoc/${product.data.productId}`} />
      </>
    )
  }

  const filters = readStockFilters(params)
  const [result, options] = await Promise.all([
    listStock(ctx, { search: filters.cauta, categoryId: filters.categorie || null, view: filters.arata || null }),
    stockOptions(ctx),
  ])
  if (!result.ok || !options.ok) notFound()
  const { items, total, limit } = result.data

  return (
    <>
      <PageHeader
        title="Inventar"
        description="Alege ce numeri (o categorie, o căutare sau ce n-a fost numărat), apoi scrie cât ai găsit. Ce lași gol nu se schimbă."
        back={{ href: '/stoc', label: 'Înapoi la stoc' }}
      />
      <StockFilters initial={filters} categories={options.data.categories} />
      {total > items.length ? (
        <p className="text-base text-text-2">
          Se văd primele {limit} produse. Alege o categorie sau caută, ca să le numeri pe celelalte.
        </p>
      ) : null}
      {/* Același formular la orice filtre: ce s-a scris rămâne și pleacă la „Scrie numărătoarea”. */}
      <CountForm items={items} backHref="/stoc" />
    </>
  )
}
