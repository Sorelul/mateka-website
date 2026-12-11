'use client'

import { ArrowRight, ChevronDown, Minus, Plus, SlidersHorizontal, Trash2, X } from 'lucide-react'
import Link from 'next/link'
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react'

import { lineVolumeM3, roundVolume } from '@mateka/core/forms/requests-math'

import { Button, buttonVariants } from '@/components/ui/button'
import { track } from '@/lib/analytics'
import { countLabel, formatDecimal, formatVolume, type LumberType } from '@/lib/lumber'
import type { LumberCatalogType, LumberSection } from '@/lib/lumber-catalog'
import { MAX_LUMBER_PIECES, replaceLumberList, setLumberQuantity, useLumberList } from '@/lib/lumber-list'
import { cn } from '@/lib/utils'

type Row = LumberSection & { type: LumberType; typeLabel: string }

/** Filtrele stau în adresa paginii (?grosime=5&lungime=4), ca să nu se piardă la „Înapoi”. */
const FILTER_PARAMS = { thickness: 'grosime', width: 'latime', length: 'lungime' } as const
type FilterKey = keyof typeof FILTER_PARAMS
type Filters = Record<FilterKey, number | null>
const FILTER_KEYS = Object.keys(FILTER_PARAMS) as FilterKey[]
const FILTER_LABELS: Record<FilterKey, string> = { thickness: 'Grosime', width: 'Lățime', length: 'Lungime' }
const URL_CHANGE_EVENT = 'mateka:filtre-cherestea'

const subscribeToUrl = (onChange: () => void) => {
  window.addEventListener('popstate', onChange)
  window.addEventListener(URL_CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener('popstate', onChange)
    window.removeEventListener(URL_CHANGE_EVENT, onChange)
  }
}
const readSearch = () => window.location.search
const readServerSearch = () => ''

const readFilter = (params: URLSearchParams, key: FilterKey): number | null => {
  const raw = params.get(FILTER_PARAMS[key])
  const value = raw === null ? Number.NaN : Number(raw.replace(',', '.'))
  return Number.isFinite(value) && value > 0 ? value : null
}

const writeFilters = (filters: Filters) => {
  const url = new URL(window.location.href)
  for (const key of FILTER_KEYS) {
    const value = filters[key]
    if (value === null) url.searchParams.delete(FILTER_PARAMS[key])
    else url.searchParams.set(FILTER_PARAMS[key], String(value))
  }
  // Cu history.state păstrat, Next nu-și mai sincronizează routerul pentru schimbarea asta (filtrele le
  // citim direct din adresă, mai sus), iar intrarea din istoric rămâne a lui.
  window.history.replaceState(window.history.state, '', url)
  window.dispatchEvent(new Event(URL_CHANGE_EVENT))
}

const matches = (row: Row, filters: Filters, ignore?: FilterKey): boolean =>
  (ignore === 'thickness' || filters.thickness === null || row.thicknessCm === filters.thickness) &&
  (ignore === 'width' || filters.width === null || row.widthCm === filters.width) &&
  (ignore === 'length' || filters.length === null || row.lengthsM.includes(filters.length))

const sortedUnique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)

const lineKey = (productId: number, lengthM: number) => `${productId}:${lengthM}`

const parsePieces = (value: string): number => {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(parsed, MAX_LUMBER_PIECES) : 0
}

const volumeOf = (row: Row, lengthM: number, quantity: number): number =>
  lineVolumeM3({ kind: 'lumber', thicknessCm: row.thicknessCm, widthCm: row.widthCm, lengthM, quantity }) ?? 0

type Props = {
  types: LumberCatalogType[]
  /** Ce vine după listă („Nu găsești dimensiunea?”), randat pe server. */
  after?: ReactNode
}

/**
 * Cheresteaua pe dimensiuni, gândită întâi pentru telefon: tipurile sunt file fixe sus, fiecare rând
 * arată dimensiunea și lungimile din depozit, iar lungimea e chiar butonul: o apeși, scrii câte bucăți și
 * rândul intră în lista din browser (lib/lumber-list), pe care o găsești completată în cererea de ofertă.
 */
export function LumberFinder({ types, after }: Props) {
  const rows = useMemo<Row[]>(
    () => types.flatMap((group) => group.sections.map((section) => ({ ...section, type: group.type, typeLabel: group.label }))),
    [types],
  )
  const rowsById = useMemo(() => new Map(rows.map((row) => [row.productId, row])), [rows])
  const typeLengths = useMemo(
    () => new Map(types.map((group) => [group.type, sortedUnique(group.sections.flatMap((section) => section.lengthsM))])),
    [types],
  )

  const groups = useMemo(
    () =>
      [
        { key: 'thickness', values: sortedUnique(rows.map((row) => row.thicknessCm)), unit: 'cm' },
        { key: 'width', values: sortedUnique(rows.map((row) => row.widthCm)), unit: 'cm' },
        { key: 'length', values: sortedUnique(rows.flatMap((row) => row.lengthsM)), unit: 'm' },
      ] satisfies { key: FilterKey; values: number[]; unit: string }[],
    [rows],
  )

  // Doar valorile care există pe site; o adresă cu ?grosime=7 (dimensiune scoasă între timp) e ignorată.
  const search = useSyncExternalStore(subscribeToUrl, readSearch, readServerSearch)
  const filters = useMemo<Filters>(() => {
    const params = new URLSearchParams(search)
    const next = { thickness: null, width: null, length: null } as Filters
    for (const group of groups) {
      const value = readFilter(params, group.key)
      next[group.key] = value !== null && group.values.includes(value) ? value : null
    }
    return next
  }, [search, groups])

  const results = rows.filter((row) => matches(row, filters))
  const activeFilters = FILTER_KEYS.filter((key) => filters[key] !== null)
  const isFiltered = activeFilters.length > 0

  // Un filtru nou poate ascunde rândul cu editorul deschis: îl închidem, ca să nu reapară singur mai târziu.
  const pick = (key: FilterKey, value: number) => {
    const next = filters[key] === value ? null : value
    dismissEditor()
    writeFilters({ ...filters, [key]: next })
    if (next !== null) track('lumber_filter', { filter: key, value: `${formatDecimal(value)}` })
  }
  const clearFilter = (key: FilterKey) => {
    dismissEditor()
    writeFilters({ ...filters, [key]: null })
  }
  const clearAll = () => {
    dismissEditor()
    writeFilters({ thickness: null, width: null, length: null })
  }

  const optionAvailable = (key: FilterKey, value: number) =>
    rows.some(
      (row) =>
        matches(row, filters, key) &&
        (key === 'thickness' ? row.thicknessCm === value : key === 'width' ? row.widthCm === value : row.lengthsM.includes(value)),
    )

  const [filtersOpen, setFiltersOpen] = useState(false)

  // Lista din browser, doar cu rândurile care există încă pe site.
  const stored = useLumberList()
  const listLines = useMemo(
    () =>
      stored.flatMap((line) => {
        const row = rowsById.get(line.productId)
        if (!row || !row.lengthsM.includes(line.lengthM)) return []
        return [{ ...line, row, volume: volumeOf(row, line.lengthM, line.quantity) }]
      }),
    [stored, rowsById],
  )
  // Rândurile scoase între timp de pe site (produs ascuns, lungime ștearsă) dispar și din listă, și din antet.
  useEffect(() => {
    if (stored.length === listLines.length) return
    replaceLumberList(listLines.map(({ productId, lengthM, quantity }) => ({ productId, lengthM, quantity })))
  }, [stored.length, listLines])
  const quantities = new Map(listLines.map((line) => [lineKey(line.productId, line.lengthM), line.quantity]))
  const totalPieces = listLines.reduce((sum, line) => sum + line.quantity, 0)
  const totalVolume = roundVolume(listLines.reduce((sum, line) => sum + line.volume, 0))

  // Editorul de bucăți: unul singur deschis, sub rândul lui. `typing`: cursorul e în el (tastatura e sus).
  const [editing, setEditing] = useState<{ productId: number; lengthM: number } | null>(null)
  const [draft, setDraft] = useState('')
  const [typing, setTyping] = useState(false)
  const editingRow = editing ? results.find((row) => row.productId === editing.productId) : undefined

  const lengthButtonId = (productId: number, lengthM: number) => `lungime-${productId}-${String(lengthM).replace('.', '-')}`

  const commitPieces = (row: Row, lengthM: number, pieces: number) => {
    const before = quantities.get(lineKey(row.productId, lengthM)) ?? 0
    setLumberQuantity(row.productId, lengthM, pieces)
    if (before === 0 && pieces > 0) {
      track('add_to_quote', {
        item_id: row.productId,
        item_name: `${row.typeLabel} ${row.label}, ${formatDecimal(lengthM)} m`,
        item_category: 'Cherestea',
        source: 'cautare_cherestea',
      })
    }
  }

  /** Închide editorul fără să mute focusul; un câmp lăsat gol scoate rândul din listă abia acum. */
  const dismissEditor = () => {
    if (!editing) return
    const row = rowsById.get(editing.productId)
    if (row && parsePieces(draft) === 0) setLumberQuantity(row.productId, editing.lengthM, 0)
    setEditing(null)
    setTyping(false)
  }

  /** Închide editorul și duce focusul înapoi pe butonul lungimii. */
  const closeEditor = () => {
    if (!editing) return
    const buttonId = lengthButtonId(editing.productId, editing.lengthM)
    dismissEditor()
    document.getElementById(buttonId)?.focus()
  }

  const toggleEditor = (row: Row, lengthM: number) => {
    if (editing && editing.productId === row.productId && editing.lengthM === lengthM) {
      closeEditor()
      return
    }
    dismissEditor()
    const quantity = quantities.get(lineKey(row.productId, lengthM)) ?? 0
    setEditing({ productId: row.productId, lengthM })
    setDraft(quantity ? String(quantity) : '')
  }

  // Scris: doar cifre, cel mult maximul; un câmp golit ca să scrii alt număr nu scoate încă rândul.
  const typePieces = (row: Row, lengthM: number, value: string) => {
    const digits = value.replace(/\D/g, '')
    const next = digits ? String(Math.min(Number(digits), MAX_LUMBER_PIECES)) : ''
    setDraft(next)
    if (next) commitPieces(row, lengthM, Number(next))
  }

  const stepPieces = (row: Row, lengthM: number, pieces: number) => {
    setDraft(pieces ? String(pieces) : '')
    commitPieces(row, lengthM, pieces)
  }

  const removeLine = (productId: number, lengthM: number) => {
    if (editing?.productId === productId && editing.lengthM === lengthM) {
      setEditing(null)
      setTyping(false)
    }
    setLumberQuantity(productId, lengthM, 0)
  }

  /** Fila de tip: sare la secțiune fără să adauge pași în „Înapoi” și duce acolo și focusul. */
  const jumpToType = (event: MouseEvent<HTMLAnchorElement>, type: string) => {
    const section = document.getElementById(`tip-${type}`)
    if (!section) return
    event.preventDefault()
    section.scrollIntoView()
    section.focus({ preventScroll: true })
  }

  // File de tip care se marchează după poziția în pagină.
  const tabsRef = useRef<HTMLElement>(null)
  const typeKeys = types.map((group) => group.type).join(',')
  const [activeType, setActiveType] = useState<string | null>(null)
  useEffect(() => {
    const keys = typeKeys.split(',')
    let frame = 0
    const update = () => {
      frame = 0
      const line = (tabsRef.current?.getBoundingClientRect().bottom ?? 0) + 16
      let current: string | null = null
      for (const key of keys) {
        const section = document.getElementById(`tip-${key}`)
        if (section && section.getBoundingClientRect().top <= line) current = key
      }
      setActiveType(current)
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    schedule()
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [typeKeys, search])

  // Bara „Lista ta” de jos acoperă finalul paginii: îi facem loc cât timp se vede (doar pe telefon, vezi styles.css).
  const hasList = listLines.length > 0
  useEffect(() => {
    if (!hasList) return
    document.body.dataset.listaCherestea = ''
    return () => {
      delete document.body.dataset.listaCherestea
    }
  }, [hasList])

  const typeCounts = new Map(types.map((group) => [group.type, results.filter((row) => row.type === group.type).length]))

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start lg:gap-10 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-4">
        {/* File de tip: rămân sus cât derulezi lista */}
        <nav
          ref={tabsRef}
          aria-label="Tipuri de cherestea"
          className="sticky top-0 z-20 -mx-4 border-b border-line bg-paper/95 px-4 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
        >
          <ul
            className="grid sm:flex sm:gap-2"
            style={{ gridTemplateColumns: `repeat(${types.length}, minmax(0, 1fr))` }}
          >
            {types.map((group) => {
              const count = typeCounts.get(group.type) ?? 0
              const tabClass =
                'flex h-12 items-center justify-center gap-1 border-b-[3px] px-1 text-[15px] font-semibold whitespace-nowrap max-[380px]:text-sm sm:px-3.5'
              return (
                <li key={group.type}>
                  {count > 0 ? (
                    <a
                      href={`#tip-${group.type}`}
                      onClick={(event) => jumpToType(event, group.type)}
                      aria-current={activeType === group.type ? 'location' : undefined}
                      className={cn(
                        tabClass,
                        activeType === group.type ? 'border-ink' : 'border-transparent hover:border-line active:border-ink',
                      )}
                    >
                      {group.label}
                      <span className="text-[13px] font-medium text-muted-foreground tabular-nums">{count}</span>
                    </a>
                  ) : (
                    <span className={cn(tabClass, 'border-transparent text-muted-foreground line-through')}>
                      {group.label}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </nav>

        {/* Butonul care deschide filtrele, câte dimensiuni se văd și ce filtre sunt puse */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="filtre-cherestea"
            onClick={() => setFiltersOpen((open) => !open)}
            className="inline-flex h-11 items-center gap-2 rounded-md border-[1.5px] border-ink bg-white px-3.5 text-[15px] font-semibold hover:bg-ink hover:text-white active:bg-ink active:text-white"
          >
            <SlidersHorizontal className="size-4.5" aria-hidden="true" />
            Filtrează
            {isFiltered && (
              <span className="flex size-5.5 items-center justify-center rounded-full bg-primary text-[13px] font-bold text-white">
                {activeFilters.length}
              </span>
            )}
            <ChevronDown className={cn('size-4.5 transition-transform', filtersOpen && 'rotate-180')} aria-hidden="true" />
          </button>
          <p className="text-[15px] text-muted-foreground" aria-live="polite">
            <strong className="text-foreground">{countLabel(results.length, 'dimensiune', 'dimensiuni')}</strong>
            {isFiltered ? ' cu ce ai ales' : ' în depozit'}
          </p>
          {isFiltered && (
            <div className="flex basis-full flex-wrap gap-2">
              {activeFilters.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => clearFilter(key)}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ink pr-3 pl-3.5 text-[15px] font-semibold text-white tabular-nums active:bg-ink-soft"
                >
                  {FILTER_LABELS[key]} {formatDecimal(filters[key] ?? 0)} {key === 'length' ? 'm' : 'cm'}
                  <X className="size-4" aria-hidden="true" />
                  <span className="sr-only">: scoate filtrul</span>
                </button>
              ))}
              <button
                type="button"
                onClick={clearAll}
                className="inline-flex h-11 items-center rounded-full px-3 text-[15px] font-semibold underline underline-offset-4 active:bg-muted"
              >
                Arată toate
              </button>
            </div>
          )}
        </div>

        <div
          id="filtre-cherestea"
          className={cn('flex-col gap-4 rounded-lg border border-line bg-white p-4 sm:p-5', filtersOpen ? 'flex' : 'hidden')}
        >
          {groups.map((group) => (
            <div
              key={group.key}
              role="group"
              aria-labelledby={`filtru-${group.key}`}
              className="flex flex-col gap-2 sm:flex-row sm:items-baseline sm:gap-4"
            >
              <span
                id={`filtru-${group.key}`}
                className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase sm:w-20 sm:shrink-0"
              >
                {FILTER_LABELS[group.key]}
              </span>
              <div className="flex flex-wrap gap-2">
                {group.values.map((value) => {
                  const selected = filters[group.key] === value
                  const available = selected || optionAvailable(group.key, value)
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={selected}
                      disabled={!available}
                      onClick={() => pick(group.key, value)}
                      className={cn(
                        'inline-flex h-11 min-w-14 items-center justify-center rounded-full border-[1.5px] px-3.5 text-[15px] font-semibold whitespace-nowrap tabular-nums transition-colors',
                        selected
                          ? 'border-ink bg-ink text-white'
                          : 'border-ink/35 bg-white hover:border-ink active:bg-ink active:text-white disabled:cursor-not-allowed disabled:border-dashed disabled:border-input disabled:font-normal disabled:text-muted-foreground disabled:line-through disabled:hover:border-input',
                      )}
                    >
                      {formatDecimal(value)} {group.unit}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-col gap-5">
          {types.map((group) => {
            const groupRows = results.filter((row) => row.type === group.type)
            if (groupRows.length === 0) return null
            return (
              <section
                key={group.type}
                id={`tip-${group.type}`}
                tabIndex={-1}
                aria-labelledby={`titlu-${group.type}`}
                className="scroll-mt-16 overflow-hidden rounded-lg border border-line bg-white outline-none"
              >
                <h2
                  id={`titlu-${group.type}`}
                  className="display flex items-baseline justify-between gap-3 border-b border-line px-4 py-3 text-[28px] sm:px-5"
                >
                  {group.label}
                  <span className="font-sans text-sm font-medium tracking-normal text-muted-foreground normal-case">
                    {countLabel(groupRows.length, 'dimensiune', 'dimensiuni')}
                  </span>
                </h2>
                <ul>
                  {groupRows.map((row) => (
                    <li key={row.productId} className="border-b border-[#ece8e0] px-4 py-3 last:border-b-0 sm:px-5">
                      {/* Dimensiunea și lungimile pe un rând când încap; altfel lungimile trec dedesubt, toate odată. */}
                      <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
                        <div className="flex w-[7.5rem] shrink-0 flex-col gap-1 sm:w-40">
                          <Link
                            href={`/produs/${row.slug}`}
                            className="-my-2 py-2 font-heading text-[26px] leading-none font-bold whitespace-nowrap tabular-nums underline decoration-ink/25 decoration-1 underline-offset-[5px] hover:decoration-ink hover:decoration-2"
                          >
                            <span className="sr-only">{row.typeLabel} </span>
                            {formatDecimal(row.thicknessCm)} × {formatDecimal(row.widthCm)}
                            <span className="ml-1 font-sans text-base font-semibold text-muted-foreground">cm</span>
                          </Link>
                          {row.priceText && <span className="text-[15px] font-semibold tabular-nums">{row.priceText}</span>}
                        </div>
                        <div
                          role="group"
                          aria-label={`Lungimi: ${row.typeLabel} ${row.label}`}
                          className="flex flex-wrap gap-1.5 sm:gap-2"
                        >
                          {(typeLengths.get(group.type) ?? row.lengthsM).map((lengthM) => {
                            // Pe ecrane late, fiecare lungime are coloana ei (4 m sub 4 m); pe telefon, doar ce există.
                            if (!row.lengthsM.includes(lengthM)) {
                              return <span key={lengthM} aria-hidden="true" className="hidden sm:invisible sm:block sm:h-11 sm:w-[5.75rem]" />
                            }
                            const quantity = quantities.get(lineKey(row.productId, lengthM)) ?? 0
                            const open = editing?.productId === row.productId && editing.lengthM === lengthM
                            const highlighted = filters.length === lengthM
                            return (
                              <button
                                key={lengthM}
                                id={lengthButtonId(row.productId, lengthM)}
                                type="button"
                                aria-expanded={open}
                                aria-controls={open ? `bucati-${row.productId}` : undefined}
                                onClick={() => toggleEditor(row, lengthM)}
                                className={cn(
                                  'inline-flex h-11 min-w-[4.25rem] items-center justify-center gap-1 rounded-md border-[1.5px] px-3 text-[15px] font-semibold whitespace-nowrap tabular-nums transition-colors sm:min-w-[5.75rem]',
                                  quantity > 0
                                    ? 'border-ink bg-ink text-white hover:bg-ink-soft'
                                    : cn(
                                        'hover:border-ink active:bg-ink active:text-white',
                                        highlighted ? 'border-ink bg-paper' : 'border-ink/35 bg-white',
                                      ),
                                  open && 'ring-2 ring-primary ring-offset-2',
                                )}
                              >
                                {quantity > 0 ? null : <Plus className="size-3.5" aria-hidden="true" />}
                                {formatDecimal(lengthM)} m
                                {quantity > 0 && <span className="font-medium text-white/80">· {quantity}</span>}
                                <span className="sr-only">
                                  {quantity > 0 ? `, ${countLabel(quantity, 'bucată', 'bucăți')} în listă` : ', pune în listă'}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                      {editing && editingRow?.productId === row.productId && (
                        <PiecesEditor
                          key={lineKey(row.productId, editing.lengthM)}
                          row={row}
                          lengthM={editing.lengthM}
                          draft={draft}
                          onType={(value) => typePieces(row, editing.lengthM, value)}
                          onStep={(pieces) => stepPieces(row, editing.lengthM, pieces)}
                          onRemove={() => {
                            stepPieces(row, editing.lengthM, 0)
                            closeEditor()
                          }}
                          onClose={closeEditor}
                          onTyping={setTyping}
                        />
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            )
          })}
          {after}
        </div>
      </div>

      {/* Pe ecrane mari, lista stă alături, mereu la vedere */}
      <aside aria-labelledby="lista-ta" className="hidden lg:sticky lg:top-6 lg:block">
        <div className="overflow-hidden rounded-lg border border-line bg-white">
          <h2 id="lista-ta" className="display border-b border-line px-5 py-3.5 text-[28px]">
            Lista ta
          </h2>
          {listLines.length === 0 ? (
            <p className="px-5 py-5 text-[15px] text-muted-foreground">
              Apasă pe lungimea care‑ți trebuie și scrie câte bucăți. Volumul se calculează pe loc, iar prețul ți-l
              trimitem noi.
            </p>
          ) : (
            <>
              <ul className="max-h-[45vh] overflow-y-auto">
                {listLines.map((line) => (
                  <li
                    key={lineKey(line.productId, line.lengthM)}
                    className="flex items-center gap-2 border-b border-[#ece8e0] py-2.5 pr-2 pl-5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold tabular-nums">
                        {line.row.typeLabel} {line.row.label}
                      </span>
                      <span className="block text-sm text-muted-foreground tabular-nums">
                        {formatDecimal(line.lengthM)} m · {countLabel(line.quantity, 'bucată', 'bucăți')} ·{' '}
                        {formatVolume(line.volume)}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeLine(line.productId, line.lengthM)}
                      className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-4.5" aria-hidden="true" />
                      <span className="sr-only">
                        Scoate din listă: {line.row.typeLabel} {line.row.label}, {formatDecimal(line.lengthM)} m
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="flex items-baseline justify-between gap-3 bg-ink px-5 py-3.5 text-paper" aria-live="polite">
                <span className="text-sm text-ink-muted">
                  {countLabel(listLines.length, 'dimensiune', 'dimensiuni')} · {countLabel(totalPieces, 'bucată', 'bucăți')}
                </span>
                <span className="font-heading text-3xl leading-none font-bold tabular-nums">{formatVolume(totalVolume)}</span>
              </div>
              <div className="p-4">
                <Button asChild size="lg" className="w-full">
                  <Link href="/oferta">
                    Cere prețul
                    <ArrowRight aria-hidden="true" />
                  </Link>
                </Button>
              </div>
            </>
          )}
        </div>
      </aside>

      {/* Pe telefon, lista e o bară jos, toată o legătură spre cerere; dispare cât scrii bucățile (tastatura e sus) */}
      {hasList && !(editingRow && typing) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[#3a3631] bg-ink text-paper shadow-[0_-8px_24px_rgb(28_26_23/0.25)] lg:hidden">
          <Link
            href="/oferta"
            className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 pt-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] active:bg-ink-soft sm:px-6"
          >
            <span className="min-w-0">
              <span className="block font-heading text-xl leading-tight font-bold uppercase">Lista ta</span>
              <span className="block truncate text-sm text-ink-muted tabular-nums">
                <span className="sr-only">{countLabel(listLines.length, 'dimensiune', 'dimensiuni')}, </span>
                {totalPieces} buc. · {formatVolume(totalVolume)}
              </span>
            </span>
            <span className={cn(buttonVariants({ size: 'lg' }), 'shrink-0')}>
              Cere prețul
              <ArrowRight aria-hidden="true" />
            </span>
          </Link>
        </div>
      )}
    </div>
  )
}

type EditorProps = {
  row: Row
  lengthM: number
  draft: string
  onType: (value: string) => void
  onStep: (pieces: number) => void
  onRemove: () => void
  onClose: () => void
  /** Cursorul a intrat în editor sau a ieșit din el (pe telefon: tastatura e sus sau nu). */
  onTyping: (typing: boolean) => void
}

/** Câte bucăți dintr-o dimensiune și lungime: se scrie în listă pe loc, fără alt buton de confirmare. */
function PiecesEditor({ row, lengthM, draft, onType, onStep, onRemove, onClose, onTyping }: EditorProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const pieces = parsePieces(draft)
  const volume = volumeOf(row, lengthM, pieces)
  const inputId = `bucati-input-${row.productId}`

  // Deschis cu o apăsare: cursorul e direct în câmp, ca tastatura numerică să apară imediat.
  useEffect(() => {
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [])

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' || event.key === 'Enter') {
      event.preventDefault()
      onClose()
    }
  }

  return (
    <div
      id={`bucati-${row.productId}`}
      role="group"
      aria-labelledby={`${inputId}-eticheta`}
      onFocus={() => onTyping(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onTyping(false)
      }}
      className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2.5 rounded-md bg-paper p-3"
    >
      <label id={`${inputId}-eticheta`} htmlFor={inputId} className="basis-full text-[15px] font-semibold">
        Câte bucăți de {row.typeLabel.toLowerCase()} {row.label}, lungi de {formatDecimal(lengthM)}&nbsp;m?
      </label>
      <div className="flex h-12">
        <button
          type="button"
          onClick={() => onStep(Math.max(0, pieces - 1))}
          disabled={pieces === 0}
          aria-label="O bucată mai puțin"
          className="flex w-12 shrink-0 items-center justify-center rounded-l-lg border-[1.5px] border-r-0 border-input bg-white active:bg-muted disabled:text-muted-foreground/50"
        >
          <Minus className="size-5" aria-hidden="true" />
        </button>
        {/* Text, nu „number”: o literă scăpată („e”, „-”) nu golește câmpul și nu scoate rândul din listă. */}
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete="off"
          enterKeyHint="done"
          placeholder="ex. 20"
          value={draft}
          onChange={(event) => onType(event.target.value)}
          onKeyDown={onKeyDown}
          className="h-12 w-20 min-w-0 border-[1.5px] border-input bg-white px-1 text-center text-lg font-bold tabular-nums placeholder:text-base placeholder:font-normal focus-visible:border-ring"
        />
        <button
          type="button"
          onClick={() => onStep(Math.min(MAX_LUMBER_PIECES, pieces + 1))}
          aria-label="O bucată în plus"
          className="flex w-12 shrink-0 items-center justify-center rounded-r-lg border-[1.5px] border-l-0 border-input bg-white active:bg-muted"
        >
          <Plus className="size-5" aria-hidden="true" />
        </button>
      </div>
      <output htmlFor={inputId} className="font-heading text-xl font-bold whitespace-nowrap tabular-nums">
        {pieces > 0 ? formatVolume(volume) : '— m³'}
      </output>
      <div className="ml-auto flex gap-2">
        {pieces > 0 && (
          <Button type="button" variant="ghost" onClick={onRemove} className="text-muted-foreground">
            <Trash2 aria-hidden="true" />
            Scoate
          </Button>
        )}
        <Button type="button" variant="ink" onClick={onClose}>
          Gata
        </Button>
      </div>
    </div>
  )
}
