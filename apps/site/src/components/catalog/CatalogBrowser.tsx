'use client'

import { Camera, Phone, Search, SlidersHorizontal, X } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { track } from '@/lib/analytics'
import { buildFacets, matchesSelection, selectionFromParams, type Facet, type Selection } from '@/lib/catalog-filters'
import type { CatalogItem } from '@/lib/catalog-items'
import { telHref } from '@/lib/contact'
import { countLabel } from '@/lib/lumber'
import { searchScore } from '@/lib/search'
import { cn } from '@/lib/utils'

import { ProductCard } from './ProductCard'

export type CatalogNavLink = { title: string; href: string; count: number; current: boolean }

type Props = {
  items: CatalogItem[]
  /** „Finisaje și amenajări”, „tot catalogul”: apare în căutare și în mesajul fără rezultate. */
  scopeLabel: string
  /** Subcategoriile (sau categoriile surori), cu numărul de produse. */
  nav?: CatalogNavLink[]
  showCategory: boolean
  /** Parametrii din adresă (?q=…&marca=…); lipsesc la randarea de pe server. */
  params?: URLSearchParams | null
  /** Unde duce „Caută în tot catalogul” când în pagina curentă nu e nimic. */
  searchAllHref?: string | null
  phone?: string | null
  /** Conținut afișat în locul rezultatelor cât timp nu se caută și nu e niciun filtru (pagina /catalog). */
  idleContent?: ReactNode
  autoFocus?: boolean
}

/** O căutare se raportează după ce omul se oprește din scris, nu la fiecare literă. */
const SEARCH_TRACK_DELAY_MS = 1200
const URL_SYNC_DELAY_MS = 700
/** Cardurile din primul ecran se încarcă imediat. */
const PRIORITY_IMAGES = 4

export function CatalogBrowser({
  items,
  scopeLabel,
  nav,
  showCategory,
  params,
  searchAllHref,
  phone,
  idleContent,
  autoFocus,
}: Props) {
  const facets = useMemo(() => buildFacets(items), [items])
  const [query, setQuery] = useState(() => params?.get('q') ?? '')
  const [selection, setSelection] = useState<Selection>(() => selectionFromParams(facets, params ?? null))
  const [filtersOpen, setFiltersOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const lastTracked = useRef('')

  const trimmed = query.trim()
  const activeFilterCount = Object.values(selection).reduce((sum, values) => sum + values.length, 0)
  const isIdle = !trimmed && activeFilterCount === 0

  const scored = useMemo(
    () => items.map((item) => ({ item, score: searchScore(item.search, trimmed) })).filter(({ score }) => score > 0),
    [items, trimmed],
  )
  const results = useMemo(() => {
    const matching = scored.filter(({ item }) => matchesSelection(item, facets, selection))
    if (trimmed) matching.sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title, 'ro'))
    return matching.map(({ item }) => item)
  }, [scored, facets, selection, trimmed])

  /** Câte produse ar rămâne bifând o valoare: căutarea + celelalte filtre, fără filtrul ei. */
  const optionCount = (facet: Facet, value: string) =>
    scored.filter(
      ({ item }) => matchesSelection(item, facets, selection, facet.id) && facet.valuesOf(item).includes(value),
    ).length

  // Adresa paginii ține căutarea și filtrele: se poate trimite ca link și „Înapoi” revine la ele.
  // Varianta randată pe server (fără parametri) nu atinge adresa, ca să nu șteargă ?q= înainte să fie citit.
  // Adresa se actualizează după o scurtă pauză în scris: GA4 numără o vizualizare la fiecare schimbare.
  const syncsUrl = params != null
  useEffect(() => {
    if (!syncsUrl) return
    const timer = window.setTimeout(() => {
      const url = new URL(window.location.href)
      if (trimmed) url.searchParams.set('q', trimmed)
      else url.searchParams.delete('q')
      for (const facet of facets) {
        const values = selection[facet.id]
        if (values?.length) url.searchParams.set(facet.param, values.join(','))
        else url.searchParams.delete(facet.param)
      }
      if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url)
    }, URL_SYNC_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [syncsUrl, trimmed, selection, facets])

  // Ce caută oamenii (și ce nu găsesc) e cea mai directă măsură a intenției.
  const resultCount = results.length
  useEffect(() => {
    if (trimmed.length < 2 || trimmed === lastTracked.current) return
    const timer = window.setTimeout(() => {
      lastTracked.current = trimmed
      track('search', { search_term: trimmed, results_count: resultCount, search_scope: scopeLabel })
    }, SEARCH_TRACK_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [trimmed, resultCount, scopeLabel])

  // Din antet, pe telefon, linkul de căutare duce la /catalog#cauta: cursorul intră direct în câmp.
  useEffect(() => {
    if (syncsUrl && (autoFocus || window.location.hash === '#cauta')) inputRef.current?.focus()
  }, [syncsUrl, autoFocus])

  const toggle = (facet: Facet, value: string) => {
    const current = selection[facet.id] ?? []
    const isOn = current.includes(value)
    const next = isOn ? current.filter((entry) => entry !== value) : [...current, value]
    setSelection({ ...selection, [facet.id]: next })
    track('catalog_filter', {
      filter: facet.label,
      value: facet.options.find((option) => option.value === value)?.label ?? value,
      active: !isOn,
    })
  }

  const clearAll = () => {
    setQuery('')
    setSelection({})
  }

  const activeChips = facets.flatMap((facet) =>
    (selection[facet.id] ?? []).map((value) => ({
      facet,
      value,
      label: facet.options.find((option) => option.value === value)?.label ?? value,
    })),
  )

  const facetList = (idPrefix: string) =>
    facets.map((facet) => (
      <fieldset key={facet.id} className="flex flex-col gap-1">
        <legend className="mb-1.5 text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
          {facet.label}
        </legend>
        {facet.options.map((option) => {
          const id = `${idPrefix}-${facet.param}-${option.value}`
          const count = optionCount(facet, option.value)
          const checked = selection[facet.id]?.includes(option.value) ?? false
          return (
            <label
              key={option.value}
              htmlFor={id}
              className={cn(
                'flex min-h-10 cursor-pointer items-center gap-2.5 rounded-md px-2 hover:bg-white',
                count === 0 && !checked && 'opacity-50',
              )}
            >
              <input
                id={id}
                type="checkbox"
                checked={checked}
                onChange={() => toggle(facet, option.value)}
                className="size-[18px] shrink-0 accent-ink"
              />
              <span className="flex-1">{option.label}</span>
              <span className="text-sm text-muted-foreground tabular-nums">{count}</span>
            </label>
          )
        })}
      </fieldset>
    ))

  const help = (
    <div className="flex flex-col gap-3 rounded-lg border border-line bg-white p-4">
      <p className="font-bold">Nu găsești ce cauți?</p>
      <p className="text-[15px] text-[#4a453f]">
        Avem mai mult decât e pe site și aducem la comandă de la furnizori. Trimite-ne lista sau sună-ne.
      </p>
      <div className="flex flex-col gap-1.5 text-[15px] font-semibold">
        <Link href="/oferta" className="inline-flex items-center gap-2 underline-offset-2 hover:underline">
          <Camera className="size-4" aria-hidden="true" />
          Trimite o poză cu lista
        </Link>
        {phone && (
          <a href={telHref(phone)} className="inline-flex items-center gap-2 underline-offset-2 hover:underline">
            <Phone className="size-4" aria-hidden="true" />
            {phone}
          </a>
        )}
      </div>
    </div>
  )

  // Coloana din stânga are rost doar cu subcategorii sau filtre; altfel pagina folosește toată lățimea.
  const hasSidebar = (nav?.length ?? 0) > 0 || facets.length > 0

  return (
    <div className={cn(hasSidebar && 'lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start lg:gap-10')}>
      {/* Coloana din stânga, doar pe ecrane mari */}
      <aside className={cn('sticky top-6 hidden flex-col gap-8', hasSidebar && 'lg:flex')}>
        {nav && nav.length > 0 && (
          <nav aria-label="Subcategorii" className="flex flex-col gap-1">
            <h2 className="mb-1.5 px-2 text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
              Categorii
            </h2>
            <ul className="flex flex-col">
              {nav.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    aria-current={link.current ? 'page' : undefined}
                    className={cn(
                      'flex min-h-10 items-center justify-between gap-3 rounded-md px-2 hover:bg-white',
                      link.current && 'bg-white font-bold',
                    )}
                  >
                    <span>{link.title}</span>
                    <span className="text-sm font-normal text-muted-foreground tabular-nums">{link.count}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        {facetList('lateral')}
        {help}
      </aside>

      <div className="flex min-w-0 flex-col gap-4">
        {/* Căutarea rămâne la îndemână când derulezi lista pe telefon. */}
        <div className="sticky top-0 z-20 -mx-4 bg-paper px-4 py-3 shadow-[0_10px_12px_-12px_rgb(28_26_23/0.35)] sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:p-0 lg:shadow-none">
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault()
              inputRef.current?.blur()
            }}
            className="relative"
          >
            <Search
              className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              id="cauta"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape' && query) {
                  event.preventDefault()
                  setQuery('')
                }
              }}
              enterKeyHint="search"
              autoComplete="off"
              aria-label={`Caută în ${scopeLabel}`}
              placeholder={`Caută în ${scopeLabel}`}
              className="h-13 w-full rounded-lg border-[1.5px] border-input bg-white pr-12 pl-12 text-[17px] placeholder:text-muted-foreground focus-visible:border-ink focus-visible:ring-[3px] focus-visible:ring-ring/30 focus-visible:outline-none [&::-webkit-search-cancel-button]:appearance-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('')
                  inputRef.current?.focus()
                }}
                aria-label="Șterge căutarea"
                className="absolute top-1/2 right-1.5 flex size-10 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-paper hover:text-ink"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
            )}
          </form>
        </div>

        {/* Subcategoriile pe telefon și tabletă: un singur rând care se derulează, nu un ecran de butoane. */}
        {nav && nav.length > 0 && (
          <nav aria-label="Subcategorii" className="-mx-4 -mt-1 sm:-mx-6 lg:hidden">
            <ul className="flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
              {nav.map((link) => (
                <li key={link.href} className="shrink-0">
                  <Link
                    href={link.href}
                    aria-current={link.current ? 'page' : undefined}
                    className={cn(
                      'inline-flex h-10 items-center gap-1.5 rounded-full border-[1.5px] px-3.5 text-[15px] font-medium whitespace-nowrap',
                      link.current ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-ink',
                    )}
                  >
                    {link.title}
                    <span className={cn('text-sm tabular-nums', link.current ? 'text-[#d9d3c7]' : 'text-muted-foreground')}>
                      {link.count}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {facets.length > 0 && (
          <div className="lg:hidden">
            <button
              type="button"
              aria-expanded={filtersOpen}
              aria-controls="filtre-telefon"
              onClick={() => setFiltersOpen((open) => !open)}
              className="inline-flex h-10 items-center gap-2 rounded-md border-[1.5px] border-line bg-white px-3.5 font-semibold hover:border-ink"
            >
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Filtre{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}
            </button>
            {filtersOpen && (
              <div id="filtre-telefon" className="mt-3 flex flex-col gap-5 rounded-lg border border-line bg-paper p-3">
                {facetList('telefon')}
              </div>
            )}
          </div>
        )}

        {isIdle && idleContent ? (
          idleContent
        ) : (
          <section aria-label="Produse" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-live="polite">
              <p className="text-[15px] text-muted-foreground">
                {trimmed ? (
                  <>
                    <strong className="text-foreground">{countLabel(results.length, 'rezultat', 'rezultate')}</strong>{' '}
                    pentru „{trimmed}”
                  </>
                ) : (
                  <strong className="text-foreground">{countLabel(results.length, 'produs', 'produse')}</strong>
                )}
              </p>
              {activeChips.map((chip) => (
                <button
                  key={`${chip.facet.id}-${chip.value}`}
                  type="button"
                  onClick={() => toggle(chip.facet, chip.value)}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-ink pr-2 pl-3 text-sm font-medium text-white hover:bg-ink-soft"
                >
                  {chip.label}
                  <X className="size-3.5" aria-hidden="true" />
                  <span className="sr-only">: scoate filtrul</span>
                </button>
              ))}
              {!isIdle && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="text-sm font-semibold underline underline-offset-2 hover:text-primary"
                >
                  Arată tot
                </button>
              )}
            </div>

            {results.length > 0 ? (
              <ul className="grid grid-cols-1 border-t border-line sm:grid-cols-2 sm:gap-4 sm:border-t-0 lg:grid-cols-3">
                {results.map((item, index) => (
                  <ProductCard
                    key={item.id}
                    item={item}
                    showCategory={showCategory}
                    priority={isIdle && index < PRIORITY_IMAGES}
                  />
                ))}
              </ul>
            ) : (
              <div className="flex flex-col items-start gap-4 rounded-lg border border-line bg-white p-6 sm:p-8">
                <h2 className="text-xl font-bold">
                  {trimmed ? `Nu am găsit „${trimmed}” în ${scopeLabel}.` : 'Niciun produs cu filtrele alese.'}
                </h2>
                <p className="max-w-[44em] text-[#4a453f]">
                  {trimmed
                    ? 'Încearcă un cuvânt mai scurt sau altă formă (de exemplu „vopsea” în loc de „vopsele lavabile albe”). Dacă tot nu e, probabil îl avem sau îl putem aduce: trimite-ne lista.'
                    : 'Scoate unul dintre filtre ca să vezi mai multe produse.'}
                </p>
                <div className="flex flex-wrap gap-x-5 gap-y-2 font-semibold">
                  {trimmed && searchAllHref && (
                    <Link
                      href={`${searchAllHref}?q=${encodeURIComponent(trimmed)}`}
                      className="underline underline-offset-2 hover:text-primary"
                    >
                      Caută în tot catalogul
                    </Link>
                  )}
                  <button type="button" onClick={clearAll} className="underline underline-offset-2 hover:text-primary">
                    Arată toate produsele
                  </button>
                  <Link href="/oferta" className="underline underline-offset-2 hover:text-primary">
                    Trimite o poză cu lista
                  </Link>
                </div>
              </div>
            )}
          </section>
        )}

        <div className={cn(hasSidebar ? 'lg:hidden' : 'max-w-xl')}>{help}</div>
      </div>
    </div>
  )
}
