import { countRo, greetingFor } from '@mateka/core/format'
import type { FleetTodo } from '@mateka/core/services/fleet-home'
import { homeTodo, type RequestTodo } from '@mateka/core/services/home'
import type { StockTodo } from '@mateka/core/services/stock-home'
import { ArrowRight, Car, MailWarning, Warehouse } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/shell/page-header'
import { Alert } from '@/components/ui/alert'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { visibleModules } from '@/lib/modules'
import { requireActor, serviceContext } from '@/lib/session'
import { cn } from '@/lib/utils'

export const metadata: Metadata = { title: 'Acasă' }

/** Modulele gata în adminul nou; restul au „În lucru”. Se completează pe măsură ce intră. */
const READY = new Set(['cereri', 'clienti', 'produse', 'categorii', 'furnizori', 'stoc', 'flota', 'echipa', 'date-site'])

/** „A”, „A și B”, „A, B și C”. */
const joinRo = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} și ${items[items.length - 1]}`

/** Listele de lucru din „De făcut azi”, cu ce înseamnă fiecare. */
const todoItems = (todo: RequestTodo) => [
  {
    href: '/cereri',
    label: 'De sunat',
    count: todo.toCall,
    hint: todo.toCall === 0 ? 'Nimeni nu așteaptă un telefon.' : 'Au cerut o ofertă și încă nu i-a sunat nimeni.',
    urgent: todo.toCall > 0,
  },
  {
    href: '/cereri?lista=oferta',
    label: 'De trimis oferta',
    count: todo.toSendOffer,
    hint: 'Ați vorbit cu ei: pune prețurile și trimite oferta.',
    urgent: false,
  },
  {
    href: '/cereri?lista=asteapta',
    label: 'Așteaptă răspuns',
    count: todo.waiting,
    hint:
      todo.waitingTooLong > 0
        ? `${countRo(todo.waitingTooLong, 'Unul așteaptă', 'așteaptă')} de cel puțin ${todo.waitingTooLongDays} zile: sună-i.`
        : 'Oferte trimise, de urmărit.',
    urgent: todo.waitingTooLong > 0,
  },
  {
    href: '/cereri?lista=verificat',
    label: 'De verificat',
    count: todo.toCheck,
    hint: 'Cereri fără client sau legate nesigur de un client.',
    urgent: false,
  },
]

/** „De comandat”: ce a scăzut sub stocul minim. */
function StockAlert({ stock }: { stock: StockTodo }) {
  return (
    <section aria-labelledby="de-comandat" className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-white p-4">
      <h2 id="de-comandat" className="flex items-center gap-2 text-lg font-bold">
        <Warehouse aria-hidden className="size-5 text-primary" />
        De comandat: {countRo(stock.count, 'un produs', 'produse')} sub stocul minim
      </h2>
      <ul className="flex flex-col gap-1.5">
        {stock.items.map((item) => (
          <li key={item.href + item.label}>
            <Link href={item.href} className="flex flex-wrap items-baseline gap-x-2 text-base hover:underline">
              <span className="font-semibold">{item.label}</span>
              <span className="text-text-2">{item.text}</span>
            </Link>
          </li>
        ))}
      </ul>
      {stock.count > stock.items.length ? (
        <Link href={stock.href} className="flex items-center gap-1 self-start font-semibold text-primary-hover hover:underline">
          Vezi tot ce trebuie comandat ({stock.count}) <ArrowRight aria-hidden className="size-4" />
        </Link>
      ) : null}
    </section>
  )
}

/** Actele mașinilor care au expirat sau expiră în cel mult 30 de zile. */
function FleetAlert({ fleet }: { fleet: FleetTodo }) {
  return (
    <section aria-labelledby="acte-masini" className="flex flex-col gap-3 rounded-xl border border-primary/40 bg-white p-4">
      <h2 id="acte-masini" className="flex items-center gap-2 text-lg font-bold">
        <Car aria-hidden className="size-5 text-primary" />
        Actele mașinilor:{' '}
        {[
          fleet.expired > 0 ? countRo(fleet.expired, 'unul expirat', 'expirate') : null,
          fleet.soon > 0 ? `${countRo(fleet.soon, 'unul expiră', 'expiră')} în cel mult ${fleet.soonDays} de zile` : null,
        ]
          .filter(Boolean)
          .join(', ')}
      </h2>
      <ul className="flex flex-col gap-1.5">
        {fleet.items.slice(0, 8).map((item) => (
          <li key={`${item.vehicleId}-${item.paper}-${item.validUntil}`}>
            <Link href={item.href} className="flex flex-wrap items-baseline gap-x-2 text-base hover:underline">
              <span className="font-semibold">{item.vehicleLabel}</span>
              <span>{item.paper}</span>
              <span className={cn(item.state === 'expired' ? 'font-semibold text-destructive' : 'text-text-2')}>{item.text}</span>
            </Link>
          </li>
        ))}
      </ul>
      {fleet.count > 8 ? (
        <Link href="/masini" className="flex items-center gap-1 self-start font-semibold text-primary-hover hover:underline">
          Vezi toate mașinile <ArrowRight aria-hidden className="size-4" />
        </Link>
      ) : null}
    </section>
  )
}

export default async function HomePage() {
  const actor = await requireActor()
  const ctx = await serviceContext()
  const result = await homeTodo(ctx)
  const todo = result.ok ? result.data.requests : null
  const unsent = result.ok ? result.data.unsentEmails : null
  const stock = result.ok ? result.data.stock : null
  const fleet = result.ok ? result.data.fleet : null
  const firstName = actor.name.trim().split(/\s+/)[0] || actor.name
  const modules = visibleModules(actor)
  const readyLabels = modules.filter((module) => READY.has(module.id)).map((module) => module.label)
  const unfinished = modules.filter((module) => !READY.has(module.id)).length

  const greeting =
    todo === null
      ? null
      : todo.toCall === 0
        ? 'Nu ai pe nimeni de sunat acum.'
        : `Ai ${countRo(todo.toCall, 'un om', 'oameni')} de sunat.`

  return (
    <>
      <PageHeader title="Acasă" description={`${greetingFor(ctx.now)}, ${firstName}.${greeting ? ` ${greeting}` : ''}`} />

      {unsent && unsent.count > 0 ? (
        <Alert variant="warning">
          <MailWarning aria-hidden />
          <p>
            <strong>{countRo(unsent.count, 'Un email n-a plecat', 'emailuri n-au plecat')}</strong> de peste o jumătate de oră (anunțuri de
            cereri noi sau confirmări pentru clienți).{' '}
            {unsent.missingKey
              ? 'Motivul: lipsește cheia de email, deci emailurile nu sunt configurate pe server. Cere-i celui care se ocupă de server să o pună.'
              : 'Verifică adresele din Date de pe site; dacă nu e de la ele, cere-i celui care se ocupă de server să verifice emailurile.'}
          </p>
        </Alert>
      ) : null}

      {todo ? (
        <section aria-labelledby="de-facut" className="flex flex-col gap-3">
          <h2 id="de-facut" className="text-lg font-bold">
            De făcut azi
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {todoItems(todo).map((item) => (
              <li key={item.label}>
                <Link
                  href={item.href}
                  className={cn(
                    'flex min-h-[112px] flex-col gap-1.5 rounded-xl border bg-white p-4 transition-colors hover:border-ink/40 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
                    item.urgent ? 'border-primary/40' : 'border-line',
                  )}
                >
                  <span className="flex items-center justify-between gap-2 font-semibold">
                    {item.label}
                    <ArrowRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
                  </span>
                  <span className={cn('font-display text-[36px] leading-none font-bold tabular-nums', item.urgent && 'text-primary-hover')}>
                    {item.count}
                  </span>
                  <span className="text-[15px] text-text-2">{item.hint}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : stock || fleet ? null : (
        <Card>
          <CardHeader>
            <CardTitle>De făcut azi</CardTitle>
            <CardDescription>Listele de lucru sunt la Cereri. Ca să le vezi, îți trebuie dreptul „Vede” la Cereri.</CardDescription>
          </CardHeader>
        </Card>
      )}

      {stock && stock.count > 0 ? <StockAlert stock={stock} /> : null}
      {fleet && fleet.count > 0 ? <FleetAlert fleet={fleet} /> : null}

      {readyLabels.length > 0 && unfinished > 0 ? (
        <p className="text-base text-text-2">
          Adminul nou se face pe bucăți. Acum {readyLabels.length === 1 ? 'merge' : 'merg'} <strong>{joinRo(readyLabels)}</strong>; restul
          le găsești în meniu, cu „În lucru” până sunt gata.
        </p>
      ) : null}

      {modules.length > 0 ? (
        <section aria-labelledby="module" className="flex flex-col gap-3">
          <h2 id="module" className="text-lg font-bold">
            Unde poți lucra
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((module) => (
              <li key={module.id}>
                <Link
                  href={module.href}
                  className="flex min-h-[88px] items-start gap-3 rounded-xl border border-line bg-white p-4 transition-colors hover:border-ink/40 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
                >
                  <module.icon aria-hidden className="mt-0.5 size-5 shrink-0 text-primary" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex items-center gap-2 font-semibold">
                      {module.label}
                      {READY.has(module.id) ? null : (
                        <span className="rounded-full bg-paper px-2 py-0.5 text-[13px] font-semibold text-muted-foreground">
                          În lucru
                        </span>
                      )}
                    </span>
                    <span className="text-[15px] text-muted-foreground">{module.description}</span>
                  </span>
                  <ArrowRight aria-hidden className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <Card>
          <CardContent>
            <p className="text-base text-muted-foreground">
              Contul tău nu are încă acces la nicio parte din admin. Cere-i unui administrator drepturile de care ai nevoie.
            </p>
          </CardContent>
        </Card>
      )}
    </>
  )
}
