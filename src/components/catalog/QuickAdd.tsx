'use client'

import { Check, Plus } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import { track } from '@/lib/analytics'
import type { CatalogItem } from '@/lib/catalog-items'
import { addToQuoteList, useQuoteList } from '@/lib/quote-list'
import { cn } from '@/lib/utils'

const base =
  'relative z-10 inline-flex h-10 shrink-0 items-center gap-1.5 rounded-md px-3.5 text-[15px] font-semibold transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none [&_svg]:size-4'
const outline = 'border-[1.5px] border-ink bg-white text-ink hover:bg-ink hover:text-white'

/**
 * Butonul de pe cardul din listare: pune produsul în cererea de ofertă (1 bucată) fără să deschizi
 * pagina lui. După adăugare devine „În cerere”, cu link spre cerere. Cheresteaua se alege pe
 * dimensiuni, deci duce direct în lista de cherestea, cu secțiunea deja aleasă.
 */
export function QuickAdd({ item }: { item: CatalogItem }) {
  const inList = useQuoteList().some((entry) => entry.productId === item.id)
  const [justAdded, setJustAdded] = useState(false)
  const linkRef = useRef<HTMLAnchorElement>(null)

  // Butonul se transformă în link: mutăm focusul pe el, ca tastatura să nu se piardă pe pagină.
  useEffect(() => {
    if (justAdded) linkRef.current?.focus()
  }, [justAdded])

  const trackAdd = () =>
    track('add_to_quote', {
      item_id: item.id,
      item_name: item.title,
      item_category: item.categoryTitle ?? undefined,
      source: 'listare',
    })

  if (item.kind === 'lumber') {
    return (
      <Link href={`/oferta?produs=${item.id}`} onClick={trackAdd} className={cn(base, outline)}>
        <Plus aria-hidden="true" />
        Pune în listă
        <span className="sr-only">: {item.title}</span>
      </Link>
    )
  }

  if (inList) {
    return (
      <>
        <Link ref={linkRef} href="/oferta" className={cn(base, 'bg-[#e3eee5] text-success hover:bg-[#d3e5d7]')}>
          <Check aria-hidden="true" />
          În cerere
          <span className="sr-only">: {item.title}. Vezi cererea de ofertă</span>
        </Link>
        {justAdded && (
          <span role="status" className="sr-only">
            Am adăugat {item.title} în cererea de ofertă.
          </span>
        )}
      </>
    )
  }

  return (
    <button
      type="button"
      onClick={() => {
        addToQuoteList({ productId: item.id, quantity: 1, title: item.title, slug: item.slug, imageUrl: item.image?.url })
        setJustAdded(true)
        trackAdd()
      }}
      className={cn(base, outline)}
    >
      <Plus aria-hidden="true" />
      Adaugă
      <span className="sr-only"> {item.title} în cererea de ofertă</span>
    </button>
  )
}
