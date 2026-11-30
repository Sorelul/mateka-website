import { countRo } from '@mateka/core/format'
import { STOCK_MOVEMENT_KINDS_LIST } from '@mateka/core/forms/stock'
import { can } from '@mateka/core/permissions'
import { getStockProduct, listStockMovements, parseDay } from '@mateka/core/services/stock'
import { X } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { MovementFilters, type MovementFilterValues } from '../movement-filters'
import { MovementsList } from '../movements-list'
import { one, type SearchParams } from '../read-filters'

export const metadata: Metadata = { title: 'Mișcări de stoc' }

const readFilters = (params: SearchParams): MovementFilterValues => {
  const fel = one(params.fel)
  return {
    produs: /^\d{1,10}$/.test(one(params.produs)) ? one(params.produs) : '',
    fel: (STOCK_MOVEMENT_KINDS_LIST as readonly string[]).includes(fel) ? fel : '',
    de: parseDay(one(params.de)) ?? '',
    pana: parseDay(one(params.pana)) ?? '',
  }
}

export default async function StockMovementsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const actor = await requireActor()
  if (!can(actor, 'stoc', 'read')) notFound()

  const params = await searchParams
  const filters = readFilters(params)
  // Pagina: mișcările mai vechi decât asta (?inainte=…), cu aceleași filtre.
  const before = /^\d{1,10}$/.test(one(params.inainte)) ? one(params.inainte) : ''
  const ctx = await serviceContext()
  const [result, product] = await Promise.all([
    listStockMovements(ctx, {
      productId: filters.produs || null,
      kind: filters.fel,
      from: filters.de,
      to: filters.pana,
      before: before || null,
    }),
    filters.produs ? getStockProduct(ctx, filters.produs) : null,
  ])
  if (!result.ok) notFound()
  const { items, total, nextBefore } = result.data
  const pageLink = (extra: Record<string, string>) => {
    const query = new URLSearchParams(Object.entries({ ...filters, ...extra }).filter(([, value]) => value)).toString()
    return `/stoc/miscari${query ? `?${query}` : ''}`
  }
  const canReverse = can(actor, 'stoc', 'delete')
  const filtered = Boolean(filters.produs || filters.fel || filters.de || filters.pana)

  return (
    <>
      <PageHeader
        title="Mișcări de stoc"
        description="Tot ce a intrat, a ieșit sau s-a numărat, cele mai noi primele. O mișcare greșită nu se șterge: se anulează."
        back={{ href: product?.ok ? `/stoc/${product.data.productId}` : '/stoc', label: product?.ok ? product.data.title : 'Înapoi la stoc' }}
      />
      {product?.ok ? (
        <div className="-mt-2 flex flex-wrap items-center gap-2">
          <span className="text-base">
            Doar <span className="font-semibold">{product.data.title}</span>
          </span>
          <Button asChild variant="ghost" size="sm">
            <Link href="/stoc/miscari">
              <X aria-hidden />
              Toate produsele
            </Link>
          </Button>
        </div>
      ) : null}
      <MovementFilters initial={filters} />
      {canReverse ? null : (
        <p className="text-base text-muted-foreground">
          Ca să anulezi o mișcare greșită, îți trebuie dreptul „Șterge” la Stoc. Cere-i unui administrator.
        </p>
      )}
      <p className="text-base text-muted-foreground" aria-live="polite">
        {countRo(total, 'O mișcare', 'mișcări')}
      </p>
      {before ? (
        <p className="text-base text-text-2">
          Se văd mișcări mai vechi.{' '}
          <Link href={pageLink({})} className="font-semibold text-primary-hover underline-offset-4 hover:underline">
            Înapoi la cele mai noi
          </Link>
        </p>
      ) : null}
      <Card>
        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-start gap-3">
              <p className="text-base text-text-2">
                {filtered ? 'Nicio mișcare nu se potrivește.' : 'Încă nu s-a scris nimic în stoc.'}
              </p>
              {filtered ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/stoc/miscari">Arată toate mișcările</Link>
                </Button>
              ) : null}
            </div>
          ) : (
            <MovementsList items={items} canReverse={canReverse} now={ctx.now.toISOString()} />
          )}
        </CardContent>
      </Card>
      {nextBefore !== null ? (
        <Button asChild variant="outline" className="w-fit">
          <Link href={pageLink({ inainte: String(nextBefore) })}>Mai vechi</Link>
        </Button>
      ) : null}
    </>
  )
}
