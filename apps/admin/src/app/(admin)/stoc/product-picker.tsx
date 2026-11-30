'use client'

/**
 * Căutarea unui produs pentru un rând de intrare sau ieșire: scrii „dulap 5x15”, „ciment”, alegi din
 * listă. Arată stocul de acum (la cherestea, pe lungimi), ca omul să vadă ce scoate.
 */
import { formatLength } from '@mateka/core/forms/products'
import { formatStockQuantity } from '@mateka/core/forms/stock'
import type { StockPickerProduct } from '@mateka/core/services/stock'
import { Search } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { searchStockProductsAction } from './actions'

const SEARCH_FAILED = 'Nu am putut căuta produsele. Încearcă din nou.'

/** Ce scrie sub numele produsului: stocul pe lungimi sau stocul lui. */
export const pickerHint = (product: StockPickerProduct): string => {
  if (product.kind === 'lumber') {
    if (product.lengths.length === 0) return 'Cherestea fără lungimi'
    return product.lengths
      .map(
        (length) =>
          `${formatLength(length.lengthM)}${length.archived ? ' (scoasă)' : ''}: ${formatStockQuantity(length.quantity, 'buc')}`,
      )
      .join(' · ')
  }
  return `În stoc: ${formatStockQuantity(product.quantity, product.unit)}`
}

export const ProductPicker = ({ onPick }: { onPick: (product: StockPickerProduct) => void }) => {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<StockPickerProduct[]>([])
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  useEffect(() => {
    const text = query.trim()
    if (!text) return
    let stale = false
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const result = await searchStockProductsAction(text)
        if (stale) return
        if (result.ok) {
          setResults(result.data)
          setError(null)
        } else setError(result.error.message)
      } catch {
        if (!stale) setError(SEARCH_FAILED)
      } finally {
        if (!stale) setSearching(false)
      }
    }, 250)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  const pick = (product: StockPickerProduct) => {
    onPick(product)
    setQuery('')
    setResults([])
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-base font-semibold">
        Adaugă un produs
      </label>
      <span className="flex min-h-12 items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <input
          id={id}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          // Enter aici nu trimite formularul mare.
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              if (results.length === 1) pick(results[0]!)
            }
          }}
          placeholder="Dulap 5x15, ciment, pavele…"
          aria-busy={searching}
          autoComplete="off"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </span>
      {error ? <p className="text-[15px] font-medium text-destructive">{error}</p> : null}
      {query.trim() && !searching && results.length === 0 && !error ? (
        <p className="text-[15px] text-muted-foreground">Niciun produs în vânzare nu se potrivește.</p>
      ) : null}
      {query.trim() && results.length > 0 ? (
        <ul className="flex max-h-[420px] flex-col divide-y divide-line overflow-y-auto rounded-lg border border-line bg-white">
          {results.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                onClick={() => pick(product)}
                className="flex min-h-12 w-full flex-col items-start px-4 py-2.5 text-left hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <span className="font-semibold">{product.title}</span>
                <span className="text-[15px] text-text-2">{pickerHint(product)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
