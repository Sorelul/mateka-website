'use client'

/**
 * Filtrele mișcărilor: felul și perioada (zile din București). Produsul vine din adresă (?produs=12, de pe
 * pagina produsului). Totul stă în adresă; merge și fără JavaScript (formular obișnuit, cu „Arată”).
 */
import { STOCK_KIND_LABELS, STOCK_MOVEMENT_KINDS_LIST } from '@mateka/core/forms/stock'
import { usePathname, useRouter } from 'next/navigation'
import { useId, useState, useTransition } from 'react'

import { Input } from '@/components/ui/input'

import { Select } from './stock-ui'

export type MovementFilterValues = { produs: string; fel: string; de: string; pana: string }

const toQuery = (values: MovementFilterValues): string => {
  const params = new URLSearchParams(Object.entries(values).filter(([, value]) => value))
  const query = params.toString()
  return query ? `?${query}` : ''
}

export const MovementFilters = ({ initial }: { initial: MovementFilterValues }) => {
  const router = useRouter()
  const pathname = usePathname()
  const id = useId()
  const [values, setValues] = useState(initial)
  const [pending, startTransition] = useTransition()

  const initialKey = JSON.stringify(initial)
  const [shown, setShown] = useState(initialKey)
  if (initialKey !== shown) {
    setShown(initialKey)
    setValues(initial)
  }

  const change = (patch: Partial<MovementFilterValues>) => {
    const next = { ...values, ...patch }
    setValues(next)
    startTransition(() => router.replace(`${pathname}${toQuery(next)}`, { scroll: false }))
  }

  return (
    <form role="search" action={pathname} className="grid gap-3 sm:grid-cols-3" aria-busy={pending}>
      {values.produs ? <input type="hidden" name="produs" value={values.produs} /> : null}
      <label className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold text-text-2">Ce fel</span>
        <Select name="fel" value={values.fel} onChange={(event) => change({ fel: event.target.value })}>
          <option value="">Toate</option>
          {STOCK_MOVEMENT_KINDS_LIST.map((kind) => (
            <option key={kind} value={kind}>
              {STOCK_KIND_LABELS[kind]}
            </option>
          ))}
        </Select>
      </label>
      <label htmlFor={`${id}-de`} className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold text-text-2">De la ziua</span>
        <Input id={`${id}-de`} type="date" name="de" value={values.de} onChange={(event) => change({ de: event.target.value })} />
      </label>
      <label htmlFor={`${id}-pana`} className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold text-text-2">Până la ziua</span>
        <Input id={`${id}-pana`} type="date" name="pana" value={values.pana} onChange={(event) => change({ pana: event.target.value })} />
      </label>
      <noscript>
        <button type="submit" className="h-11 rounded-lg border border-input bg-white px-4 font-semibold">
          Arată
        </button>
      </noscript>
    </form>
  )
}
