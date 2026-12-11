'use client'

import { ClipboardList } from 'lucide-react'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { countLabel } from '@/lib/lumber'
import { useLumberList } from '@/lib/lumber-list'
import { useQuoteList } from '@/lib/quote-list'

export function QuoteListLink() {
  // Produsele din catalog și rândurile de cherestea (dimensiune + lungime): toate ajung în aceeași cerere.
  const count = useQuoteList().length + useLumberList().length

  return (
    <Button asChild variant="ink" size="lg">
      <Link href="/oferta" aria-label={count ? `Cerere de ofertă, ${countLabel(count, 'produs adăugat', 'produse adăugate')}` : 'Cerere de ofertă'}>
        <ClipboardList aria-hidden="true" />
        {/* Pe telefon, cu logo, căutare și numărul de produse, „Cerere de ofertă” nu mai încape pe un rând. */}
        <span>
          Cerere<span className="max-sm:hidden"> de ofertă</span>
        </span>
        {count > 0 && (
          <span className="flex h-5.5 min-w-5.5 items-center justify-center rounded-full bg-primary px-1.5 text-[13px] font-bold">
            {count}
          </span>
        )}
      </Link>
    </Button>
  )
}
