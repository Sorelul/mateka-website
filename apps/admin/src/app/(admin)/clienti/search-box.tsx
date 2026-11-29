'use client'

import { Search } from 'lucide-react'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

/**
 * Căutarea din lista de clienți: pune `?cauta=` în adresă (lista se filtrează pe server, fără diacritice,
 * telefonul și după cifre) și păstrează filtrul „De verificat”. Merge și fără JavaScript, ca formular.
 */
export const CustomerSearchBox = ({ defaultValue, review }: { defaultValue: string; review: boolean }) => {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [value, setValue] = useState(defaultValue)
  const [pending, startTransition] = useTransition()

  // Adresa s-a schimbat din altă parte („Arată toți clienții”): căsuța ia textul din adresă.
  const [shown, setShown] = useState(defaultValue)
  if (defaultValue !== shown) {
    setShown(defaultValue)
    if (defaultValue !== value.trim()) setValue(defaultValue)
  }
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const timer = setTimeout(() => {
      const next = new URLSearchParams(params.toString())
      // `?q=` (de exemplu dintr-un link) devine `?cauta=`, ca să nu rămână două căutări în adresă.
      next.delete('q')
      const query = value.trim()
      if (query) next.set('cauta', query)
      else next.delete('cauta')
      const search = next.toString()
      startTransition(() => router.replace(search ? `${pathname}?${search}` : pathname))
    }, 300)
    return () => clearTimeout(timer)
    // `params` se schimbă după fiecare căutare; contează doar textul scris.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, pathname, router])

  return (
    <form role="search" action={pathname} className="w-full sm:w-auto">
      {review ? <input type="hidden" name="verifica" value="1" /> : null}
      <label className="flex min-h-12 w-full items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25 sm:w-[380px]">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="sr-only">Caută clienți</span>
        <input
          type="search"
          name="cauta"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Nume, telefon, email, firmă sau CUI"
          aria-busy={pending}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
    </form>
  )
}
