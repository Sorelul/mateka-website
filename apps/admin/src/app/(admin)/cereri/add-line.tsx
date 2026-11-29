'use client'

/**
 * „Adaugă un produs”: din catalog (căutarea `searchProductsForPicker`; la cherestea se alege lungimea și
 * bucățile) sau scris de mână („Cuie 100 mm”, 2 kg; sau cherestea cu dimensiunile). Folosit pe pagina
 * cererii (rândul se salvează pe loc) și la „Cerere primită la telefon” (rândurile se strâng în formular).
 */
import { formatLei, formatNumber } from '@mateka/core/format'
import { formatLength, PRICE_UNIT_LABELS, PRICE_UNITS } from '@mateka/core/forms/products'
import { lumberLineLabel } from '@mateka/core/forms/requests'
import type { PickerProduct } from '@mateka/core/services/products-picker'
import type { PriceUnit } from '@mateka/db/values'
import { Search, X } from 'lucide-react'
import { useEffect, useId, useState, type KeyboardEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

import { searchProductsAction } from './actions'

/** Rândul, cum îl primește `requestLineSchema` (textele se citesc pe server: „2,5”, „4,5 m”). */
export type LineInput =
  | { source: 'product'; productId: number; lengthM?: string; quantity: string }
  | {
      source: 'manual'
      kind: 'product' | 'lumber'
      label: string
      unit?: PriceUnit
      thicknessCm?: string
      widthCm?: string
      lengthM?: string
      quantity: string
    }

/**
 * Enter într-o căsuță adaugă rândul. Panoul nu e un `<form>`: stă și în formularul „Cerere primită la
 * telefon”, iar un formular în alt formular strică pagina (Enter sau butonul ar trimite tot formularul mare).
 */
const submitOnEnter = (submit: () => Promise<unknown>) => (event: KeyboardEvent<HTMLElement>) => {
  if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
  event.preventDefault()
  void submit()
}

/** Ce răspunde cine adaugă: nimic (a mers) sau mesajul de arătat. */
export type AddResult = string | null

const selectClass =
  'h-12 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25'

const SEARCH_FAILED = 'Nu am putut căuta produsele. Încearcă din nou.'

/** Ce scrie sub numele unui produs găsit: dimensiunile și lungimile, sau unitatea și prețul. */
const productHint = (product: PickerProduct): string => {
  if (product.kind === 'lumber') {
    const section =
      product.thicknessCm && product.widthCm
        ? lumberLineLabel({ lumberType: null, thicknessCm: product.thicknessCm, widthCm: product.widthCm, lengthM: null }).replace(/^Cherestea /, '')
        : 'fără dimensiuni scrise'
    const lengths = product.lengthsM.length > 0 ? ` · lungimi ${product.lengthsM.map((length) => formatNumber(length, 2)).join(', ')} m` : ''
    return `Cherestea ${section}${lengths}`
  }
  const price = product.priceBani !== null && product.priceUnit ? ` · ${formatLei(product.priceBani)} / ${PRICE_UNIT_LABELS[product.priceUnit]}` : ''
  return `Se vinde la ${product.unit ? PRICE_UNIT_LABELS[product.unit] : 'bucată'}${price}`
}

const CatalogTab = ({ onAdd, idPrefix }: { onAdd: (line: LineInput, label: string) => Promise<AddResult>; idPrefix: string }) => {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PickerProduct[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<PickerProduct | null>(null)
  const [length, setLength] = useState('')
  const [quantity, setQuantity] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    const text = query.trim()
    if (!text) return
    let stale = false
    const timer = setTimeout(async () => {
      setSearching(true)
      try {
        const result = await searchProductsAction(text)
        if (stale) return
        if (result.ok) {
          setResults(result.data)
          setSearchError(null)
        } else setSearchError(result.error.message)
      } catch {
        if (!stale) setSearchError(SEARCH_FAILED)
      } finally {
        if (!stale) setSearching(false)
      }
    }, 250)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  const pick = (product: PickerProduct) => {
    setChosen(product)
    setLength(product.kind === 'lumber' && product.lengthsM.length === 1 ? formatNumber(product.lengthsM[0]!, 2) : '')
    setQuantity('')
    setError(null)
  }

  const submit = async () => {
    if (pending) return
    if (!chosen) return
    if (chosen.kind === 'lumber' && !length.trim()) return setError('Alege lungimea.')
    if (!quantity.trim()) return setError(chosen.kind === 'lumber' ? 'Scrie câte bucăți.' : 'Scrie cantitatea.')
    setPending(true)
    const label =
      chosen.kind === 'lumber' && chosen.thicknessCm && chosen.widthCm
        ? `${chosen.title} · ${length} m`
        : chosen.title
    const problem = await onAdd(
      { source: 'product', productId: chosen.id, quantity, ...(chosen.kind === 'lumber' ? { lengthM: length } : {}) },
      label,
    )
    setPending(false)
    if (problem) return setError(problem)
    setChosen(null)
    setQuery('')
    setResults([])
    setQuantity('')
    setLength('')
  }

  if (chosen) {
    const lumber = chosen.kind === 'lumber'
    return (
      <div role="group" aria-label="Rândul nou" onKeyDown={submitOnEnter(submit)} className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3 rounded-lg bg-paper px-4 py-3">
          <div className="flex min-w-0 flex-col">
            <span className="font-semibold">{chosen.title}</span>
            <span className="text-[15px] text-text-2">{productHint(chosen)}</span>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label="Alege alt produs" onClick={() => setChosen(null)}>
            <X aria-hidden />
          </Button>
        </div>
        {lumber ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-base font-semibold">Lungimea</legend>
            {chosen.lengthsM.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {chosen.lengthsM.map((option) => {
                  const text = formatNumber(option, 2)
                  return (
                    <button
                      key={option}
                      type="button"
                      aria-pressed={length === text}
                      onClick={() => setLength(text)}
                      className={cn(
                        'min-h-11 min-w-16 rounded-lg border px-4 text-base font-semibold focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
                        length === text ? 'border-ink bg-ink text-white' : 'border-input bg-white hover:bg-accent',
                      )}
                    >
                      {formatLength(option)}
                    </button>
                  )
                })}
              </div>
            ) : null}
            <label className="flex max-w-[220px] flex-col gap-1.5 text-[15px] text-text-2" htmlFor={`${idPrefix}-length`}>
              {chosen.lengthsM.length > 0 ? 'Sau altă lungime (m)' : 'Lungimea (m)'}
              <Input id={`${idPrefix}-length`} inputMode="decimal" value={length} onChange={(event) => setLength(event.target.value)} />
            </label>
          </fieldset>
        ) : null}
        <div className="flex max-w-[260px] flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-quantity`}>{lumber ? 'Câte bucăți' : `Cantitatea (${chosen.unit ? PRICE_UNIT_LABELS[chosen.unit] : 'bucăți'})`}</Label>
          <Input
            id={`${idPrefix}-quantity`}
            inputMode={lumber ? 'numeric' : 'decimal'}
            value={quantity}
            onChange={(event) => setQuantity(event.target.value)}
            aria-invalid={Boolean(error)}
          />
        </div>
        {error ? (
          <p role="alert" className="text-[15px] font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="button" onClick={() => void submit()} disabled={pending} className="w-fit">
          {pending ? 'Adaug…' : 'Adaugă rândul'}
        </Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <label className="flex min-h-12 items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="sr-only">Caută în catalog</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Dulap 5x15, pavele, BCA…"
          // Enter aici nu trimite formularul în care stă panoul (de exemplu „Cerere primită la telefon”).
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault()
          }}
          aria-busy={searching}
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
      {searchError ? <p className="text-[15px] font-medium text-destructive">{searchError}</p> : null}
      {query.trim() && !searching && results.length === 0 && !searchError ? (
        <p className="text-[15px] text-muted-foreground">Niciun produs nu se potrivește. Scrie-l de mână, din fila alăturată.</p>
      ) : null}
      {query.trim() && results.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
          {results.map((product) => (
            <li key={product.id}>
              <button
                type="button"
                onClick={() => pick(product)}
                className="flex min-h-12 w-full flex-col items-start px-4 py-2.5 text-left hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <span className="font-semibold">{product.title}</span>
                <span className="text-[15px] text-text-2">{productHint(product)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}

const ManualTab = ({ onAdd, idPrefix }: { onAdd: (line: LineInput, label: string) => Promise<AddResult>; idPrefix: string }) => {
  const [kind, setKind] = useState<'product' | 'lumber'>('product')
  const [label, setLabel] = useState('')
  const [unit, setUnit] = useState<PriceUnit>('buc')
  const [thickness, setThickness] = useState('')
  const [width, setWidth] = useState('')
  const [length, setLength] = useState('')
  const [quantity, setQuantity] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const id = (name: string) => `${idPrefix}-manual-${name}`

  const submit = async () => {
    if (pending) return
    if (kind === 'product' && !label.trim()) return setError('Scrie ce produs e, de exemplu „Cuie 100 mm”.')
    if (kind === 'lumber' && (!thickness.trim() || !width.trim())) return setError('Scrie grosimea și lățimea, în cm.')
    if (!quantity.trim()) return setError(kind === 'lumber' ? 'Scrie câte bucăți.' : 'Scrie cantitatea.')
    setPending(true)
    const shown = label.trim() || `Cherestea ${thickness} × ${width} cm${length ? ` · ${length} m` : ''}`
    const problem = await onAdd(
      kind === 'product'
        ? { source: 'manual', kind, label, unit, quantity }
        : { source: 'manual', kind, label, thicknessCm: thickness, widthCm: width, lengthM: length || undefined, quantity },
      shown,
    )
    setPending(false)
    if (problem) return setError(problem)
    setLabel('')
    setQuantity('')
    setThickness('')
    setWidth('')
    setLength('')
    setError(null)
  }

  const field = (name: string, text: string, value: string, set: (value: string) => void, mode: 'decimal' | 'numeric' | 'text') => (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id(name)}>{text}</Label>
      <Input id={id(name)} inputMode={mode} value={value} onChange={(event) => set(event.target.value)} />
    </div>
  )

  return (
    <div role="group" aria-label="Rândul nou" onKeyDown={submitOnEnter(submit)} className="flex flex-col gap-4">
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">Ce fel de rând</legend>
        {(['product', 'lumber'] as const).map((option) => (
          <label
            key={option}
            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-input bg-white px-3.5 has-checked:border-2 has-checked:border-ink has-checked:font-semibold"
          >
            <input type="radio" name={id('kind')} checked={kind === option} onChange={() => setKind(option)} className="size-5 accent-ink" />
            {option === 'product' ? 'Alt produs' : 'Cherestea'}
          </label>
        ))}
      </fieldset>
      {field('label', kind === 'product' ? 'Ce produs' : 'Descrierea (dacă vrei)', label, setLabel, 'text')}
      {kind === 'lumber' ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {field('thickness', 'Grosime (cm)', thickness, setThickness, 'decimal')}
          {field('width', 'Lățime (cm)', width, setWidth, 'decimal')}
          {field('length', 'Lungime (m)', length, setLength, 'decimal')}
        </div>
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        {field('quantity', kind === 'lumber' ? 'Câte bucăți' : 'Cantitatea', quantity, setQuantity, kind === 'lumber' ? 'numeric' : 'decimal')}
        {kind === 'product' ? (
          <div className="flex min-w-0 flex-col gap-1.5">
            <Label htmlFor={id('unit')}>Unitatea</Label>
            <select id={id('unit')} value={unit} onChange={(event) => setUnit(event.target.value as PriceUnit)} className={selectClass}>
              {PRICE_UNITS.map((option) => (
                <option key={option} value={option}>
                  {PRICE_UNIT_LABELS[option]}
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-[15px] font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <Button type="button" onClick={() => void submit()} disabled={pending} className="w-fit">
        {pending ? 'Adaug…' : 'Adaugă rândul'}
      </Button>
    </div>
  )
}

/** Panoul „Adaugă un produs”, cu cele două file: din catalog și scris de mână. */
export const AddLinePanel = ({
  onAdd,
  onClose,
}: {
  onAdd: (line: LineInput, label: string) => Promise<AddResult>
  onClose?: () => void
}) => {
  const [tab, setTab] = useState<'catalog' | 'manual'>('catalog')
  const idPrefix = useId()
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-line bg-white p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div role="tablist" aria-label="De unde vine rândul" className="flex flex-wrap gap-2">
          {(
            [
              ['catalog', 'Din catalog'],
              ['manual', 'Scris de mână'],
            ] as const
          ).map(([key, text]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full border px-4 text-[15px] font-semibold focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
                tab === key ? 'border-ink bg-ink text-white' : 'border-input bg-white hover:bg-accent',
              )}
            >
              {text}
            </button>
          ))}
        </div>
        {onClose ? (
          <Button type="button" variant="ghost" size="icon" aria-label="Închide adăugarea" onClick={onClose}>
            <X aria-hidden />
          </Button>
        ) : null}
      </div>
      {tab === 'catalog' ? <CatalogTab onAdd={onAdd} idPrefix={idPrefix} /> : <ManualTab onAdd={onAdd} idPrefix={idPrefix} />}
    </div>
  )
}
