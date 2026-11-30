import Link from 'next/link'
import type { ReactNode } from 'react'

import type { CompanyFact } from './legal'

/**
 * Așezarea paginilor legale, ca la „Cerere de ofertă”: drumul (Acasă / …), titlul mare, rigla, apoi
 * cuprinsul și textul pe o coloană îngustă, ușor de citit.
 */
type LegalPageProps = {
  eyebrow: string
  title: string
  intro: ReactNode
  updatedAt: string
  sections: { id: string; title: string }[]
  children: ReactNode
}

export function LegalPage({ eyebrow, title, intro, updatedAt, sections, children }: LegalPageProps) {
  return (
    <>
      <div className="mx-auto flex max-w-7xl flex-col gap-3.5 px-4 pt-6 pb-7 sm:px-6 lg:px-8">
        <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
          <Link href="/" className="hover:underline">
            Acasă
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-foreground" aria-current="page">
            {title}
          </span>
        </nav>
        <p className="eyebrow mt-1.5 text-muted-foreground">{eyebrow}</p>
        <h1 className="display text-[clamp(2.4rem,4.6vw,4rem)] text-balance">{title}</h1>
        <div className="flex max-w-[42em] flex-col gap-2 text-lg text-pretty text-[#4a453f]">{intro}</div>
        <p className="text-[15px] text-muted-foreground">Ultima actualizare: {updatedAt}</p>
      </div>
      <div className="ruler h-3.5 bg-[length:100%_14px,100%_7px]" aria-hidden="true" />

      <div className="mx-auto flex max-w-7xl flex-wrap items-start gap-x-14 gap-y-10 px-4 pt-10 pb-20 sm:px-6 lg:px-8">
        <nav
          aria-labelledby="cuprins"
          className="flex min-w-0 flex-[1_1_240px] flex-col gap-3 rounded-lg border border-line bg-white p-5 lg:sticky lg:top-6 lg:max-w-xs"
        >
          <h2 id="cuprins" className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
            Cuprins
          </h2>
          <ol className="flex flex-col gap-2 text-base">
            {sections.map((section, index) => (
              <li key={section.id} className="flex items-baseline gap-2.5">
                <span className="min-w-5 text-[15px] font-semibold text-muted-foreground tabular-nums">{index + 1}.</span>
                <a href={`#${section.id}`} className="font-medium hover:underline">
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="flex min-w-0 max-w-[44em] flex-[999_1_560px] flex-col gap-12">{children}</div>
      </div>
    </>
  )
}

/** O secțiune: titlul (cu ancoră, pentru cuprins) și textul. Listele primesc buline. */
export function LegalSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-titlu`}
      className="flex scroll-mt-6 flex-col gap-4 text-[17px] leading-relaxed text-pretty text-[#2f2b26] [&_a]:font-semibold [&_a]:underline [&_a]:underline-offset-2 [&_ul]:flex [&_ul]:list-disc [&_ul]:flex-col [&_ul]:gap-2 [&_ul]:pl-6"
    >
      <h2 id={`${id}-titlu`} className="font-heading text-[1.75rem] leading-tight font-bold text-ink uppercase">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** Datele firmei, ca listă de definiții („CIF: RO…”). Nimic, dacă nu e completat nimic. */
export function CompanyFactsList({ facts, className }: { facts: CompanyFact[]; className?: string }) {
  if (facts.length === 0) return null
  return (
    <dl className={className ?? 'grid gap-x-6 gap-y-3 sm:grid-cols-[max-content_1fr]'}>
      {facts.map((fact) => (
        <div key={fact.label} className="contents">
          <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase sm:pt-1">{fact.label}</dt>
          <dd className="font-semibold">{fact.value}</dd>
        </div>
      ))}
    </dl>
  )
}
