'use client'

/**
 * Stocul minim al unui loc (produs, lungime), schimbat pe loc: scrii cifra și „Salvează”; gol = fără minim.
 * Trimite versiunea minimului văzut, ca două schimbări în aceeași clipă să nu se calce.
 */
import { quantityInput, quantityInputMode, STOCK_UNIT_LABELS } from '@mateka/core/forms/stock'
import type { PriceUnit } from '@mateka/db/values'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

import { setMinimumAction } from './actions'

export const MinimumField = ({
  productId,
  lengthId,
  lengthLabel,
  unit,
  minimum,
}: {
  productId: number
  lengthId: number | null
  /** „4 m”, pentru eticheta citită de cititorul de ecran. */
  lengthLabel: string
  unit: PriceUnit
  minimum: { quantity: number; version: number } | null
}) => {
  const router = useRouter()
  const id = useId()
  const saved = minimum ? quantityInput(minimum.quantity) : ''
  const [value, setValue] = useState(saved)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  // Pagina s-a reîncărcat cu alt minim (salvat aici sau de altcineva): căsuța îl ia.
  const [shown, setShown] = useState(saved)
  if (saved !== shown) {
    setShown(saved)
    setValue(saved)
  }

  const changed = value.trim() !== saved
  const save = async () => {
    if (pending || !changed) return
    setPending(true)
    try {
      const result = await setMinimumAction({ productId, lengthId, minQuantity: value, version: minimum?.version ?? '' })
      if (!result.ok) {
        setError(result.error.fields?.minQuantity ?? result.error.fields?.lengthId ?? result.error.message)
        return
      }
      setError(null)
      toast.success(result.data.removed ? 'Am scos stocul minim.' : 'Am pus stocul minim.')
      router.refresh()
    } catch {
      setError('Nu am putut salva. Încearcă din nou.')
    } finally {
      setPending(false)
    }
  }

  return (
    <span className="flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-[15px] text-text-2">
        Minim<span className="sr-only"> {lengthLabel}</span>
      </label>
      <Input
        id={id}
        value={value}
        inputMode={quantityInputMode(unit)}
        autoComplete="off"
        placeholder="—"
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            void save()
          }
        }}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-11 w-24"
      />
      <span className="text-[15px] text-text-2">{STOCK_UNIT_LABELS[unit]}</span>
      {changed ? (
        <Button type="button" size="sm" variant="ink" disabled={pending} onClick={() => void save()}>
          {pending ? 'Salvez…' : value.trim() ? 'Salvează' : 'Scoate minimul'}
        </Button>
      ) : null}
      {error ? (
        <span id={`${id}-error`} className="w-full text-[15px] font-medium text-destructive">
          {error}
        </span>
      ) : null}
    </span>
  )
}
