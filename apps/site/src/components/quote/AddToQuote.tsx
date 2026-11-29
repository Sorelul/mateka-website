'use client'

import { Check, Minus, Plus } from 'lucide-react'
import Link from 'next/link'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { addToQuoteList, useQuoteList } from '@/lib/quote-list'

type Props = {
  productId: number
  title: string
  slug: string
  imageUrl?: string | null
  unitLabel?: string | null
}

export function AddToQuote({ productId, title, slug, imageUrl, unitLabel }: Props) {
  const [quantity, setQuantity] = useState(1)
  const [justAdded, setJustAdded] = useState(false)
  const inList = useQuoteList().find((item) => item.productId === productId)

  const add = () => {
    addToQuoteList({ productId, quantity, title, slug, imageUrl })
    setJustAdded(true)
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1">
          <label htmlFor="cantitate" className="text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
            Cantitate{unitLabel ? ` (${unitLabel})` : ''}
          </label>
          <div className="flex h-14">
            <button
              type="button"
              onClick={() => setQuantity((current) => Math.max(1, current - 1))}
              aria-label="Mai puțin"
              className="flex w-12 items-center justify-center rounded-l-lg border-[1.5px] border-r-0 border-input bg-paper hover:bg-muted"
            >
              <Minus className="size-5" aria-hidden="true" />
            </button>
            <input
              id="cantitate"
              type="number"
              inputMode="numeric"
              min={1}
              value={quantity}
              onChange={(event) => setQuantity(Math.max(1, Number.parseInt(event.target.value, 10) || 1))}
              className="h-14 w-20 border-[1.5px] border-input bg-white text-center text-lg font-bold tabular-nums [appearance:textfield] focus-visible:border-ring [&::-webkit-inner-spin-button]:appearance-none"
            />
            <button
              type="button"
              onClick={() => setQuantity((current) => current + 1)}
              aria-label="Mai mult"
              className="flex w-12 items-center justify-center rounded-r-lg border-[1.5px] border-l-0 border-input bg-paper hover:bg-muted"
            >
              <Plus className="size-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <Button type="button" size="xl" onClick={add} className="flex-1">
          Adaugă în cererea de ofertă
        </Button>
      </div>
      <p aria-live="polite" className="min-h-6 text-[15px]">
        {(justAdded || inList) && (
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <Check className="size-4 text-success" aria-hidden="true" />
            <span>
              În cerere: <strong>{inList?.quantity ?? quantity}</strong>
              {unitLabel ? ` ${unitLabel}` : ''}.
            </span>
            <Link href="/oferta" className="font-semibold underline underline-offset-2">
              Vezi cererea și trimite-o
            </Link>
          </span>
        )}
      </p>
    </div>
  )
}
