import { PRICE_UNIT_LABELS } from '@mateka/core/forms/products'
import { can } from '@mateka/core/permissions'
import { getStockProduct, listStockMovements } from '@mateka/core/services/stock'
import { ArrowDownToLine, ArrowUpFromLine, ClipboardList } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { HistoryList } from '@/components/history'
import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { MinimumField } from '../minimum-field'
import { MovementsList } from '../movements-list'
import { Chip, itemTotal, lengthLabel, showTotal, StockRows } from '../stock-ui'

type Props = { params: Promise<{ id: string }> }

const RECENT_MOVEMENTS = 20

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getStockProduct(await serviceContext(), (await params).id)
  return { title: result.ok ? `Stoc: ${result.data.title}` : 'Stoc' }
}

export default async function StockProductPage({ params }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'stoc', 'read')) notFound()

  const ctx = await serviceContext()
  const { id } = await params
  const [result, movements] = await Promise.all([
    getStockProduct(ctx, id),
    listStockMovements(ctx, { productId: id, limit: RECENT_MOVEMENTS }),
  ])
  if (!result.ok || !movements.ok) notFound()
  const item = result.data
  const canWrite = can(actor, 'stoc', 'create')
  const canSetMinimum = can(actor, 'stoc', 'update')
  const lumber = item.kind === 'lumber'

  return (
    <>
      <PageHeader
        title={item.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {item.categoryLabel ? <span>{item.categoryLabel}</span> : null}
            {item.archived ? <Chip tone="muted">Scos din vânzare</Chip> : null}
            <span>{lumber ? 'Stocul se ține pe lungimi, în bucăți.' : `Unitatea stocului: ${PRICE_UNIT_LABELS[item.unit]}.`}</span>
          </span>
        }
        back={{ href: '/stoc', label: 'Stoc' }}
        actions={
          canWrite ? (
            <>
              <Button asChild>
                <Link href={`/stoc/intrare?produs=${item.productId}`}>
                  <ArrowDownToLine aria-hidden />
                  Intrare
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/stoc/iesire?produs=${item.productId}`}>
                  <ArrowUpFromLine aria-hidden />
                  Ieșire
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/stoc/inventar?produs=${item.productId}`}>
                  <ClipboardList aria-hidden />
                  Inventar
                </Link>
              </Button>
            </>
          ) : null
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Stocul de acum</CardTitle>
          {showTotal(item) ? <p className="text-base font-semibold tabular-nums">Total {itemTotal(item)}</p> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <StockRows
            item={item}
            renderMinimum={
              canSetMinimum
                ? (row) =>
                    row.lengthArchived ? null : (
                      <MinimumField
                        productId={item.productId}
                        lengthId={row.lengthId}
                        lengthLabel={lengthLabel(row.lengthM)}
                        unit={item.unit}
                        minimum={row.minimum}
                      />
                    )
                : undefined
            }
          />
          <p className="text-[15px] text-muted-foreground">
            {canSetMinimum
              ? 'Stocul minim: sub cât nu trebuie să scadă. Când scade sub el, apare pe Acasă la „De făcut azi”. Gol = fără minim.'
              : 'Stocul minim îl pune cine are „Modifică” la Stoc.'}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ultimele mișcări</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {movements.data.items.length === 0 ? (
            <p className="text-base text-muted-foreground">
              Încă nicio mișcare. {canWrite ? 'Începe cu un inventar: numără ce e în depozit.' : ''}
            </p>
          ) : (
            <MovementsList
              items={movements.data.items}
              canReverse={can(actor, 'stoc', 'delete')}
              showProduct={false}
              now={ctx.now.toISOString()}
            />
          )}
          {movements.data.total > 0 ? (
            <Button asChild variant="outline" size="sm" className="w-fit">
              <Link href={`/stoc/miscari?produs=${item.productId}`}>
                {movements.data.total > movements.data.items.length
                  ? `Toate cele ${movements.data.total} mișcări, cu filtre`
                  : 'Mișcările produsului, cu filtre'}
              </Link>
            </Button>
          ) : null}
        </CardContent>
      </Card>

      <HistoryList entity="stock" entityId={item.productId} title="Cine a schimbat stocul minim" />
    </>
  )
}
