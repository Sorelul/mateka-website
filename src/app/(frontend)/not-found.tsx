import { ArrowRight, Search } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { TrackPageProblem } from '@/components/site/TrackPageProblem'
import { Button } from '@/components/ui/button'
import { telHref } from '@/lib/contact'
import { getPhones, getSiteSettings, getTopCategories } from '@/lib/site'

export const metadata: Metadata = { title: 'Pagina nu există' }

/**
 * Pagina 404: cine ajunge aici vine de obicei de pe un link vechi sau din Google. Îi dăm căutarea,
 * categoriile și telefonul, iar adresa stricată se raportează în statistici (`page_not_found`).
 */
export default async function NotFound() {
  const [settings, categories] = await Promise.all([getSiteSettings(), getTopCategories()])
  const phone = getPhones(settings)[0]

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 pt-10 pb-24 sm:px-6 sm:pt-16">
      <TrackPageProblem event="page_not_found" />
      <header className="flex flex-col gap-4">
        <h1 className="display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.95]">Pagina asta nu există</h1>
        <p className="max-w-[36em] text-lg text-[#4a453f]">
          Poate venea de pe site-ul vechi sau adresa are o greșeală. Caută produsul sau alege o categorie.
        </p>
      </header>

      <form action="/catalog" method="get" role="search" className="flex flex-col gap-2.5 sm:flex-row">
        <div className="relative flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            name="q"
            aria-label="Caută în catalog"
            placeholder="Caută: BCA, pavele, vopsea, scândură 2,5x15…"
            enterKeyHint="search"
            className="h-14 w-full rounded-lg border-[1.5px] border-input bg-white pr-4 pl-12 text-[17px] placeholder:text-muted-foreground focus-visible:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30 focus-visible:outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
        </div>
        <Button type="submit" size="xl" variant="ink">
          Caută
        </Button>
      </form>

      {categories.length > 0 && (
        <nav aria-label="Categorii">
          <ul className="grid gap-2 sm:grid-cols-2">
            {categories.map((category) => (
              <li key={category.id}>
                <Link
                  href={`/catalog/${category.slug}`}
                  className="group flex min-h-14 items-center justify-between gap-4 rounded-lg border border-line bg-white px-4 font-semibold transition-colors hover:border-ink"
                >
                  {category.title}
                  <ArrowRight
                    className="size-5 shrink-0 transition-transform duration-200 group-hover:translate-x-1"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}

      <p className="text-[17px] text-[#4a453f]">
        Nu găsești?{' '}
        {phone && (
          <>
            Sună-ne la{' '}
            <a href={telHref(phone)} className="font-semibold text-foreground underline underline-offset-2">
              {phone}
            </a>{' '}
            sau{' '}
          </>
        )}
        <Link href="/oferta" className="font-semibold text-foreground underline underline-offset-2">
          trimite-ne lista
        </Link>
        .
      </p>
    </div>
  )
}
