import { countRo, greetingFor } from '@mateka/core/format'
import { telHref } from '@mateka/core/forms/customers'
import { REQUEST_LIST_INFO } from '@mateka/core/forms/requests'
import { can } from '@mateka/core/permissions'
import { listRequests, type RequestListItem } from '@mateka/core/services/requests'
import { Clock, Inbox, Phone, Plus, TriangleAlert } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { requireActor, serviceContext } from '@/lib/session'
import { cn } from '@/lib/utils'

import { extraText, historyText, LIST_TABS, lineSummary, listHref, parseList, whenText } from './lib'
import { RequestSearchBox } from './search-box'
import { StageChip } from './stage-chip'

export const metadata: Metadata = { title: 'Cereri' }

type Props = { searchParams: Promise<{ lista?: string | string[]; cauta?: string | string[] }> }

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)

/** Un rând din listă: cine, ce vrea, de când; „Sună” și „Deschide” mari, pentru telefon. */
const RequestRow = ({ item, list, now }: { item: RequestListItem; list: ReturnType<typeof parseList>; now: Date }) => {
  const extra = extraText(item)
  const more = item.itemCount - item.lines.length
  const unchecked = item.customerId === null || Boolean(item.customerReview)
  return (
    <li className="flex flex-wrap items-center gap-x-8 gap-y-4 rounded-xl border border-line bg-white px-5 py-5 sm:px-6">
      <div className="flex min-w-0 flex-[1_1_240px] flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/cereri/${item.id}`} className="text-lg font-bold text-ink underline-offset-4 hover:underline">
            {item.name}
          </Link>
          <StageChip stage={item.stage} />
        </div>
        {item.phone ? <span className="text-base tabular-nums text-text-2">{item.phone}</span> : null}
        <span className="text-[15px] text-muted-foreground">
          {historyText(item)}
          {item.origin === 'telefon' ? ' · primită la telefon' : ''}
        </span>
        {unchecked && item.customerId !== null ? (
          <span className="inline-flex w-fit items-center gap-1 rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-semibold text-primary-hover">
            <TriangleAlert aria-hidden className="size-4" />
            Client de verificat
          </span>
        ) : null}
      </div>

      <div className="flex min-w-0 flex-[2_1_300px] flex-col gap-1">
        <span className="text-sm font-semibold tracking-wide text-muted-foreground uppercase">Vrea</span>
        {item.needsHelp ? (
          <span className="w-fit rounded-full bg-primary px-2.5 py-0.5 text-sm font-semibold text-white">Vrea ajutor cu lista</span>
        ) : null}
        {item.lines.length === 0 && !item.needsHelp ? (
          <span className="text-base text-muted-foreground">{item.fileCount > 0 ? 'Lista e în poza trimisă' : 'Încă nimic scris'}</span>
        ) : null}
        {item.lines.map((line, index) => (
          <span key={index} className="text-base">
            {lineSummary(line)}
          </span>
        ))}
        {more > 0 ? <span className="text-[15px] text-text-2">și încă {countRo(more, 'un rând', 'rânduri')}</span> : null}
        {extra ? <span className="text-[15px] text-text-2">{extra}</span> : null}
      </div>

      <div className="flex flex-[1_1_200px] flex-col items-start gap-2.5">
        <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
          <Clock aria-hidden className="size-4" />
          {whenText(item, list, now)}
        </span>
        <div className="flex flex-wrap gap-2">
          {item.phone ? (
            <a
              href={telHref(item.phone)}
              aria-label={`Sună la ${item.name}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[10px] border border-input bg-white px-3.5 text-[15px] font-semibold text-ink hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              <Phone aria-hidden className="size-[18px]" />
              Sună
            </a>
          ) : null}
          <Link
            href={`/cereri/${item.id}`}
            className="inline-flex min-h-11 items-center rounded-[10px] bg-ink px-[18px] text-[15px] font-semibold text-white hover:bg-ink-soft focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            Deschide
          </Link>
        </div>
      </div>
    </li>
  )
}

/**
 * Cererile: listele de lucru („De sunat”, „De trimis oferta”, „Așteaptă răspuns”, „Încheiate”, „De
 * verificat”, „Toate”), cu numărul fiecăreia și căutare. Lista se alege din adresă (`?lista=`).
 */
export default async function RequestsPage({ searchParams }: Props) {
  const actor = await requireActor()
  if (!can(actor, 'cereri', 'read')) notFound()

  const params = await searchParams
  const list = parseList(params.lista)
  const search = first(params.cauta)?.trim().slice(0, 200) ?? ''

  const ctx = await serviceContext()
  const result = await listRequests(ctx, { list, search })
  if (!result.ok) notFound()
  const { items, total, limit, counts } = result.data
  const canCreate = can(actor, 'cereri', 'create')
  const firstName = actor.name.trim().split(/\s+/)[0] || actor.name
  const toCall = search ? null : counts.sunat
  const greeting = `${greetingFor(ctx.now)}, ${firstName}.${
    toCall === null ? '' : toCall === 0 ? ' Nu ai pe nimeni de sunat.' : ` Ai ${countRo(toCall, 'un om', 'oameni')} de sunat.`
  }`

  return (
    <>
      <PageHeader
        title="Cereri"
        description={greeting}
        actions={
          <>
            <RequestSearchBox defaultValue={search} list={list} />
            {canCreate ? (
              <Button asChild>
                <Link href="/cereri/nou">
                  <Plus aria-hidden />
                  Cerere primită la telefon
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {canCreate ? null : (
        <p className="-mt-2 text-base text-muted-foreground">
          Poți doar să vezi cererile. Ca să scrii o cerere primită la telefon, cere-i unui administrator dreptul „Adaugă” la
          Cereri.
        </p>
      )}

      <nav aria-label="Ce cereri vezi" className="flex flex-wrap gap-2">
        {LIST_TABS.map((tab) => {
          const active = tab === list
          return (
            <Link
              key={tab}
              href={listHref(tab, search)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'inline-flex min-h-11 items-center gap-2.5 rounded-full border px-4 text-base font-semibold focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
                active ? 'border-ink bg-ink text-white' : 'border-input bg-white text-foreground hover:bg-accent',
              )}
            >
              {REQUEST_LIST_INFO[tab].label}
              <span
                className={cn(
                  'inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-[13px]',
                  active ? 'bg-primary text-white' : 'bg-paper text-text-2',
                )}
              >
                {counts[tab]}
              </span>
            </Link>
          )
        })}
      </nav>

      <p className="-mt-1 text-base text-text-2">{REQUEST_LIST_INFO[list].hint}</p>

      {total > items.length ? (
        <p className="text-base text-text-2">
          Se văd primele {limit} din {total}. Caută după nume, telefon sau produs ca să le găsești pe celelalte.
        </p>
      ) : null}

      {items.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-4">
            <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
              <Inbox aria-hidden className="size-6" />
            </span>
            <p className="text-base text-text-2">
              {search
                ? `Nicio cerere din „${REQUEST_LIST_INFO[list].label}” nu se potrivește cu „${search}”.`
                : list === 'sunat'
                  ? 'Nu e nimeni de sunat acum. Cererile noi de pe site apar aici.'
                  : 'Nicio cerere aici acum.'}
            </p>
            {search ? (
              <Button asChild variant="outline" size="sm">
                <Link href={listHref('toate', search)}>Caută în toate cererile</Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <ul aria-label={REQUEST_LIST_INFO[list].label} className="flex flex-col gap-3">
          {items.map((item) => (
            <RequestRow key={item.id} item={item} list={list} now={ctx.now} />
          ))}
        </ul>
      )}
    </>
  )
}
