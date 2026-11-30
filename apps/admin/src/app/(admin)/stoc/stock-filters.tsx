'use client'

/**
 * Căutarea și filtrele stocului: totul stă în adresă (?cauta=…&categorie=…&arata=comandat), iar lista se
 * filtrează pe server, fără diacritice. Merge și fără JavaScript (formular obișnuit, cu „Arată”).
 * Folosit în listă și la „Inventar” (aceleași filtre aleg ce se numără).
 */
import { STOCK_VIEW_LABELS, STOCK_VIEWS } from '@mateka/core/forms/stock'
import { Search } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

import { Select } from './stock-ui'

import type { StockFilterValues } from './read-filters'

const toQuery = (values: StockFilterValues): string => {
  const params = new URLSearchParams()
  if (values.cauta.trim()) params.set('cauta', values.cauta.trim())
  if (values.categorie) params.set('categorie', values.categorie)
  if (values.arata) params.set('arata', values.arata)
  const query = params.toString()
  return query ? `?${query}` : ''
}

export const StockFilters = ({
  initial,
  categories,
}: {
  initial: StockFilterValues
  categories: { id: number; label: string }[]
}) => {
  const router = useRouter()
  const pathname = usePathname()
  const [values, setValues] = useState(initial)
  const [pending, startTransition] = useTransition()
  const first = useRef(true)

  // Adresa s-a schimbat din altă parte (de exemplu „Arată tot stocul”): filtrele o urmează.
  const initialKey = JSON.stringify(initial)
  const [shown, setShown] = useState(initialKey)
  if (initialKey !== shown) {
    setShown(initialKey)
    setValues({ ...initial, cauta: values.cauta.trim() === initial.cauta ? values.cauta : initial.cauta })
  }

  const go = (next: StockFilterValues) =>
    startTransition(() => router.replace(`${pathname}${toQuery(next)}`, { scroll: false }))

  // Căutarea pleacă după ce omul se oprește din scris; listele de alegere, imediat.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const timer = setTimeout(() => go(values), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.cauta])

  const change = (patch: Partial<StockFilterValues>) => {
    const next = { ...values, ...patch }
    setValues(next)
    go(next)
  }

  return (
    <form role="search" action={pathname} className="flex flex-col gap-3" aria-busy={pending}>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold text-text-2">Caută</span>
          <span className="flex min-h-12 w-full items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
            <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            <input
              type="search"
              name="cauta"
              value={values.cauta}
              onChange={(event) => setValues({ ...values, cauta: event.target.value })}
              placeholder="Nume, cod, dimensiuni (5x15)"
              className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
            />
          </span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold text-text-2">Categoria</span>
          <Select name="categorie" value={values.categorie} onChange={(event) => change({ categorie: event.target.value })}>
            <option value="">Toate categoriile</option>
            {categories.map((category) => (
              <option key={category.id} value={String(category.id)}>
                {category.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold text-text-2">Arată</span>
          <Select name="arata" value={values.arata} onChange={(event) => change({ arata: event.target.value as StockFilterValues['arata'] })}>
            {(['', ...STOCK_VIEWS] as const).map((view) => (
              <option key={view} value={view}>
                {STOCK_VIEW_LABELS[view]}
              </option>
            ))}
          </Select>
        </label>
      </div>
      <noscript>
        <button type="submit" className="h-11 rounded-lg border border-input bg-white px-4 font-semibold">
          Arată
        </button>
      </noscript>
    </form>
  )
}
