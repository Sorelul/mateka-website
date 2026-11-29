'use client'

/**
 * Căutarea și filtrele din lista de produse: totul stă în adresă (?cauta=…&categorie=…&fel=…&pe-site=…&arhivate=1),
 * iar lista se filtrează pe server, fără diacritice. Merge și fără JavaScript (formular obișnuit, cu „Arată”).
 */
import type { CategoryOption } from '@mateka/core/services/products'
import { Search } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

import { Select } from './controls'

export type ProductFilterValues = {
  cauta: string
  categorie: string
  fel: string
  peSite: string
  arhivate: boolean
}

const toQuery = (values: ProductFilterValues): string => {
  const params = new URLSearchParams()
  if (values.cauta.trim()) params.set('cauta', values.cauta.trim())
  if (values.categorie) params.set('categorie', values.categorie)
  if (values.fel) params.set('fel', values.fel)
  if (values.peSite) params.set('pe-site', values.peSite)
  if (values.arhivate) params.set('arhivate', '1')
  const query = params.toString()
  return query ? `?${query}` : ''
}

export const ProductFilters = ({ initial, categories }: { initial: ProductFilterValues; categories: CategoryOption[] }) => {
  const router = useRouter()
  const pathname = usePathname()
  const [values, setValues] = useState(initial)
  const [pending, startTransition] = useTransition()
  const first = useRef(true)

  // Adresa s-a schimbat din altă parte (de exemplu „Arată toate produsele”): filtrele o urmează.
  const initialKey = JSON.stringify(initial)
  const [shown, setShown] = useState(initialKey)
  if (initialKey !== shown) {
    setShown(initialKey)
    // Textul scris rămâne cum e (cu spațiul de la sfârșit) dacă adresa spune același lucru.
    setValues({ ...initial, cauta: values.cauta.trim() === initial.cauta ? values.cauta : initial.cauta })
  }

  const go = (next: ProductFilterValues) =>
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

  const change = (patch: Partial<ProductFilterValues>) => {
    const next = { ...values, ...patch }
    setValues(next)
    go(next)
  }

  return (
    <form role="search" action={pathname} className="flex flex-col gap-3" aria-busy={pending}>
      <label className="flex min-h-12 w-full items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25 lg:max-w-md">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="sr-only">Caută produse</span>
        <input
          type="search"
          name="cauta"
          value={values.cauta}
          onChange={(event) => setValues({ ...values, cauta: event.target.value })}
          placeholder="Caută după nume, cod, dimensiuni (5x15)"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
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
          <span className="text-[15px] font-semibold text-text-2">Fel</span>
          <Select name="fel" value={values.fel} onChange={(event) => change({ fel: event.target.value })}>
            <option value="">Cherestea și produse</option>
            <option value="cherestea">Doar cherestea</option>
            <option value="produs">Doar produse</option>
          </Select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-[15px] font-semibold text-text-2">Se vede pe site</span>
          <Select name="pe-site" value={values.peSite} onChange={(event) => change({ peSite: event.target.value })}>
            <option value="">Oricum</option>
            <option value="da">Da, se vede</option>
            <option value="nu">Nu, e ascuns</option>
          </Select>
        </label>
        <label className="flex min-h-12 cursor-pointer items-center gap-3 self-end rounded-lg px-1 text-base has-focus-visible:ring-3 has-focus-visible:ring-ring/30">
          <input
            type="checkbox"
            name="arhivate"
            value="1"
            checked={values.arhivate}
            onChange={(event) => change({ arhivate: event.target.checked })}
            className="size-5 accent-ink"
          />
          Doar cele scoase din vânzare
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
