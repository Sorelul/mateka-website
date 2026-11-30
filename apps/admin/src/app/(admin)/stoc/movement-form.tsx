'use client'

/**
 * „Intrare marfă” și „Ieșire”: mai multe rânduri deodată (produsul → lungimea, la cherestea → cât), plus
 * de la cine a venit marfa (intrare), pentru ce cerere pleacă (ieșire), numărul avizului și o notă.
 * Se scrie tot odată (o singură tranzacție). La ieșire, „Scade marfa unei cereri” completează rândurile
 * din cerere; omul verifică și confirmă cantitățile.
 *
 * Fiecare formular completat are un număr de trimitere (UUID): o reîncercare după o eroare de rețea, cu
 * același număr, nu scrie a doua oară. Numărul se schimbă doar după o scriere reușită.
 * O lungime scoasă de la produs apare doar la ieșire (cât mai are stoc), nu la intrare.
 */
import { formatLength } from '@mateka/core/forms/products'
import {
  endSentence,
  formatStockQuantity,
  newSubmissionId,
  quantityInput,
  quantityInputMode,
  STOCK_UNIT_LABELS,
} from '@mateka/core/forms/stock'
import type { StockPickerProduct } from '@mateka/core/services/stock'
import type { StockLineResult, StockWriteResult } from '@mateka/core/services/stock-write'
import type { StockRequestLines } from '@mateka/core/services/stock-requests'
import { CheckCircle2, TriangleAlert, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'

import { useUnsavedChangesGuard } from '@/components/editor'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { issueStockAction, receiveStockAction } from './actions'
import { pickerHint, ProductPicker } from './product-picker'
import { RequestPanel } from './request-panel'
import { Select } from './stock-ui'

type Mode = 'intrare' | 'iesire'

export type FormLine = {
  key: string
  product: StockPickerProduct
  lengthId: string
  quantity: string
  /** De ce rândul venit dintr-o cerere nu s-a completat singur. */
  problem: string | null
  /** Rândul din cerere („Dulap 4 m, 20 buc.”). */
  fromRequest: string | null
}

let nextKey = 0
const newKey = () => `rand-${(nextKey += 1)}`

export const lineFor = (
  product: StockPickerProduct,
  extra: Partial<Pick<FormLine, 'lengthId' | 'quantity' | 'problem' | 'fromRequest'>> = {},
): FormLine => ({
  key: newKey(),
  product,
  // O singură lungime: aleasă deja.
  lengthId: product.kind === 'lumber' && product.lengths.length === 1 ? String(product.lengths[0]!.id) : '',
  quantity: '',
  problem: null,
  fromRequest: null,
  ...extra,
})

/** La intrare nu se primește marfă pe o lungime scoasă de la produs: lungimea nu se arată. */
const forMode = (mode: Mode, product: StockPickerProduct): StockPickerProduct =>
  mode === 'intrare' ? { ...product, lengths: product.lengths.filter((length) => !length.archived) } : product

/**
 * Rândurile unei cereri care au produs și n-au fost scoase deja de tot: completate cât se poate; celelalte
 * rămân doar în listă.
 */
const linesFromRequest = (loaded: StockRequestLines): FormLine[] =>
  loaded.lines
    .filter((line) => line.product !== null && !line.fullyIssued)
    .map((line) =>
      lineFor(line.product!, {
        lengthId: line.lengthId ? String(line.lengthId) : '',
        quantity: line.quantity === null ? '' : quantityInput(line.quantity),
        problem: line.problem,
        fromRequest: `${line.label}, ${line.requested}`,
      }),
    )

const TEXT: Record<Mode, { submit: string; pending: string; done: string; another: string; reference: string }> = {
  intrare: {
    submit: 'Scrie intrarea',
    pending: 'Scriu intrarea…',
    done: 'Am scris intrarea',
    another: 'Încă o intrare',
    reference: 'Numărul avizului sau al facturii',
  },
  iesire: {
    submit: 'Scrie ieșirea',
    pending: 'Scriu ieșirea…',
    done: 'Am scris ieșirea',
    another: 'Încă o ieșire',
    reference: 'Numărul avizului sau al bonului',
  },
}

const lineResult = (line: StockLineResult) =>
  `${line.label}: ${formatStockQuantity(line.before, line.unit)} → ${formatStockQuantity(line.after, line.unit)}`

export const MovementForm = ({
  mode,
  initialProducts,
  suppliers,
  canSeeSuppliers,
  canSeeRequests,
  initialRequest,
  backHref,
}: {
  mode: Mode
  /** Rânduri pornite gata (de exemplu „Intrare” deschisă de pe pagina unui produs). */
  initialProducts: StockPickerProduct[]
  suppliers: { id: number; name: string }[]
  canSeeSuppliers: boolean
  canSeeRequests: boolean
  /** Cererea din adresă (?cerere=12), cu rândurile ei. */
  initialRequest: StockRequestLines | null
  backHref: string
}) => {
  const router = useRouter()
  const text = TEXT[mode]
  const id = useId()
  // Cheile rândurilor de la început: aceleași pe server și în browser (altfel id-urile căsuțelor diferă).
  const [lines, setLines] = useState<FormLine[]>(() =>
    [...initialProducts.map((product) => lineFor(forMode(mode, product))), ...(initialRequest ? linesFromRequest(initialRequest) : [])].map(
      (line, index) => ({ ...line, key: `inceput-${index}` }),
    ),
  )
  const [supplierId, setSupplierId] = useState('')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [request, setRequest] = useState<StockRequestLines | null>(initialRequest)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState<StockWriteResult | null>(null)
  // Același număr la reîncercări; altul după o scriere reușită.
  const [submissionId, setSubmissionId] = useState(newSubmissionId)
  const quantityRefs = useRef(new Map<string, HTMLInputElement>())

  // Plecarea de pe pagină cu rânduri nescrise întreabă înainte.
  useUnsavedChangesGuard(lines.length > 0 && !done && !pending, 'Ai rânduri nescrise. Pleci fără să le scrii?')

  const update = (key: string, patch: Partial<FormLine>) =>
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)))

  /**
   * Mesajele serverului sunt pe numărul rândului („lines.2.quantity”): când lista se schimbă, ar ajunge la
   * alt rând, deci pleacă (se arată din nou la următoarea trimitere, dacă mai e cazul).
   */
  const changeLines = (next: (current: FormLine[]) => FormLine[]) => {
    setLines(next)
    setErrors({})
  }

  const add = (product: StockPickerProduct) => {
    const line = lineFor(forMode(mode, product))
    changeLines((current) => [...current, line])
    // Cursorul merge la cantitate (la cherestea cu mai multe lungimi, omul alege întâi lungimea).
    setTimeout(() => quantityRefs.current.get(line.key)?.focus(), 0)
  }

  const remove = (key: string) => changeLines((current) => current.filter((line) => line.key !== key))

  const loadRequest = (loaded: StockRequestLines) => {
    setRequest(loaded)
    // Rândurile altei cereri alese înainte pleacă; cele adăugate de mână rămân.
    changeLines((current) => [...current.filter((line) => line.fromRequest === null), ...linesFromRequest(loaded)])
  }

  const reset = () => {
    setLines([])
    setSupplierId('')
    setReference('')
    setNote('')
    setRequest(null)
    setErrors({})
    setMessage(null)
    setDone(null)
    setSubmissionId(newSubmissionId())
  }

  const submit = async () => {
    if (pending || lines.length === 0) return
    setPending(true)
    setMessage(null)
    const input = {
      lines: lines.map((line) => ({ productId: line.product.id, lengthId: line.lengthId, quantity: line.quantity })),
      reference,
      note,
      submissionId,
      ...(mode === 'intrare' ? { supplierId } : { requestId: request ? request.request.id : '' }),
    }
    try {
      const result = await (mode === 'intrare' ? receiveStockAction(input) : issueStockAction(input))
      if (!result.ok) {
        setErrors(result.error.fields ?? {})
        setMessage(result.error.message)
        return
      }
      setErrors({})
      setDone(result.data)
      setSubmissionId(newSubmissionId())
      toast.success(`${text.done}.`)
      router.refresh()
    } catch {
      setMessage('Nu am putut scrie. Verifică legătura la internet și încearcă din nou.')
    } finally {
      setPending(false)
    }
  }

  if (done) {
    return (
      <Card>
        <CardContent className="flex flex-col gap-4">
          <Alert variant="success">
            <CheckCircle2 aria-hidden />
            <span>
              {text.done}: {done.lines.length === 1 ? 'un rând' : `${done.lines.length} rânduri`}.
            </span>
          </Alert>
          <ul className="flex flex-col gap-1 text-base tabular-nums">
            {done.lines.map((line, index) => (
              <li key={index}>{lineResult(line)}</li>
            ))}
          </ul>
          {done.negative.length > 0 ? (
            <Alert variant="warning">
              <TriangleAlert aria-hidden />
              <span>
                Stocul a ieșit negativ la {done.negative.map((line) => line.label).join(', ')}. Probabil nu s-a numărat încă:
                fă un inventar acolo.
              </span>
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <Button type="button" onClick={reset}>
              {text.another}
            </Button>
            <Button asChild variant="outline">
              <Link href={backHref}>Înapoi la stoc</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    )
  }

  const generalErrors = ['lines', 'supplierId', 'requestId', 'reference', 'note']
    .map((key) => errors[key])
    .filter(Boolean)

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(event) => {
        event.preventDefault()
        void submit()
      }}
    >
      {mode === 'iesire' && canSeeRequests ? (
        <RequestPanel request={request} onLoad={loadRequest} onClear={() => setRequest(null)} />
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <h2 className="text-xl font-bold">Ce {mode === 'intrare' ? 'a venit' : 'pleacă'}</h2>
          {lines.length === 0 ? (
            <p className="text-base text-muted-foreground">Încă niciun rând. Caută produsul mai jos.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {lines.map((line, index) => {
                const error = (field: string) => errors[`lines.${index}.${field}`]
                const lumber = line.product.kind === 'lumber'
                const quantityId = `${id}-q-${line.key}`
                const chosenLength = line.product.lengths.find((length) => String(length.id) === line.lengthId)
                return (
                  <li key={line.key} className="flex flex-col gap-3 rounded-lg border border-line p-3 sm:p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-semibold">{line.product.title}</span>
                        {line.fromRequest ? (
                          <span className="text-[15px] text-text-2">Din cerere: {line.fromRequest}</span>
                        ) : (
                          <span className="text-[15px] text-text-2">{pickerHint(line.product)}</span>
                        )}
                        {error('productId') ? (
                          <span className="text-[15px] font-medium text-destructive">{error('productId')}</span>
                        ) : null}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Scoate rândul ${line.product.title}`}
                        onClick={() => remove(line.key)}
                      >
                        <X aria-hidden />
                      </Button>
                    </div>
                    {lumber ? (
                      <fieldset className="flex flex-col gap-2">
                        <legend className="mb-1 text-base font-semibold">Lungimea</legend>
                        {line.product.lengths.length === 0 ? (
                          <p className="text-[15px] text-muted-foreground">Produsul nu are lungimi. Adaugă-le întâi la produs.</p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {line.product.lengths.map((length) => {
                              const chosen = String(length.id) === line.lengthId
                              return (
                                <button
                                  key={length.id}
                                  type="button"
                                  aria-pressed={chosen}
                                  onClick={() => {
                                    update(line.key, { lengthId: String(length.id) })
                                    quantityRefs.current.get(line.key)?.focus()
                                  }}
                                  className={cn(
                                    'flex min-h-11 min-w-16 flex-col items-center justify-center rounded-lg border px-3 py-1 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
                                    chosen ? 'border-ink bg-ink text-white' : 'border-input bg-white hover:bg-accent',
                                  )}
                                >
                                  <span className="text-base font-semibold">{formatLength(length.lengthM)}</span>
                                  <span className={cn('text-[13px]', chosen ? 'text-white/80' : 'text-muted-foreground')}>
                                    {formatStockQuantity(length.quantity, 'buc')}
                                    {length.archived ? ' · scoasă de la produs' : ''}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        )}
                        {error('lengthId') ? (
                          <p className="text-[15px] font-medium text-destructive">{error('lengthId')}</p>
                        ) : null}
                      </fieldset>
                    ) : null}
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor={quantityId} className="text-base font-semibold">
                        {lumber ? 'Câte bucăți' : `Cât (${STOCK_UNIT_LABELS[line.product.unit]})`}
                      </label>
                      <div className="flex items-center gap-2">
                        <Input
                          id={quantityId}
                          ref={(element) => {
                            if (element) quantityRefs.current.set(line.key, element)
                            else quantityRefs.current.delete(line.key)
                          }}
                          inputMode={quantityInputMode(line.product.unit)}
                          autoComplete="off"
                          value={line.quantity}
                          onChange={(event) => update(line.key, { quantity: event.target.value })}
                          aria-invalid={Boolean(error('quantity'))}
                          className="max-w-40"
                        />
                        <span className="text-base text-text-2">{STOCK_UNIT_LABELS[line.product.unit]}</span>
                      </div>
                      {mode === 'iesire' && lumber && chosenLength ? (
                        <p className="text-[15px] text-muted-foreground">
                          La {formatLength(chosenLength.lengthM)} scrie acum {endSentence(formatStockQuantity(chosenLength.quantity, 'buc'))}
                        </p>
                      ) : null}
                      {error('quantity') ? <p className="text-[15px] font-medium text-destructive">{error('quantity')}</p> : null}
                      {line.problem ? <p className="text-[15px] text-primary-hover">{line.problem}</p> : null}
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
          <ProductPicker onPick={add} />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <h2 className="text-xl font-bold">Actele</h2>
          {mode === 'intrare' && canSeeSuppliers ? (
            <Field id={`${id}-supplier`} label="De la cine" optional error={errors.supplierId}>
              <Select id={`${id}-supplier`} value={supplierId} onChange={(event) => setSupplierId(event.target.value)}>
                <option value="">Fără furnizor</option>
                {suppliers.map((supplier) => (
                  <option key={supplier.id} value={String(supplier.id)}>
                    {supplier.name}
                  </option>
                ))}
              </Select>
            </Field>
          ) : null}
          <Field id={`${id}-reference`} label={text.reference} optional error={errors.reference}>
            <Input
              id={`${id}-reference`}
              value={reference}
              maxLength={100}
              autoComplete="off"
              onChange={(event) => setReference(event.target.value)}
              className="max-w-sm"
            />
          </Field>
          <Field id={`${id}-note`} label="Notă" optional error={errors.note}>
            <Textarea id={`${id}-note`} value={note} maxLength={1000} onChange={(event) => setNote(event.target.value)} className="min-h-20" />
          </Field>
        </CardContent>
      </Card>

      {message ? (
        <Alert variant="error">
          <TriangleAlert aria-hidden />
          <span className="flex flex-col gap-1">
            <span>{message}</span>
            {generalErrors.map((error) => (
              <span key={error}>{error}</span>
            ))}
          </span>
        </Alert>
      ) : null}

      <div className="flex flex-col items-start gap-2">
        <Button type="submit" disabled={pending || lines.length === 0} aria-describedby={lines.length === 0 ? `${id}-why` : undefined}>
          {pending ? text.pending : text.submit}
        </Button>
        {lines.length === 0 ? (
          <p id={`${id}-why`} className="text-[15px] text-muted-foreground">
            Adaugă întâi cel puțin un rând.
          </p>
        ) : null}
      </div>
    </form>
  )
}
