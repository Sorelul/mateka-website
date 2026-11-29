import { countRo, greetingFor } from '@mateka/core/format'
import { menuBadges } from '@mateka/core/services/home'
import { ArrowRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { PageHeader } from '@/components/shell/page-header'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { visibleModules } from '@/lib/modules'
import { requireActor, serviceContext } from '@/lib/session'

export const metadata: Metadata = { title: 'Acasă' }

/** Modulele gata în adminul nou; restul au „În lucru”. Se completează pe măsură ce intră. */
const READY = new Set(['clienti', 'produse', 'categorii', 'furnizori', 'echipa', 'date-site'])

/** „A”, „A și B”, „A, B și C”. */
const joinRo = (items: string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} și ${items[items.length - 1]}`

export default async function HomePage() {
  const actor = await requireActor()
  const ctx = await serviceContext()
  const badges = await menuBadges(ctx)
  const toCall = badges.ok ? badges.data.cereri : undefined
  const firstName = actor.name.trim().split(/\s+/)[0] || actor.name
  const modules = visibleModules(actor)
  const readyLabels = modules.filter((module) => READY.has(module.id)).map((module) => module.label)

  const todo =
    toCall === undefined
      ? null
      : toCall === 0
        ? 'Nu ai pe nimeni de sunat acum.'
        : `Ai ${countRo(toCall, 'un om', 'oameni')} de sunat.`

  return (
    <>
      <PageHeader title="Acasă" description={`${greetingFor(ctx.now)}, ${firstName}.${todo ? ` ${todo}` : ''}`} />

      <Card>
        <CardHeader>
          <CardTitle>De făcut azi</CardTitle>
          <CardDescription>
            Aici vor apărea listele de lucru: pe cine suni, cui trimiți oferta, cine așteaptă răspuns. Vin odată cu
            partea de cereri.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-base text-text-2">
            Adminul nou se face pe bucăți.{' '}
            {readyLabels.length > 0 ? (
              <>
                Acum {readyLabels.length === 1 ? 'merge' : 'merg'} <strong>{joinRo(readyLabels)}</strong>;{' '}
              </>
            ) : null}
            restul le găsești în meniu, cu „În lucru” până sunt gata. Până atunci, cererile, clienții și produsele le
            lucrezi în adminul de acum, pe site.
          </p>
        </CardContent>
      </Card>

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
        <p className="text-base text-muted-foreground">
          Contul tău nu are încă acces la nicio parte din admin. Cere-i unui administrator drepturile de care ai nevoie.
        </p>
      )}
    </>
  )
}
