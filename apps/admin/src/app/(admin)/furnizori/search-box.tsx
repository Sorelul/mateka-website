'use client'

import { Search } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState, useTransition } from 'react'

/**
 * Căutarea din listă: pune `?cauta=` în adresă (lista se filtrează pe server, fără diacritice).
 * Merge și fără JavaScript, ca formular obișnuit.
 */
export const SearchBox = ({ defaultValue }: { defaultValue: string }) => {
  const router = useRouter()
  const pathname = usePathname()
  const [value, setValue] = useState(defaultValue)
  const [pending, startTransition] = useTransition()

  // Adresa s-a schimbat din altă parte (de exemplu „Arată toți furnizorii”): căsuța ia textul din adresă.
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
      const query = value.trim()
      startTransition(() => router.replace(query ? `${pathname}?cauta=${encodeURIComponent(query)}` : pathname))
    }, 300)
    return () => clearTimeout(timer)
  }, [value, pathname, router])

  return (
    <form role="search" action={pathname} className="w-full sm:w-auto">
      <label className="flex min-h-12 w-full items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25 sm:w-[340px]">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="sr-only">Caută furnizori</span>
        <input
          type="search"
          name="cauta"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Caută după nume, site sau contact"
          aria-busy={pending}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
    </form>
  )
}
