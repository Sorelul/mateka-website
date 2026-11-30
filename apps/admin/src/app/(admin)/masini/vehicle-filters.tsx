'use client'

/**
 * Căutarea din lista de mașini și bifa „Și cele scoase din folosință”: totul stă în adresă
 * (?cauta=…&scoase=1), iar lista se filtrează pe server. Merge și fără JavaScript (formular obișnuit).
 */
import { Search } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

export type VehicleFilterValues = { cauta: string; scoase: boolean }

const toQuery = (values: VehicleFilterValues): string => {
  const params = new URLSearchParams()
  if (values.cauta.trim()) params.set('cauta', values.cauta.trim())
  if (values.scoase) params.set('scoase', '1')
  const query = params.toString()
  return query ? `?${query}` : ''
}

export const VehicleFilters = ({ initial }: { initial: VehicleFilterValues }) => {
  const router = useRouter()
  const pathname = usePathname()
  const [values, setValues] = useState(initial)
  const [pending, startTransition] = useTransition()
  const first = useRef(true)

  // Adresa s-a schimbat din altă parte (de exemplu „Arată toate mașinile”): filtrele o urmează.
  const initialKey = JSON.stringify(initial)
  const [shown, setShown] = useState(initialKey)
  if (initialKey !== shown) {
    setShown(initialKey)
    setValues({ ...initial, cauta: values.cauta.trim() === initial.cauta ? values.cauta : initial.cauta })
  }

  const go = (next: VehicleFilterValues) =>
    startTransition(() => router.replace(`${pathname}${toQuery(next)}`, { scroll: false }))

  // Căutarea pleacă după ce omul se oprește din scris; bifa, imediat.
  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const timer = setTimeout(() => go(values), 300)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [values.cauta])

  return (
    <form
      role="search"
      action={pathname}
      aria-busy={pending}
      className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-5"
    >
      <label className="flex min-h-12 w-full items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25 sm:w-[360px]">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="sr-only">Caută mașini</span>
        <input
          type="search"
          name="cauta"
          value={values.cauta}
          onChange={(event) => setValues({ ...values, cauta: event.target.value })}
          placeholder="Caută după număr, nume sau marcă"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
      <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-1 text-base has-focus-visible:ring-3 has-focus-visible:ring-ring/30">
        <input
          type="checkbox"
          name="scoase"
          value="1"
          checked={values.scoase}
          onChange={(event) => {
            const next = { ...values, scoase: event.target.checked }
            setValues(next)
            go(next)
          }}
          className="size-5 accent-ink"
        />
        Și cele scoase din folosință
      </label>
      <noscript>
        <button type="submit" className="h-11 rounded-lg border border-input bg-white px-4 font-semibold">
          Arată
        </button>
      </noscript>
    </form>
  )
}
