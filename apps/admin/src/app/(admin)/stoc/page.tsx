import { countRo } from '@mateka/core/format'
import { STOCK_VIEW_LABELS } from '@mateka/core/forms/stock'
import { can } from '@mateka/core/permissions'
import { listStock, stockOptions } from '@mateka/core/services/stock'
import { ArrowDownToLine, ArrowUpFromLine, ChevronRight, ClipboardList, History } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'

import { filtersQuery, readStockFilters, type SearchParams } from './read-filters'
import { StockFilters } from './stock-filters'
import { Chip, itemTotal, showTotal, StockRows } from './stock-ui'

export const metadata: Metadata = { title: 'Stoc' }

type Props = { searchParams: Promise<SearchParams> }

export default async function StockPage({ searchParams }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'stoc', 'read')) notFound()

  const filters = readStockFilters(await searchParams)
  const ctx = await serviceContext()
  const [result, options] = await Promise.all([
    listStock(ctx, { search: filters.cauta, categoryId: filters.categorie || null, view: filters.arata || null }),
    stockOptions(ctx),
  ])
  if (!result.ok || !options.ok) notFound()
  const { items, total, limit } = result.data
  const filtered = Boolean(filters.cauta || filters.categorie || filters.arata)
  const canWrite = can(actor, 'stoc', 'create')
  const query = filtersQuery(filters)

  return (
    <>
      <PageHeader
        title="Stoc"
        description="Ce e în depozit, pe produse și pe lungimi. Stocul nu schimbă nimic pe site."
        actions={
          canWrite ? (
            <>
              <Button asChild>
                <Link href="/stoc/intrare">
                  <ArrowDownToLine aria-hidden />
                  Intrare marfă
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/stoc/iesire">
                  <ArrowUpFromLine aria-hidden />
                  Ieșire
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={`/stoc/inventar${query ? `?${query}` : ''}`}>
                  <ClipboardList aria-hidden />
                  Inventar
                </Link>
              </Button>
            </>
          ) : null
        }
      />

      <div className="-mt-2 flex flex-wrap items-center justify-between gap-3">
        {canWrite ? (
          <p className="text-base text-muted-foreground">
            Stocul pornește necunoscut: numără o dată fiecare lungime (Inventar), apoi scrie ce intră și ce iese.
          </p>
        ) : (
          <p className="text-base text-muted-foreground">
            Poți doar să vezi stocul. Ca să scrii intrări, ieșiri sau inventar, cere-i unui administrator dreptul.
          </p>
        )}
        <Button asChild variant="ghost" size="sm">
          <Link href="/stoc/miscari">
            <History aria-hidden />
            Toate mișcările
          </Link>
        </Button>
      </div>

      <section aria-label="Stocul pe produse" className="flex flex-col gap-4">
        <StockFilters initial={filters} categories={options.data.categories} />
        <p className="text-base text-muted-foreground" aria-live="polite">
          {filtered ? countRo(total, 'Un produs găsit', 'produse găsite') : countRo(total, 'Un produs', 'produse')}
          {filters.arata ? ` · ${STOCK_VIEW_LABELS[filters.arata].replace(/^Doar /, 'doar ')}` : ''}
        </p>
        {total > items.length ? (
          <p className="text-base text-text-2">
            Se văd primele {limit} (în ordinea numelui). Caută sau alege o categorie ca să le găsești pe celelalte.
          </p>
        ) : null}

        {total === 0 ? (
          <Card>
            <CardContent className="flex flex-col items-start gap-3">
              <p className="text-base text-text-2">
                {filters.arata === 'comandat'
                  ? 'Nimic nu e sub stocul minim. Minimul se pune pe pagina fiecărui produs.'
                  : filters.cauta
                    ? `Niciun produs nu se potrivește cu „${filters.cauta}”.`
                    : 'Niciun produs nu se potrivește.'}
              </p>
              {filtered ? (
                <Button asChild variant="outline" size="sm">
                  <Link href="/stoc">Arată tot stocul</Link>
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <li key={item.productId}>
                <Card className="flex flex-col gap-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <Link
                        href={`/stoc/${item.productId}`}
                        className="inline-flex items-center gap-1 text-lg font-semibold text-ink underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
                      >
                        {item.title}
                        <ChevronRight aria-hidden className="size-5 text-muted-foreground" />
                      </Link>
                      {item.categoryLabel ? <span className="text-[15px] text-muted-foreground">{item.categoryLabel}</span> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {item.archived ? <Chip tone="muted">Scos din vânzare</Chip> : null}
                      {showTotal(item) ? (
                        <span className="text-base font-semibold tabular-nums">Total {itemTotal(item)}</span>
                      ) : null}
                    </div>
                  </div>
                  <StockRows item={item} />
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
