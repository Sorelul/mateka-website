'use client'

/**
 * Mișcările de stoc: cine, când, ce (intrare, ieșire, inventar, anulare), cât, cu avizul, cererea și nota.
 * „Anulează” (cu „Șterge” la Stoc) scrie mișcarea inversă, după o întrebare care spune ce se schimbă.
 */
import { formatWhen } from '@mateka/core/format'
import { formatLength } from '@mateka/core/forms/products'
import { endSentence, formatSignedQuantity, formatStockQuantity, type StockMovementKind } from '@mateka/core/forms/stock'
import type { StockMovementItem } from '@mateka/core/services/stock'
import { Undo2 } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

import { reverseMovementAction } from './actions'
import { KindChip } from './stock-ui'

/** „Întoarce intrarea …”. */
const ARTICULATED: Record<StockMovementKind, string> = {
  intrare: 'intrarea',
  iesire: 'ieșirea',
  inventar: 'numărătoarea',
  anulare: 'anularea',
}

const placeOf = (item: StockMovementItem) =>
  item.lengthM === null ? item.productTitle : `${item.productTitle} · ${formatLength(item.lengthM)}`

/** „intrarea de 20 buc.”, „numărătoarea (+3 buc.)” — pentru întrebarea de la anulare. */
const describe = (item: StockMovementItem) => {
  const amount = formatStockQuantity(Math.abs(item.quantity), item.unit)
  if (item.kind === 'intrare') return `intrarea de ${amount}`
  if (item.kind === 'iesire') return `ieșirea de ${amount}`
  return `numărătoarea (${formatSignedQuantity(item.quantity, item.unit)} față de ce scria)`
}

/** Ce se întâmplă cu stocul după anulare. */
const effect = (item: StockMovementItem) => {
  const amount = formatStockQuantity(Math.abs(item.quantity), item.unit)
  return endSentence(item.quantity > 0 ? `Stocul scade cu ${amount}` : `Stocul crește cu ${amount}`)
}

const ReverseButton = ({ item, now }: { item: StockMovementItem; now: Date }) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(false)
  const id = useId()

  const reverse = async () => {
    setPending(true)
    try {
      const result = await reverseMovementAction({ movementId: item.id, note })
      if (!result.ok) {
        toast.error(result.error.message)
        setOpen(false)
        return
      }
      toast.success(`Am anulat ${describe(item)} la ${placeOf(item)}.`)
      setOpen(false)
      router.refresh()
    } catch {
      toast.error('Nu am putut anula. Verifică legătura la internet și încearcă din nou.')
    } finally {
      setPending(false)
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
        <Undo2 aria-hidden />
        Anulează
      </Button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Anulezi {describe(item)}?</AlertDialogTitle>
          <AlertDialogDescription>
            {placeOf(item)}, {formatWhen(item.createdAt, now)}. {effect(item)} Se scrie o mișcare inversă; cea greșită rămâne
            în listă, marcată „anulată”.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor={id}>
            De ce <span className="font-normal text-muted-foreground">(dacă vrei)</span>
          </Label>
          <Input id={id} value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} placeholder="De exemplu „Scris de două ori”" />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Renunță</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault()
              void reverse()
            }}
          >
            {pending ? 'Anulez…' : 'Da, anulează'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export const MovementsList = ({
  items,
  canReverse,
  showProduct = true,
  now: nowText,
}: {
  items: StockMovementItem[]
  canReverse: boolean
  /** Pe pagina unui produs, numele lui nu se mai repetă. */
  showProduct?: boolean
  /** Momentul paginii, ca text (același pe server și în browser). */
  now: string
}) => {
  const now = new Date(nowText)
  return (
    <ul className="flex flex-col divide-y divide-line">
      {items.map((item) => (
        <li key={item.id} className={cn('flex flex-col gap-1.5 py-3 first:pt-0 last:pb-0', item.reversed && 'opacity-75')}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <KindChip kind={item.kind} />
            <span className={cn('text-base font-semibold tabular-nums', item.reversed && 'line-through')}>
              {formatSignedQuantity(item.quantity, item.unit)}
            </span>
            {showProduct ? (
              <Link
                href={`/stoc/${item.productId}`}
                className="text-base font-semibold text-ink underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                {placeOf(item)}
              </Link>
            ) : item.lengthM !== null ? (
              <span className="text-base font-semibold">{formatLength(item.lengthM)}</span>
            ) : null}
            {item.reversed ? (
              <span className="text-[15px] text-muted-foreground">
                Anulată de {item.reversed.byName}, {formatWhen(item.reversed.at, now)}
              </span>
            ) : null}
            {canReverse && item.reversible ? <span className="ml-auto"><ReverseButton item={item} now={now} /></span> : null}
          </div>
          {canReverse && item.reverseBlocked ? (
            <p className="text-[15px] text-muted-foreground">Nu se mai anulează. {item.reverseBlocked}</p>
          ) : null}
          <div className="flex flex-col gap-0.5 text-[15px] text-text-2">
            <span>
              {item.createdByName} · <time dateTime={item.createdAt.toISOString()}>{formatWhen(item.createdAt, now)}</time>
            </span>
            {item.kind === 'inventar' && item.countedQuantity !== null ? (
              <span>S-a numărat: {formatStockQuantity(item.countedQuantity, item.unit)}</span>
            ) : null}
            {item.reverses ? (
              <span>
                Întoarce {ARTICULATED[item.reverses.kind]} ({formatSignedQuantity(item.reverses.quantity, item.unit)}) din{' '}
                {formatWhen(item.reverses.createdAt, now)}.
              </span>
            ) : null}
            {item.supplierName ? <span>De la {item.supplierName}</span> : null}
            {item.request ? (
              <span>
                Pentru{' '}
                <Link href={`/cereri/${item.request.id}`} className="text-primary-hover underline-offset-4 hover:underline">
                  cererea #{item.request.id} · {item.request.name}
                </Link>
              </span>
            ) : null}
            {item.reference ? <span>Aviz / factură: {item.reference}</span> : null}
            {item.note ? <span className="whitespace-pre-line">„{item.note}”</span> : null}
          </div>
        </li>
      ))}
    </ul>
  )
}
