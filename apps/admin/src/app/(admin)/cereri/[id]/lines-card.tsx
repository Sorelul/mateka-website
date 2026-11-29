'use client'

/**
 * „Ce vrea”: rândurile cererii, cu prețul pe fiecare rând (ca în ecranul aprobat: „Pune prețul pe fiecare
 * rând. Totalul se face singur.”). Prețul și cantitatea se salvează singure când omul iese din căsuță;
 * felul prețului la cherestea (pe m³ / pe bucată), când îl alege. Valoarea se vede pe loc, din ce scrie.
 * Fiecare rând pe două linii (numele sus; cantitatea, prețul și valoarea dedesubt), la orice lățime: încape
 * și în coloana de lângă ofertă, și pe telefon.
 */
import { formatLei, formatNumber, formatVolume } from '@mateka/core/format'
import { PRICE_UNIT_LABELS } from '@mateka/core/forms/products'
import { formatLineVolume, parseQuantity, quantityProblem, UNIT_SHORT_LABELS, type ComputedLine, type PriceBasis } from '@mateka/core/forms/requests'
import type { RequestDetailItem } from '@mateka/core/services/requests'
import { Plus, Trash2 } from 'lucide-react'
import { useState, type Dispatch, type SetStateAction } from 'react'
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { addLineAction, removeLineAction, updateLineAction, updateOfferAction } from '../actions'
import { AddLinePanel, type LineInput } from '../add-line'
import { ConfirmDialog } from '../confirm-dialog'
import { createSentValues, leiInput, quantityInput, readLei, withoutDraftIfSame, type OfferDrafts } from '../lib'
import { useEditor } from './editor'

const PRICE_MESSAGE = 'Prețul nu arată bine. Scrie-l ca 1.450 sau 12,50 (sau lasă gol).'

const without = <T,>(record: Record<number, T>, key: number): Record<number, T> => {
  const next = { ...record }
  delete next[key]
  return next
}

const RemoveLine = ({ item, disabled }: { item: RequestDetailItem; disabled: boolean }) => {
  const editor = useEditor()
  const [open, setOpen] = useState(false)
  const remove = async () => {
    setOpen(false)
    await editor.save((version) => removeLineAction({ requestId: editor.requestId, version, itemId: item.id }), {
      success: `Am scos rândul „${item.label}”.`,
    })
  }
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" disabled={disabled} aria-label={`Scoate rândul ${item.label}`}>
          <Trash2 aria-hidden />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Scoți rândul „{item.label}”?</AlertDialogTitle>
          <AlertDialogDescription>Rândul dispare din cerere și din ofertă. Îl poți adăuga din nou oricând.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Renunță</AlertDialogCancel>
          <AlertDialogAction
            onClick={(event) => {
              event.preventDefault()
              void remove()
            }}
          >
            Da, scoate-l
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const LineRow = ({
  item,
  computed,
  drafts,
  setDrafts,
  canUpdate,
}: {
  item: RequestDetailItem
  computed: ComputedLine | undefined
  drafts: OfferDrafts
  setDrafts: Dispatch<SetStateAction<OfferDrafts>>
  canUpdate: boolean
}) => {
  const editor = useEditor()
  const [priceError, setPriceError] = useState<string | null>(null)
  const [quantityError, setQuantityError] = useState<string | null>(null)
  // Prețul și cantitatea trimise de noi și pe care pagina nu le-a adus încă (vezi createSentValues).
  const [sentValues] = useState(createSentValues)
  const changed = (field: string, value: string, onPage: string) => value !== sentValues.baseline(field, onPage, editor.pageVersion)
  const saveLine = async (field: string, value: string, fields: { unitPrice?: string; quantity?: string; priceBasis?: PriceBasis }) => {
    const token = sentValues.send(field, value)
    const result = await editor.save((version) => updateLineAction({ requestId: editor.requestId, version, itemId: item.id, ...fields }), {
      quiet: true,
    })
    sentValues.done(field, token, value, result.ok ? result.data.version : null)
    return result
  }
  const lumber = item.kind === 'lumber'
  const priceText = drafts.prices[item.id] ?? leiInput(item.unitPriceBani)
  const quantityDraft = drafts.quantities[item.id] ?? quantityInput(item.quantity)
  const basis = drafts.bases[item.id] ?? item.priceBasis
  const unitLabel = lumber ? null : item.unit ? PRICE_UNIT_LABELS[item.unit] : 'bucată'
  const ids = { price: `pret-${item.id}`, quantity: `cantitate-${item.id}`, basis: `fel-pret-${item.id}` }

  const commitPrice = async () => {
    const text = drafts.prices[item.id]
    if (text === undefined) return
    const bani = readLei(text)
    if (bani === undefined) return setPriceError(PRICE_MESSAGE)
    setPriceError(null)
    if (!changed('price', String(bani), String(item.unitPriceBani))) return setDrafts((current) => ({ ...current, prices: without(current.prices, item.id) }))
    const result = await saveLine('price', String(bani), { unitPrice: text })
    // Dacă omul a scris alt preț cât se salva, ciorna nouă rămâne (și pleacă la ieșirea din căsuță).
    if (result.ok) setDrafts((current) => ({ ...current, prices: withoutDraftIfSame(current.prices, item.id, text) }))
    else setPriceError(result.error.fields?.unitPrice ?? result.error.message)
  }

  const commitQuantity = async () => {
    const text = drafts.quantities[item.id]
    if (text === undefined) return
    const quantity = parseQuantity(text)
    if (quantity === null) return setQuantityError(quantityProblem(text) ?? 'Scrie cantitatea, de exemplu 2 sau 2,5.')
    if (lumber && !Number.isInteger(quantity)) return setQuantityError('Scrie câte bucăți, un număr întreg.')
    setQuantityError(null)
    if (!changed('quantity', String(quantity), String(item.quantity)))
      return setDrafts((current) => ({ ...current, quantities: without(current.quantities, item.id) }))
    const result = await saveLine('quantity', String(quantity), { quantity: text })
    if (result.ok) setDrafts((current) => ({ ...current, quantities: withoutDraftIfSame(current.quantities, item.id, text) }))
    else setQuantityError(result.error.fields?.quantity ?? result.error.message)
  }

  /** „Folosește prețul din catalog”: prețul (și felul lui, la cherestea) de acum al produsului. */
  const applyCatalogPrice = async () => {
    if (item.suggestedPriceBani === null) return
    setPriceError(null)
    const result = await saveLine('price', String(item.suggestedPriceBani), {
      unitPrice: leiInput(item.suggestedPriceBani),
      ...(lumber ? { priceBasis: item.suggestedBasis } : {}),
    })
    if (result.ok) setDrafts((current) => ({ ...current, prices: without(current.prices, item.id), bases: without(current.bases, item.id) }))
    else setPriceError(result.error.message)
  }
  const suggestionDiffers =
    item.suggestedPriceBani !== null &&
    (item.unitPriceBani !== item.suggestedPriceBani || (lumber && item.priceBasis !== item.suggestedBasis) || drafts.prices[item.id] !== undefined)

  const changeBasis = async (next: PriceBasis) => {
    setDrafts((current) => ({ ...current, bases: { ...current.bases, [item.id]: next } }))
    await editor.save((version) => updateLineAction({ requestId: editor.requestId, version, itemId: item.id, priceBasis: next }))
    // Reușit sau nu, felul de pe ecran devine cel de pe server, dacă omul n-a ales între timp altul.
    setDrafts((current) => ({ ...current, bases: withoutDraftIfSame(current.bases, item.id, next) }))
  }

  const value = computed?.lineTotalBani ?? null
  const valueHint = priceText.trim() === '' ? 'fără preț' : lumber && basis === 'm3' ? 'fără dimensiuni' : '–'
  const detail = [
    lumber && item.lengthM ? `${formatNumber(item.lengthM, 2)} m` : null,
    lumber && computed?.volumeM3 ? formatLineVolume(computed.volumeM3) : null,
  ]
    .filter(Boolean)
    .join(' · ')

  // Două rânduri la orice lățime: numele (cu lungimea și volumul) sus, cât / preț / valoare dedesubt.
  // Așa încape și în coloana îngustă de lângă ofertă, și pe telefon.
  return (
    <li className="flex flex-col gap-3 border-b border-line py-4 last:border-b-0">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col">
          <span className="font-semibold">{item.label}</span>
          {detail ? <span className="text-[15px] text-text-2">{detail}</span> : null}
          {item.addedByName ? <span className="text-sm text-muted-foreground">adăugat de {item.addedByName}</span> : null}
          {item.productId === null ? <span className="text-sm text-muted-foreground">scris de mână</span> : null}
        </div>
        {canUpdate ? <RemoveLine item={item} disabled={editor.saving} /> : null}
      </div>
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
      <div className="flex w-28 min-w-0 flex-col gap-1">
        <label htmlFor={ids.quantity} className="text-sm text-muted-foreground">
          {lumber ? 'Bucăți' : `Cantitate (${unitLabel})`}
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id={ids.quantity}
            inputMode={lumber ? 'numeric' : 'decimal'}
            value={quantityDraft}
            readOnly={!canUpdate}
            onChange={(event) => setDrafts((current) => ({ ...current, quantities: { ...current.quantities, [item.id]: event.target.value } }))}
            onBlur={commitQuantity}
            aria-invalid={Boolean(quantityError)}
            aria-label={`${lumber ? 'Bucăți' : 'Cantitate'} pentru ${item.label}`}
            className="h-11 w-full min-w-0 rounded-lg border border-input bg-white px-2.5 text-right text-base tabular-nums outline-none read-only:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive"
          />
          {lumber ? null : <span className="shrink-0 text-sm text-text-2">{item.unit ? UNIT_SHORT_LABELS[item.unit] : 'buc.'}</span>}
        </div>
        {quantityError ? <span className="text-sm font-medium text-destructive">{quantityError}</span> : null}
      </div>
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">
        <label htmlFor={ids.price} className="text-sm text-muted-foreground">
          Preț
        </label>
        <div className="flex items-center gap-2">
          <input
            id={ids.price}
            inputMode="decimal"
            value={priceText}
            readOnly={!canUpdate}
            placeholder="preț"
            onChange={(event) => setDrafts((current) => ({ ...current, prices: { ...current.prices, [item.id]: event.target.value } }))}
            onBlur={commitPrice}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }}
            aria-invalid={Boolean(priceError)}
            aria-label={`Preț pentru ${item.label}`}
            className="h-11 w-28 min-w-0 rounded-lg border border-input bg-white px-2.5 text-right text-base tabular-nums outline-none read-only:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive"
          />
          {lumber ? (
            <select
              id={ids.basis}
              value={basis}
              disabled={!canUpdate}
              onChange={(event) => void changeBasis(event.target.value as PriceBasis)}
              aria-label={`Pe ce e prețul la ${item.label}`}
              className="h-11 min-w-0 rounded-lg border border-input bg-white px-2 text-[15px] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:bg-muted"
            >
              <option value="m3">lei / m³</option>
              <option value="piece">lei / buc.</option>
            </select>
          ) : (
            <span className="text-[15px] whitespace-nowrap text-text-2">lei / {unitLabel}</span>
          )}
        </div>
        {priceError ? <span className="text-sm font-medium text-destructive">{priceError}</span> : null}
        {suggestionDiffers ? (
          <span className="flex flex-wrap items-center gap-x-2 text-sm text-text-2">
            Din catalog: {formatLei(item.suggestedPriceBani!)} / {lumber ? (item.suggestedBasis === 'm3' ? 'm³' : 'buc.') : unitLabel}
            {canUpdate ? (
              <button
                type="button"
                onClick={() => void applyCatalogPrice()}
                disabled={editor.saving}
                className="inline-flex min-h-11 items-center font-semibold text-primary-hover underline-offset-4 hover:underline disabled:opacity-60"
              >
                Folosește prețul din catalog
              </button>
            ) : null}
          </span>
        ) : null}
      </div>
      <div className="ml-auto flex flex-col items-end gap-1">
        <span className="text-sm text-muted-foreground">Valoare</span>
        <span className={`flex min-h-11 items-center text-base font-semibold tabular-nums ${value === null ? 'text-muted-foreground' : ''}`}>
          {value === null ? valueHint : formatLei(value)}
        </span>
      </div>
      </div>
    </li>
  )
}

export const LinesCard = ({
  items,
  computed,
  drafts,
  setDrafts,
  canUpdate,
  totals,
}: {
  items: RequestDetailItem[]
  computed: ComputedLine[]
  drafts: OfferDrafts
  setDrafts: Dispatch<SetStateAction<OfferDrafts>>
  canUpdate: boolean
  totals: { totalPieces: number; totalVolumeM3: number }
}) => {
  const editor = useEditor()
  const [adding, setAdding] = useState(false)

  /** Rândurile la care prețul din catalog e altul decât cel pus (sau lipsește). */
  const suggestible = items.filter(
    (item) =>
      item.suggestedPriceBani !== null &&
      (item.unitPriceBani !== item.suggestedPriceBani || (item.kind === 'lumber' && item.priceBasis !== item.suggestedBasis)),
  )

  /** Câte prețuri puse deja ar fi schimbate (atunci se întreabă întâi). */
  const overwrites = suggestible.filter((item) => item.unitPriceBani !== null).length
  const [asking, setAsking] = useState(false)

  const applyAllCatalogPrices = async () => {
    const result = await editor.save((version) =>
      updateOfferAction({
        requestId: editor.requestId,
        version,
        prices: suggestible.map((item) => ({
          itemId: item.id,
          unitPrice: leiInput(item.suggestedPriceBani),
          ...(item.kind === 'lumber' ? { priceBasis: item.suggestedBasis } : {}),
        })),
      }),
    { success: 'Am pus prețurile din catalog.' })
    if (result.ok) setDrafts((current) => ({ ...current, prices: {}, bases: {} }))
  }

  const add = async (line: LineInput): Promise<string | null> => {
    const result = await editor.save((version) => addLineAction({ requestId: editor.requestId, version, line }), { quiet: true })
    if (!result.ok) {
      const fieldMessage = Object.values(result.error.fields ?? {})[0]
      return fieldMessage ?? result.error.message
    }
    toast.success('Am adăugat rândul.')
    return null
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-bold">Ce vrea</h2>
          <span className="text-[15px] text-muted-foreground">Pune prețul pe fiecare rând. Totalul se face singur.</span>
        </div>

        {items.length === 0 ? (
          <p className="text-base text-text-2">
            Încă niciun rând. {canUpdate ? 'Adaugă ce vrea clientul (din poză sau de la telefon), apoi pune prețurile.' : ''}
          </p>
        ) : (
          <div className="border-t-2 border-ink">
            <ul aria-label="Rândurile cererii">
              {items.map((item, index) => (
                <LineRow
                  key={item.id}
                  item={item}
                  computed={computed[index]}
                  drafts={drafts}
                  setDrafts={setDrafts}
                  canUpdate={canUpdate}
                />
              ))}
            </ul>
          </div>
        )}

        {adding ? <AddLinePanel onAdd={add} onClose={() => setAdding(false)} /> : null}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {canUpdate ? (
            adding ? null : (
              <Button type="button" variant="outline" onClick={() => setAdding(true)}>
                <Plus aria-hidden />
                Adaugă un produs
              </Button>
            )
          ) : (
            <p className="text-[15px] text-muted-foreground">Nu poți schimba rândurile: îți lipsește dreptul „Modifică” la Cereri.</p>
          )}
          {canUpdate && suggestible.length > 1 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => (overwrites > 0 ? setAsking(true) : void applyAllCatalogPrices())}
              disabled={editor.saving}
            >
              Folosește prețurile din catalog ({suggestible.length})
            </Button>
          ) : null}
          {totals.totalVolumeM3 > 0 ? (
            <span className="text-[15px] text-text-2">
              Cherestea: {formatVolume(totals.totalVolumeM3)} · {formatNumber(totals.totalPieces)} buc
            </span>
          ) : null}
        </div>
        <ConfirmDialog
          open={asking}
          onOpenChange={setAsking}
          title="Pui prețurile din catalog?"
          description={`Se schimbă și ${overwrites === 1 ? 'un preț pus deja' : `${overwrites} prețuri puse deja`}, cu cele din catalog de acum.`}
          confirmLabel="Da, pune-le"
          onConfirm={() => void applyAllCatalogPrices()}
        />
      </CardContent>
    </Card>
  )
}
