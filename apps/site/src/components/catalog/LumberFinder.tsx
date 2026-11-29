'use client'

import { ArrowRight, Plus } from 'lucide-react'
import Link from 'next/link'
import { useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { track } from '@/lib/analytics'
import { countLabel, formatDecimal } from '@/lib/lumber'
import type { LumberCatalogType, LumberSection } from '@/lib/lumber-catalog'
import { cn } from '@/lib/utils'

type Row = LumberSection & { type: string; typeLabel: string }
type Filters = { type: string | null; thickness: number | null; width: number | null; length: number | null }

const EMPTY: Filters = { type: null, thickness: null, width: null, length: null }

const matches = (row: Row, filters: Filters, ignore?: keyof Filters): boolean =>
  (ignore === 'type' || filters.type === null || row.type === filters.type) &&
  (ignore === 'thickness' || filters.thickness === null || row.thicknessCm === filters.thickness) &&
  (ignore === 'width' || filters.width === null || row.widthCm === filters.width) &&
  (ignore === 'length' || filters.length === null || row.lengthsM.includes(filters.length))

const sortedUnique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b)

type Props = {
  types: LumberCatalogType[]
  /** Măcar o cherestea are „Preț afișat” (calculat pe server; aici nu ajunge niciun preț). */
  pricesShown?: boolean
}

/**
 * Cheresteaua pe dimensiuni: alegi tipul, grosimea, lățimea sau lungimea și vezi doar ce există.
 * Opțiunile care n-ar da niciun rezultat cu ce e deja ales sunt oprite.
 */
export function LumberFinder({ types, pricesShown = false }: Props) {
  const rows = useMemo<Row[]>(
    () => types.flatMap((group) => group.sections.map((section) => ({ ...section, type: group.type, typeLabel: group.label }))),
    [types],
  )
  const [filters, setFilters] = useState<Filters>(EMPTY)

  const results = rows.filter((row) => matches(row, filters))
  const isFiltered = Object.values(filters).some((value) => value !== null)

  const pick = <K extends keyof Filters>(key: K, value: Filters[K], label: string) => {
    const next = filters[key] === value ? null : value
    setFilters({ ...filters, [key]: next })
    if (next !== null) track('lumber_filter', { filter: key, value: label })
  }

  const groups: { key: keyof Filters; label: string; options: { value: string | number; label: string }[] }[] = [
    { key: 'type', label: 'Tip', options: types.map((group) => ({ value: group.type, label: group.label })) },
    {
      key: 'thickness',
      label: 'Grosime',
      options: sortedUnique(rows.map((row) => row.thicknessCm)).map((value) => ({ value, label: `${formatDecimal(value)} cm` })),
    },
    {
      key: 'width',
      label: 'Lățime',
      options: sortedUnique(rows.map((row) => row.widthCm)).map((value) => ({ value, label: `${formatDecimal(value)} cm` })),
    },
    {
      key: 'length',
      label: 'Lungime',
      options: sortedUnique(rows.flatMap((row) => row.lengthsM)).map((value) => ({ value, label: `${formatDecimal(value)} m` })),
    },
  ]

  const optionAvailable = (key: keyof Filters, value: string | number) =>
    rows.some(
      (row) =>
        matches(row, filters, key) &&
        (key === 'type'
          ? row.type === value
          : key === 'thickness'
            ? row.thicknessCm === value
            : key === 'width'
              ? row.widthCm === value
              : row.lengthsM.includes(value as number)),
    )

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4 rounded-lg bg-ink p-5 text-paper sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <p className="max-w-[38em] text-[17px] leading-relaxed">
          {pricesShown
            ? 'Cheresteaua se vinde la bucată. Unde prețul pe m³ e afișat, îl vezi la produs; pentru restul, alege dimensiunile, pune-le în listă și îți trimitem prețul.'
            : 'Cheresteaua se vinde la bucată, cu preț pe m³ după cantitate. Alege dimensiunile, pune-le în listă și îți trimitem prețul.'}
        </p>
        <Button asChild size="lg" className="shrink-0">
          <Link href="/oferta">
            Fă lista de cherestea
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </div>

      <div className="flex flex-col gap-4 rounded-lg border border-line bg-white p-4 sm:p-5">
        {groups.map((group) => (
          <div key={group.key} role="group" aria-label={group.label} className="flex items-center gap-3 sm:items-baseline sm:gap-4">
            <span className="w-[4.25rem] shrink-0 text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase sm:w-20">
              {group.label}
            </span>
            <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto py-0.5 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible [&::-webkit-scrollbar]:hidden">
              {group.options.map((option) => {
                const selected = filters[group.key] === option.value
                const available = selected || optionAvailable(group.key, option.value)
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    disabled={!available}
                    onClick={() => pick(group.key, option.value as never, option.label)}
                    className={cn(
                      'inline-flex h-10 shrink-0 items-center rounded-full border-[1.5px] px-3.5 text-[15px] font-medium whitespace-nowrap tabular-nums transition-colors',
                      selected
                        ? 'border-ink bg-ink text-white'
                        : 'border-line bg-white hover:border-ink disabled:cursor-not-allowed disabled:border-dashed disabled:text-muted-foreground/60 disabled:hover:border-line',
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2" aria-live="polite">
        <p className="text-[15px] text-muted-foreground">
          <strong className="text-foreground">{countLabel(results.length, 'dimensiune', 'dimensiuni')}</strong>
          {isFiltered ? ' cu ce ai ales' : ' în depozit'}
        </p>
        {isFiltered && (
          <button
            type="button"
            onClick={() => setFilters(EMPTY)}
            className="text-sm font-semibold underline underline-offset-2 hover:text-primary"
          >
            Arată toate
          </button>
        )}
      </div>

      <div className="flex flex-col gap-6">
        {types.map((group) => {
          const groupRows = results.filter((row) => row.type === group.type)
          if (groupRows.length === 0) return null
          return (
            <section key={group.type} aria-labelledby={`tip-${group.type}`} className="overflow-hidden rounded-lg border border-line bg-white">
              <h2 id={`tip-${group.type}`} className="display border-b border-line px-4 py-3.5 text-3xl sm:px-5">
                {group.label}
              </h2>
              <ul>
                {groupRows.map((row) => (
                  <li
                    key={row.productId}
                    className="flex flex-col gap-3 border-b border-[#ece8e0] px-4 py-3.5 last:border-b-0 sm:flex-row sm:items-center sm:gap-6 sm:px-5"
                  >
                    <Link
                      href={`/produs/${row.slug}`}
                      className="font-bold tabular-nums underline-offset-[3px] hover:underline sm:w-52 sm:shrink-0"
                    >
                      {row.typeLabel} {row.label}
                    </Link>
                    <ul aria-label="Lungimi disponibile" className="flex flex-1 flex-wrap gap-1.5">
                      {row.lengthsM.map((length) => (
                        <li
                          key={length}
                          className={cn(
                            'rounded-md border px-2 py-0.5 text-sm tabular-nums',
                            filters.length === length
                              ? 'border-ink bg-ink text-white'
                              : 'border-line bg-paper text-[#4a453f]',
                          )}
                        >
                          {formatDecimal(length)} m
                        </li>
                      ))}
                    </ul>
                    <Link
                      href={`/oferta?produs=${row.productId}`}
                      onClick={() =>
                        track('add_to_quote', {
                          item_id: row.productId,
                          item_name: `${row.typeLabel} ${row.label}`,
                          item_category: 'Cherestea',
                          source: 'cautare_cherestea',
                        })
                      }
                      className="inline-flex h-10 shrink-0 items-center gap-1.5 self-start rounded-md border-[1.5px] border-ink bg-white px-3.5 text-[15px] font-semibold hover:bg-ink hover:text-white sm:self-auto"
                    >
                      <Plus className="size-4" aria-hidden="true" />
                      Pune în listă
                      <span className="sr-only">
                        : {row.typeLabel} {row.label}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}
