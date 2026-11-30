'use client'

/**
 * „Inventar”: lângă fiecare loc (produs, lungime) scrii cât ai numărat. Ce lași gol nu se schimbă;
 * 0 înseamnă „nu e nimic”. Se scrie diferența față de ce scria (și 0, dacă se potrivește: locul devine
 * numărat). Totul odată, într-o singură tranzacție.
 *
 * - Cu fiecare loc pleacă și cât scria pe ecran: dacă stocul s-a schimbat între timp, nu se scrie nimic,
 *   iar locul arată cât scrie acum.
 * - Ce ai scris rămâne și când schimbi filtrele (altă categorie, altă căutare): locurile care nu se mai văd
 *   pleacă și ele la „Scrie numărătoarea”, iar ecranul spune câte sunt. Plecarea de pe pagină întreabă.
 * - O lungime scoasă de la produs apare doar cât mai are stoc (așa se golește).
 * - Numărul trimiterii (UUID) ține o reîncercare să scrie a doua oară; se schimbă după o scriere reușită.
 */
import { formatLength } from '@mateka/core/forms/products'
import {
  formatSignedQuantity,
  formatStockQuantity,
  newSubmissionId,
  parseStockQuantity,
  quantityInputMode,
  roundStock,
  STOCK_UNIT_LABELS,
} from '@mateka/core/forms/stock'
import type { StockItem, StockRow } from '@mateka/core/services/stock'
import type { StockCountResult } from '@mateka/core/services/stock-write'
import type { PriceUnit } from '@mateka/db/values'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { toast } from 'sonner'

import { useUnsavedChangesGuard } from '@/components/editor'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { countStockAction } from './actions'
import { Chip } from './stock-ui'

const keyOf = (productId: number, lengthId: number | null) => `${productId}:${lengthId ?? 0}`

/** Ce trebuie știut despre un loc ca să-l trimiți, și când nu se mai vede. */
type Place = { key: string; productId: number; lengthId: number | null; expected: number; label: string; unit: PriceUnit }

const placeOf = (item: StockItem, row: StockRow): Place => ({
  key: keyOf(item.productId, row.lengthId),
  productId: item.productId,
  lengthId: row.lengthId,
  expected: row.quantity,
  label: row.lengthM === null ? item.title : `${item.title} · ${formatLength(row.lengthM)}`,
  unit: item.unit,
})

export const CountForm = ({ items, backHref }: { items: StockItem[]; backHref: string }) => {
  const router = useRouter()
  const id = useId()
  const [values, setValues] = useState<Record<string, string>>({})
  /** Locurile la care s-a scris ceva, cum erau când s-a scris (pentru cele care nu se mai văd). */
  const [written, setWritten] = useState<Record<string, Place>>({})
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState<StockCountResult | null>(null)
  const [submissionId, setSubmissionId] = useState(newSubmissionId)

  const visible = new Map(items.flatMap((item) => item.rows.map((row) => [keyOf(item.productId, row.lengthId), placeOf(item, row)] as const)))
  // Ce s-a scris, cu datele de acum ale locului dacă se vede (altfel cele de când s-a scris).
  const filled = Object.entries(values)
    .filter(([, value]) => value.trim() !== '')
    .map(([key]) => visible.get(key) ?? written[key])
    .filter((place): place is Place => Boolean(place))
  const hidden = filled.filter((place) => !visible.has(place.key))

  useUnsavedChangesGuard(filled.length > 0 && !done && !pending, 'Ai numărători nescrise. Pleci fără să le scrii?')

  const type = (place: Place, value: string) => {
    setValues((current) => ({ ...current, [place.key]: value }))
    setWritten((current) => ({ ...current, [place.key]: place }))
  }

  const clear = () => {
    setValues({})
    setWritten({})
    setNote('')
    setErrors({})
    setMessage(null)
  }

  const submit = async () => {
    if (pending || filled.length === 0) return
    setPending(true)
    setMessage(null)
    try {
      const result = await countStockAction({
        lines: filled.map((place) => ({
          productId: place.productId,
          lengthId: place.lengthId,
          counted: values[place.key],
          expected: place.expected,
        })),
        note,
        submissionId,
      })
      if (!result.ok) {
        // Mesajele vin pe rândurile trimise („lines.3.counted”): înapoi la locul lor.
        const byPlace: Record<string, string> = {}
        for (const [field, text] of Object.entries(result.error.fields ?? {})) {
          const match = /^lines\.(\d+)\./.exec(field)
          const place = match ? filled[Number(match[1])] : undefined
          if (place && !byPlace[place.key]) byPlace[place.key] = text
          else if (!place) byPlace[field] = text
        }
        setErrors(byPlace)
        setMessage(result.error.message)
        // Stocul s-a schimbat între timp: pagina arată cât scrie acum.
        if (result.error.code === 'conflict') router.refresh()
        return
      }
      setErrors({})
      setDone(result.data)
      setSubmissionId(newSubmissionId())
      toast.success('Am scris numărătoarea.')
      router.refresh()
    } catch {
      setMessage('Nu am putut scrie. Verifică legătura la internet și încearcă din nou.')
    } finally {
      setPending(false)
    }
  }

  if (done) {
    const changed = done.lines.filter((line) => line.delta !== 0)
    return (
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="success">
            <CheckCircle2 aria-hidden />
            <span>
              Am scris numărătoarea: {done.lines.length === 1 ? 'un loc' : `${done.lines.length} locuri`}.{' '}
              {changed.length === 0 ? 'Totul se potrivea cu ce scria.' : `Diferențe la ${changed.length === 1 ? 'unul' : changed.length}:`}
            </span>
          </Alert>
          {changed.length > 0 ? (
            <ul className="flex flex-col gap-1 text-base tabular-nums">
              {changed.map((line, index) => (
                <li key={index}>
                  {line.label}: {formatStockQuantity(line.before, line.unit)} → {formatStockQuantity(line.after, line.unit)} (
                  {formatSignedQuantity(line.delta, line.unit)})
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              onClick={() => {
                clear()
                setDone(null)
              }}
            >
              Numără altceva
            </Button>
            <Button asChild variant="outline">
              <Link href={backHref}>Înapoi la stoc</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      {visible.size === 0 ? (
        <Card>
          <CardContent>
            <p className="text-base text-text-2">Nimic de numărat aici. Alege alt produs sau altă categorie.</p>
          </CardContent>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) =>
            item.rows.length === 0 ? null : (
              <li key={item.productId}>
                <Card className="flex flex-col gap-3 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-semibold">{item.title}</h2>
                    {item.archived ? <Chip tone="muted">Scos din vânzare</Chip> : null}
                  </div>
                  <ul className="flex flex-col divide-y divide-line">
                    {item.rows.map((row) => {
                      const place = placeOf(item, row)
                      const inputId = `${id}-${place.key}`
                      const value = values[place.key] ?? ''
                      const counted = value.trim() ? parseStockQuantity(value, { allowZero: true }) : null
                      const delta = counted === null ? null : roundStock(counted - row.quantity)
                      const label = row.lengthM === null ? 'Numărat' : `Numărat la ${formatLength(row.lengthM)}`
                      return (
                        <li key={place.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0">
                          {row.lengthM !== null ? (
                            <span className="w-14 shrink-0 text-base font-semibold tabular-nums">{formatLength(row.lengthM)}</span>
                          ) : null}
                          <span className="min-w-36 text-[15px] text-text-2">
                            {row.hasMovements ? `Scrie acum ${formatStockQuantity(row.quantity, item.unit)}` : 'Nenumărat încă'}
                          </span>
                          <span className="flex items-center gap-2">
                            <label htmlFor={inputId} className="sr-only">
                              {label}
                            </label>
                            <Input
                              id={inputId}
                              inputMode={quantityInputMode(item.unit)}
                              autoComplete="off"
                              placeholder="Numărat"
                              value={value}
                              onChange={(event) => type(place, event.target.value)}
                              aria-invalid={Boolean(errors[place.key])}
                              className="w-32"
                            />
                            <span className="text-base text-text-2">{STOCK_UNIT_LABELS[item.unit]}</span>
                          </span>
                          {row.lengthArchived ? <Chip tone="muted">Scoasă de la produs</Chip> : null}
                          {delta !== null ? (
                            <span className="text-[15px] font-semibold tabular-nums">
                              {delta === 0 ? 'Se potrivește' : `${formatSignedQuantity(delta, item.unit)} față de ce scria`}
                            </span>
                          ) : null}
                          {errors[place.key] ? (
                            <span className="w-full text-[15px] font-medium text-destructive">{errors[place.key]}</span>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                </Card>
              </li>
            ),
          )}
        </ul>
      )}

      <Card>
        <CardContent>
          <Field id={`${id}-note`} label="Notă" optional error={errors.note}>
            <Textarea
              id={`${id}-note`}
              value={note}
              maxLength={1000}
              placeholder="De exemplu „Inventar de sfârșit de lună”"
              onChange={(event) => setNote(event.target.value)}
              className="min-h-20"
            />
          </Field>
        </CardContent>
      </Card>

      {message ? (
        <Alert variant="error">
          <TriangleAlert aria-hidden />
          <span className="flex flex-col gap-1">
            <span>{errors.lines ?? message}</span>
            {hidden.filter((place) => errors[place.key]).map((place) => (
              <span key={place.key}>
                {place.label}: {errors[place.key]}
              </span>
            ))}
          </span>
        </Alert>
      ) : null}

      <div className="sticky bottom-20 z-10 flex flex-col items-start gap-2 rounded-xl border border-line bg-white/95 p-3 shadow-sm md:bottom-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending || filled.length === 0} aria-describedby={filled.length === 0 ? `${id}-why` : undefined}>
            {pending ? 'Scriu…' : 'Scrie numărătoarea'}
          </Button>
          <span className="text-[15px] text-text-2" aria-live="polite">
            {filled.length === 0 ? '' : filled.length === 1 ? 'Un loc numărat' : `${filled.length} locuri numărate`}
            {hidden.length > 0
              ? `, din care ${hidden.length === 1 ? 'unul nu se vede' : `${hidden.length} nu se văd`} acum (de la alte filtre)`
              : ''}
          </span>
          {filled.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                if (window.confirm('Ștergi tot ce ai scris la numărătoare?')) clear()
              }}
            >
              Golește tot
            </Button>
          ) : null}
        </div>
        {filled.length === 0 ? (
          <p id={`${id}-why`} className="text-[15px] text-muted-foreground">
            Scrie cât ai numărat la cel puțin un loc. Ce lași gol nu se schimbă.
          </p>
        ) : null}
      </div>
    </form>
  )
}
