import { countRo } from '@mateka/core/format'
import { can } from '@mateka/core/permissions'
import { listCustomers } from '@mateka/core/services/customers'
import { Plus, Users } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { requireActor, serviceContext } from '@/lib/session'

import { CustomersTable } from './customers-table'
import { CustomerSearchBox } from './search-box'

export const metadata: Metadata = { title: 'Clienți' }

type Props = { searchParams: Promise<{ cauta?: string | string[]; q?: string | string[]; verifica?: string | string[] }> }

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

export default async function CustomersPage({ searchParams }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'clienti', 'read')) notFound()

  const params = await searchParams
  // `?q=` merge și el (linkuri scrise de mână, căutarea din alte locuri); în adresă rămâne `?cauta=`.
  const search = (first(params.cauta) ?? first(params.q))?.trim().slice(0, 200) ?? ''
  // „De verificat” vine din cereri: fără drept la cereri, filtrul nu există (nici în adresă).
  const seesRequests = can(actor, 'cereri', 'read')
  const review = seesRequests && first(params.verifica) === '1'

  const ctx = await serviceContext()
  const result = await listCustomers(ctx, { search, review })
  if (!result.ok) notFound()
  const { items: rows, total, limit, reviewTotal } = result.data
  const canCreate = can(actor, 'clienti', 'create')
  const empty = total === 0 && !search && !review
  const truncated = total > rows.length

  const addButton = canCreate ? (
    <Button asChild>
      <Link href="/clienti/nou">
        <Plus aria-hidden />
        Adaugă client
      </Link>
    </Button>
  ) : null

  const filterHref = (withReview: boolean) => {
    const next = new URLSearchParams()
    if (search) next.set('cauta', search)
    if (withReview) next.set('verifica', '1')
    const query = next.toString()
    return query ? `/clienti?${query}` : '/clienti'
  }

  const tab = (label: string, active: boolean, href: string) => (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'inline-flex min-h-11 items-center rounded-full border px-4 text-[15px] font-semibold focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
        active ? 'border-ink bg-ink text-white' : 'border-input bg-white text-foreground hover:bg-accent',
      )}
    >
      {label}
    </Link>
  )

  return (
    <>
      <PageHeader
        title="Clienți"
        description="Cine ne-a cerut ceva: telefoanele, notele, fișierele și cererile fiecăruia. Același telefon înseamnă același client."
        actions={empty ? null : addButton}
      />

      {canCreate ? null : (
        <p className="-mt-2 text-base text-muted-foreground">
          Poți doar să vezi clienții. Ca să adaugi sau să schimbi ceva, cere-i unui administrator dreptul.
        </p>
      )}

      {empty ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
              <Users aria-hidden className="size-6" />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-xl font-bold">Încă nu e niciun client</h2>
              <p className="max-w-xl text-base text-text-2">
                Clienții apar singuri din cererile de pe site și de la telefon.
                {canCreate ? ' Poți adăuga și tu unul, de exemplu un meseriaș care vine des.' : ''}
              </p>
            </div>
            {addButton}
          </CardContent>
        </Card>
      ) : (
        <section aria-label="Lista clienților" className="flex flex-col gap-4">
          {seesRequests ? (
            <nav aria-label="Ce clienți arată lista" className="flex flex-wrap gap-2">
              {tab('Toți', !review, filterHref(false))}
              {tab(
                reviewTotal ? `De verificat (${reviewTotal})` : 'De verificat',
                review,
                filterHref(true),
              )}
            </nav>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CustomerSearchBox defaultValue={search} review={review} />
            <p className="text-base text-muted-foreground" aria-live="polite">
              {search || review ? countRo(total, 'Un client găsit', 'clienți găsiți') : countRo(total, 'Un client', 'clienți')}
            </p>
          </div>
          {review ? (
            <p className="text-base text-text-2">
              Clienți cu cereri legate nesigur (același telefon la doi clienți, doar după email). Deschide clientul și
              verifică cererile marcate; dacă e o dublură, unește-i.
            </p>
          ) : null}
          {truncated ? (
            <p className="text-base text-text-2">
              Se văd primii {limit} ({seesRequests ? 'cei cu cereri sau schimbări recente' : 'cei schimbați de curând'}). Caută după nume, telefon sau email ca să-i găsești pe
              ceilalți.
            </p>
          ) : null}
          {total === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-start gap-3">
                <p className="text-base text-text-2">
                  {review && !search
                    ? 'Nicio cerere nu așteaptă verificarea clientului. Totul e legat sigur.'
                    : `Niciun client nu se potrivește cu „${search}”.`}
                </p>
                <Button asChild variant="outline" size="sm">
                  <Link href="/clienti">Arată toți clienții</Link>
                </Button>
              </CardContent>
            </Card>
          ) : (
            <CustomersTable rows={rows} now={ctx.now.toISOString()} seesRequests={seesRequests} />
          )}
        </section>
      )}
    </>
  )
}
