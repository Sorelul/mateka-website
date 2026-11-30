'use client'

/**
 * „Ce vrea”: rândurile cererii, cu prețul pe fiecare rând (ca în ecranul aprobat: „Pune prețul pe fiecare
 * rând. Totalul se face singur.”). Prețul și cantitatea se salvează singure când omul iese din căsuță;
 * felul prețului la cherestea (pe m³ / pe bucată), când îl alege. Valoarea se vede pe loc, din ce scrie.
 * Fiecare rând pe două linii (numele sus; cantitatea, prețul și valoarea dedesubt), la orice lățime: încape
 * și în coloana de lângă ofertă, și pe telefon.
 * Reducerea („Arată reducere”): pe fiecare rând apare și „Preț standard”, gol la început (nu se ia niciodată
 * din catalog: prețul intern de la „Cere ofertă” nu ajunge la client). Pe ofertă, standardul apare tăiat
 * lângă preț. Se poate pune și o reducere în procente pe toate rândurile cu preț standard.
 */
import { formatLei, formatNumber, formatVolume } from '@mateka/core/format'
import { PRICE_UNIT_LABELS } from '@mateka/core/forms/products'
import {
  formatLineVolume,
  hasDiscount,
  LIST_PRICE_NOT_HIGHER,
  parseDiscountPercent,
  priceAfterPercent,
  parseQuantity,
  quantityProblem,
  UNIT_SHORT_LABELS,
  type ComputedLine,
  type PriceBasis,
} from '@mateka/core/forms/requests'
import type { RequestDetailItem } from '@mateka/core/services/requests'
import { Percent, Plus, Trash2 } from 'lucide-react'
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
import { createSentValues, leiInput, quantityInput, readLei, withoutDraftIfSame, type OfferDrafts, type SentValues } from '../lib'
import { useEditor } from './editor'

const PRICE_MESSAGE = 'Prețul nu arată bine. Scrie-l ca 1.450 sau 12,50 (sau lasă gol).'
const LIST_PRICE_MESSAGE = 'Prețul standard nu arată bine. Scrie-l ca 1.600 sau 12,50 (sau lasă gol, fără reducere).'
const PERCENT_MESSAGE = 'Scrie reducerea în procente, de exemplu 10 sau 7,5.'
/** Prețul standard e pe același fel ca prețul: când se schimbă felul, serverul îl golește. */
const LIST_CLEARED = 'Am șters prețul standard al rândului: era pe celălalt fel de preț. Scrie-l din nou, dacă e cazul.'

const LIST_CLEARED_MANY = 'La rândurile care și-au schimbat felul prețului, prețul standard s-a șters: scrie-l din nou, dacă e cazul.'

/** Cheia unei căsuțe în `SentValues` (o singură listă pentru toate rândurile, ca salvările deodată să o țină la zi). */
const fieldKey = (itemId: number, field: 'price' | 'list' | 'quantity') => `${itemId}:${field}`

/**
 * După o salvare reușită, ciornele trimise (`sent`, textul din căsuță de la apăsare) dispar de pe rândurile
 * date; ce a scris omul între timp rămâne.
 */
const settleDrafts = (record: Record<number, string>, sent: Record<number, string>, ids: readonly number[]) =>
  ids.reduce((next, id) => withoutDraftIfSame(next, id, sent[id]), record)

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
  showDiscount,
  sentValues,
}: {
  item: RequestDetailItem
  computed: ComputedLine | undefined
  drafts: OfferDrafts
  setDrafts: Dispatch<SetStateAction<OfferDrafts>>
  canUpdate: boolean
  /** Se vede căsuța „Preț standard” (reducerea e pornită pe ofertă). */
  showDiscount: boolean
  /** Ce am trimis noi și pagina n-a adus încă, pentru toate rândurile (vezi createSentValues). */
  sentValues: SentValues
}) => {
  const editor = useEditor()
  const [priceError, setPriceError] = useState<string | null>(null)
  const [listError, setListError] = useState<string | null>(null)
  const [quantityError, setQuantityError] = useState<string | null>(null)
  const changed = (field: 'price' | 'list' | 'quantity', value: string, onPage: string) =>
    value !== sentValues.baseline(fieldKey(item.id, field), onPage, editor.pageVersion)
  const saveLine = async (
    field: 'price' | 'list' | 'quantity',
    value: string,
    fields: { unitPrice?: string; quantity?: string; priceBasis?: PriceBasis; listUnitPrice?: string },
    options: { success?: string } = {},
  ) => {
    const key = fieldKey(item.id, field)
    const token = sentValues.send(key, value)
    const result = await editor.save((version) => updateLineAction({ requestId: editor.requestId, version, itemId: item.id, ...fields }), {
      quiet: true,
      ...options,
    })
    sentValues.done(key, token, value, result.ok ? result.data.version : null)
    return result
  }
  /**
   * Felul prețului se schimbă: serverul golește prețul standard al rândului (nu mai e pe același fel). Ține
   * la zi valoarea trimisă și ciorna căsuței (cea de la apăsare), ca pagina să nu arate un standard vechi.
   */
  const clearsList = (nextBasis: PriceBasis) =>
    lumber && nextBasis !== item.priceBasis && (item.listUnitPriceBani !== null || Boolean(drafts.listPrices?.[item.id]?.trim()))
  const listClearedAt = (version: number, sentDraft: string | undefined) => {
    sentValues.record(fieldKey(item.id, 'list'), 'null', version)
    setDrafts((current) => ({ ...current, listPrices: withoutDraftIfSame(current.listPrices ?? {}, item.id, sentDraft) }))
  }
  const lumber = item.kind === 'lumber'
  const priceText = drafts.prices[item.id] ?? leiInput(item.unitPriceBani)
  const listText = drafts.listPrices?.[item.id] ?? leiInput(item.listUnitPriceBani)
  const quantityDraft = drafts.quantities[item.id] ?? quantityInput(item.quantity)
  const basis = drafts.bases[item.id] ?? item.priceBasis
  const unitLabel = lumber ? null : item.unit ? PRICE_UNIT_LABELS[item.unit] : 'bucată'
  const ids = { price: `pret-${item.id}`, list: `pret-standard-${item.id}`, quantity: `cantitate-${item.id}`, basis: `fel-pret-${item.id}` }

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

  /** Prețul standard: gol = fără reducere pe rând. Se salvează și dacă nu e mai mare (oferta spune ce lipsește). */
  const commitListPrice = async () => {
    const text = drafts.listPrices?.[item.id]
    if (text === undefined) return
    const bani = readLei(text)
    if (bani === undefined) return setListError(LIST_PRICE_MESSAGE)
    setListError(null)
    const clear = (current: OfferDrafts, sent: string) => ({ ...current, listPrices: withoutDraftIfSame(current.listPrices ?? {}, item.id, sent) })
    if (!changed('list', String(bani), String(item.listUnitPriceBani))) return setDrafts((current) => clear(current, text))
    const result = await saveLine('list', String(bani), { listUnitPrice: text })
    if (result.ok) setDrafts((current) => clear(current, text))
    else setListError(result.error.fields?.listUnitPrice ?? result.error.message)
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

  /**
   * „Folosește prețul din catalog”: prețul (și felul lui, la cherestea) de acum al produsului. Doar prețul:
   * prețul standard nu se ia niciodată din catalog (și se golește dacă se schimbă felul prețului).
   */
  const applyCatalogPrice = async () => {
    if (item.suggestedPriceBani === null) return
    setPriceError(null)
    const sent = { price: drafts.prices[item.id], basis: drafts.bases[item.id], list: drafts.listPrices?.[item.id] }
    const clearing = clearsList(item.suggestedBasis)
    const result = await saveLine(
      'price',
      String(item.suggestedPriceBani),
      { unitPrice: leiInput(item.suggestedPriceBani), ...(lumber ? { priceBasis: item.suggestedBasis } : {}) },
      clearing ? { success: LIST_CLEARED } : {},
    )
    if (!result.ok) return setPriceError(result.error.message)
    setDrafts((current) => ({
      ...current,
      prices: withoutDraftIfSame(current.prices, item.id, sent.price),
      bases: withoutDraftIfSame(current.bases, item.id, sent.basis),
    }))
    if (clearing) listClearedAt(result.data.version, sent.list)
  }
  const suggestionDiffers =
    item.suggestedPriceBani !== null &&
    (item.unitPriceBani !== item.suggestedPriceBani || (lumber && item.priceBasis !== item.suggestedBasis) || drafts.prices[item.id] !== undefined)

  const changeBasis = async (next: PriceBasis) => {
    const clearing = clearsList(next)
    const sentList = drafts.listPrices?.[item.id]
    setDrafts((current) => ({ ...current, bases: { ...current.bases, [item.id]: next } }))
    const result = await editor.save(
      (version) => updateLineAction({ requestId: editor.requestId, version, itemId: item.id, priceBasis: next }),
      clearing ? { success: LIST_CLEARED } : {},
    )
    if (result.ok && clearing) listClearedAt(result.data.version, sentList)
    // Reușit sau nu, felul de pe ecran devine cel de pe server, dacă omul n-a ales între timp altul.
    setDrafts((current) => ({ ...current, bases: withoutDraftIfSame(current.bases, item.id, next) }))
  }

  const value = computed?.lineTotalBani ?? null
  const listValue = computed?.listLineTotalBani ?? null
  // Un preț standard scris care nu e mai mare decât prețul: oferta nu poate pleca așa (vezi offerProblems).
  const listNotHigher =
    computed !== undefined &&
    computed.listUnitPriceBani !== null &&
    computed.listUnitPriceBani !== undefined &&
    computed.unitPriceBani !== null &&
    !hasDiscount(computed)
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
        {showDiscount ? (
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.list} className="text-sm text-muted-foreground">
              Preț standard (apare tăiat pe ofertă)
            </label>
            <div className="flex items-center gap-2">
              <input
                id={ids.list}
                inputMode="decimal"
                value={listText}
                readOnly={!canUpdate}
                placeholder="fără reducere"
                onChange={(event) =>
                  setDrafts((current) => ({ ...current, listPrices: { ...(current.listPrices ?? {}), [item.id]: event.target.value } }))
                }
                onBlur={commitListPrice}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
                aria-invalid={Boolean(listError) || listNotHigher}
                aria-label={`Preț standard pentru ${item.label}`}
                className="h-11 w-28 min-w-0 rounded-lg border border-input bg-white px-2.5 text-right text-base tabular-nums outline-none read-only:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive"
              />
              <span className="text-[15px] whitespace-nowrap text-text-2">{lumber ? (basis === 'm3' ? 'lei / m³' : 'lei / buc.') : `lei / ${unitLabel}`}</span>
            </div>
            {listError ? <span className="text-sm font-medium text-destructive">{listError}</span> : null}
            {!listError && listNotHigher ? <span className="text-sm font-medium text-destructive">{LIST_PRICE_NOT_HIGHER}</span> : null}
          </div>
        ) : null}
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
        {listValue !== null ? (
          <span className="text-sm text-muted-foreground tabular-nums line-through" aria-label={`La prețul standard: ${formatLei(listValue)}`}>
            {formatLei(listValue)}
          </span>
        ) : null}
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
  // Valorile trimise, pentru toate rândurile: și salvările deodată (procente, catalog, „Scoate reducerea”) le țin la zi.
  const [sentValues] = useState(createSentValues)
  const [discountOpen, setDiscountOpen] = useState(false)
  const [percentText, setPercentTextState] = useState('')
  const [percentError, setPercentError] = useState<string | null>(null)
  const [askingRemove, setAskingRemove] = useState(false)
  /** Rândurile cu preț standard salvat. */
  const listed = items.filter((item) => item.listUnitPriceBani !== null)
  const listDrafts = Object.keys(drafts.listPrices ?? {}).length > 0
  // Pornită dacă omul a apăsat „Arată reducere” sau dacă un rând are deja preț standard (altfel ar pleca
  // la client un preț tăiat pe care nu-l vede nimeni pe ecran).
  const showDiscount = discountOpen || listed.length > 0 || listDrafts || percentText.trim() !== ''

  /** Procentele scrise și încă nepuse sunt o schimbare nesalvată: oferta nu pleacă până nu se pun sau se șterg. */
  const setPercentText = (value: string) => {
    setPercentTextState(value)
    editor.markDirty('reducere-procente', value.trim() !== '')
  }
  /** Procentele nu se pot pune acum (aceleași reguli la buton și la Enter): se salvează ceva, niciun rând cu standard, standarde nesalvate. */
  const percentBlocked = editor.saving || listed.length === 0 || listDrafts

  /** „Pune reducerea”: prețul fiecărui rând cu preț standard devine standardul minus procentele. */
  const applyPercent = async () => {
    if (percentBlocked) return
    const percent = parseDiscountPercent(percentText)
    if (percent === null) return setPercentError(PERCENT_MESSAGE)
    setPercentError(null)
    // Ce era scris la apăsare: o ciornă schimbată între timp rămâne.
    const sentPrices = drafts.prices
    const rows = listed
    const result = await editor.save(
      (version) => updateOfferAction({ requestId: editor.requestId, version, discountPercent: percentText }),
      { success: `Am pus reducerea de ${formatNumber(percent, 2)}% pe rândurile cu preț standard.` },
    )
    if (!result.ok) return
    setPercentText('')
    for (const item of rows) {
      sentValues.record(fieldKey(item.id, 'price'), String(priceAfterPercent(item.listUnitPriceBani!, percent)), result.data.version)
    }
    setDrafts((current) => ({ ...current, prices: settleDrafts(current.prices, sentPrices, rows.map((item) => item.id)) }))
  }

  /** „Scoate reducerea”: golește prețurile standard (prețurile rămân cum sunt). */
  const removeDiscount = async () => {
    const sentLists = drafts.listPrices ?? {}
    const draftIds = Object.keys(sentLists).map(Number)
    setPercentText('')
    if (listed.length === 0) {
      setDiscountOpen(false)
      setDrafts((current) => ({ ...current, listPrices: settleDrafts(current.listPrices ?? {}, sentLists, draftIds) }))
      return
    }
    const rows = listed
    const result = await editor.save(
      (version) =>
        updateOfferAction({
          requestId: editor.requestId,
          version,
          prices: rows.map((item) => ({ itemId: item.id, listUnitPrice: null })),
        }),
      { success: 'Am scos reducerea de pe ofertă.' },
    )
    if (!result.ok) return
    setDiscountOpen(false)
    for (const item of rows) sentValues.record(fieldKey(item.id, 'list'), 'null', result.data.version)
    setDrafts((current) => ({
      ...current,
      listPrices: settleDrafts(current.listPrices ?? {}, sentLists, [...draftIds, ...rows.map((item) => item.id)]),
    }))
  }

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
    const sent = { prices: drafts.prices, bases: drafts.bases, lists: drafts.listPrices ?? {} }
    const rows = suggestible
    // Rândurile de cherestea care își schimbă felul prețului își pierd prețul standard (vezi serviciul).
    const cleared = rows.filter((item) => item.kind === 'lumber' && item.suggestedBasis !== item.priceBasis && item.listUnitPriceBani !== null)
    const result = await editor.save(
      (version) =>
        updateOfferAction({
          requestId: editor.requestId,
          version,
          prices: rows.map((item) => ({
            itemId: item.id,
            unitPrice: leiInput(item.suggestedPriceBani),
            ...(item.kind === 'lumber' ? { priceBasis: item.suggestedBasis } : {}),
          })),
        }),
      { success: cleared.length > 0 ? `Am pus prețurile din catalog. ${LIST_CLEARED_MANY}` : 'Am pus prețurile din catalog.' },
    )
    if (!result.ok) return
    const ids = rows.map((item) => item.id)
    for (const item of rows) sentValues.record(fieldKey(item.id, 'price'), String(item.suggestedPriceBani), result.data.version)
    for (const item of cleared) sentValues.record(fieldKey(item.id, 'list'), 'null', result.data.version)
    setDrafts((current) => ({
      ...current,
      prices: settleDrafts(current.prices, sent.prices, ids),
      bases: ids.reduce((next, id) => withoutDraftIfSame(next, id, sent.bases[id]), current.bases),
      listPrices: settleDrafts(current.listPrices ?? {}, sent.lists, cleared.map((item) => item.id)),
    }))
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
                  showDiscount={showDiscount}
                  sentValues={sentValues}
                />
              ))}
            </ul>
          </div>
        )}

        {showDiscount ? (
          <div className="flex flex-col gap-3 rounded-lg bg-paper px-4 py-3">
            <p className="text-[15px] text-text-2">
              Reducere: scrie prețul standard pe rândurile cu reducere. Pe ofertă apare tăiat, lângă prețul pe care îl plătește clientul.
              Transportul nu are reducere.
            </p>
            {canUpdate ? (
              <div className="flex flex-wrap items-end gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="reducere-procente" className="text-sm text-muted-foreground">
                    Reducere din prețul standard (%)
                  </label>
                  <input
                    id="reducere-procente"
                    inputMode="decimal"
                    value={percentText}
                    placeholder="10"
                    onChange={(event) => setPercentText(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !percentBlocked) void applyPercent()
                    }}
                    aria-invalid={Boolean(percentError)}
                    className="h-11 w-24 min-w-0 rounded-lg border border-input bg-white px-2.5 text-right text-base tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void applyPercent()}
                  disabled={percentBlocked}
                >
                  <Percent aria-hidden />
                  Pune reducerea pe rânduri
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => (listed.length > 0 ? setAskingRemove(true) : void removeDiscount())}
                  disabled={editor.saving}
                >
                  Scoate reducerea
                </Button>
              </div>
            ) : null}
            {percentError ? <span className="text-sm font-medium text-destructive">{percentError}</span> : null}
            {canUpdate && percentText.trim() && !percentError ? (
              <span className="text-sm font-medium text-text-2">
                Reducerea nu e pusă încă: apasă „Pune reducerea pe rânduri” sau golește căsuța. Până atunci oferta nu pleacă.
              </span>
            ) : null}
            {canUpdate && listed.length === 0 ? (
              <span className="text-sm text-muted-foreground">Procentele se pun după ce scrii prețul standard pe cel puțin un rând.</span>
            ) : canUpdate && listDrafts ? (
              <span className="text-sm text-muted-foreground">Ieși din căsuța prețului standard ca să se salveze, apoi pune reducerea.</span>
            ) : null}
          </div>
        ) : null}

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
          {canUpdate && !showDiscount && items.length > 0 ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setDiscountOpen(true)}>
              <Percent aria-hidden />
              Arată reducere
            </Button>
          ) : null}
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
        <ConfirmDialog
          open={askingRemove}
          onOpenChange={setAskingRemove}
          title="Scoți reducerea?"
          description={`Se șterge prețul standard de pe ${listed.length === 1 ? 'un rând' : `${listed.length} rânduri`}. Prețurile pe care le plătește clientul rămân cum sunt.`}
          confirmLabel="Da, scoate-o"
          onConfirm={() => void removeDiscount()}
        />
      </CardContent>
    </Card>
  )
}
