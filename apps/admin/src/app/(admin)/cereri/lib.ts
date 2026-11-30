/**
 * Piese mici pentru ecranele cererilor, fără nimic de pe server (merg și în browser): lista aleasă din
 * adresă, rândurile pe scurt („Dulap 5 × 15 cm · 4 m × 20 buc”), „Client vechi · a 4-a cerere”, ce se
 * scrie în căsuțele de preț și cantitate, și totalul ofertei refăcut în browser din ce scrie omul.
 * Calculele vin din @mateka/core/forms/requests (singurul lor loc).
 */
import { formatAgo, formatLei, formatNumber, formatVolume, formatWhen } from '@mateka/core/format'
import {
  chargedTransportBani,
  computeQuote,
  DELIVERY_LABELS,
  OFFER_CHANNEL_LABELS,
  parsePriceBani,
  parseQuantity,
  REQUEST_CONFLICT,
  REQUEST_LISTS,
  UNIT_SHORT_LABELS,
  type DeliveryMode,
  type PriceBasis,
  type QuoteItemKind,
  type RequestList,
} from '@mateka/core/forms/requests'
import type { PriceUnit } from '@mateka/db/values'
import type { Result } from '@mateka/core/services/context'

/** Filele listei, în ordinea de pe ecran. */
export const LIST_TABS: readonly RequestList[] = ['sunat', 'oferta', 'asteapta', 'incheiate', 'verificat', 'toate']

/** Lista din adresă (`?lista=`); orice altceva = „De sunat”. */
export const parseList = (value: string | string[] | undefined): RequestList => {
  const raw = Array.isArray(value) ? value[0] : value
  return (REQUEST_LISTS as readonly string[]).includes(raw ?? '') ? (raw as RequestList) : 'sunat'
}

/** Adresa unei liste, cu căutarea păstrată. */
export const listHref = (list: RequestList, search: string): string => {
  const params = new URLSearchParams()
  if (list !== 'sunat') params.set('lista', list)
  if (search) params.set('cauta', search)
  const query = params.toString()
  return query ? `/cereri?${query}` : '/cereri'
}

type LineLike = { kind: QuoteItemKind; label: string; quantity: number; unit: PriceUnit | null }

/** Unitățile care au plural în vorbire („2 paleți”, „3 saci”); restul sunt prescurtări („2 kg”, „40 m²”). */
const UNIT_PLURALS: Partial<Record<PriceUnit, string>> = { sac: 'saci', set: 'seturi', palet: 'paleți' }

/** Cantitatea cu unitatea: „20 buc”, „2 kg”, „40 m²”, „2 paleți”. */
export const quantityText = (line: Pick<LineLike, 'kind' | 'quantity' | 'unit'>): string => {
  if (line.kind === 'lumber') return `${formatNumber(line.quantity)} buc`
  const unit = line.unit ?? 'buc'
  const plural = line.quantity !== 1 ? UNIT_PLURALS[unit] : undefined
  return `${formatNumber(line.quantity)} ${plural ?? UNIT_SHORT_LABELS[unit].replace(/\.$/, '')}`
}

/** Un rând pe scurt: „Dulap 5 × 15 cm · 4 m × 20 buc”, „Pavele 6 cm · 40 m²”. */
export const lineSummary = (line: LineLike): string =>
  line.kind === 'lumber' ? `${line.label} × ${quantityText(line)}` : `${line.label} · ${quantityText(line)}`

/** „a 2-a”, „a 4-a” (prima e „Prima cerere”). */
export const ordinalRequest = (number: number): string => (number <= 1 ? 'Prima cerere' : `a ${number}-a cerere`)

/** Ce știm despre om, pe scurt: „Client vechi · a 4-a cerere”, „Firmă · a 2-a cerere”, „Prima cerere”. */
export const historyText = (item: {
  customerId: number | null
  customerKind: string | null
  customerRequestNumber: number | null
}): string => {
  if (item.customerId === null) return 'Fără client: de verificat'
  const number = item.customerRequestNumber ?? 1
  const who = item.customerKind === 'company' ? 'Firmă' : number > 1 ? 'Client vechi' : null
  return [who, number > 1 ? ordinalRequest(number) : 'Prima cerere'].filter(Boolean).join(' · ')
}

/** Când, cum contează în lista aleasă: „acum 12 minute”, „oferta trimisă acum 2 zile”. */
export const whenText = (
  item: { createdAt: Date; stageChangedAt: Date; offerSentAt: Date | null; stage: string },
  list: RequestList,
  now: Date,
): string => {
  if (list === 'asteapta' || (list === 'toate' && item.stage === 'asteapta')) {
    return item.offerSentAt ? `oferta trimisă ${formatAgo(item.offerSentAt, now)}` : `de ${formatAgo(item.stageChangedAt, now)}`
  }
  if (list === 'sunat') return formatAgo(item.createdAt, now)
  if (list === 'oferta') return `ați vorbit ${formatAgo(item.stageChangedAt, now)}`
  return formatWhen(item.createdAt, now)
}

/** Rândul de sub produse: volumul, poza, livrarea, ultima notiță, oferta trimisă. */
export const extraText = (item: {
  totalVolumeM3: number
  fileCount: number
  delivery: DeliveryMode
  lastNote: { text: string } | null
  offerSentVia: 'email' | 'whatsapp' | null
  offerTotalBani: number | null
  stage: string
}): string => {
  const parts: string[] = []
  if (item.totalVolumeM3 > 0) parts.push(`${formatVolume(item.totalVolumeM3)} în total`)
  if (item.fileCount > 0) parts.push(item.fileCount === 1 ? 'a atașat o poză cu lista' : `${item.fileCount} fișiere atașate`)
  if (item.delivery !== 'pickup') parts.push(`vrea ${DELIVERY_LABELS[item.delivery].replace(/^L/, 'l')}`)
  if (item.stage === 'asteapta' && item.offerSentVia) {
    parts.push(
      `trimisă ${OFFER_CHANNEL_LABELS[item.offerSentVia]}${item.offerTotalBani !== null ? ` · ${formatLei(item.offerTotalBani)}` : ''}`,
    )
  }
  if (item.lastNote) {
    const text = item.lastNote.text.replace(/\s+/g, ' ').trim()
    parts.push(`notiță: „${text.length > 90 ? `${text.slice(0, 89)}…` : text}”`)
  }
  const sentence = parts.join(' · ')
  return sentence ? sentence.charAt(0).toUpperCase() + sentence.slice(1) : ''
}

// ——— Căsuțele de preț și cantitate ———

/** Bani → ce apare în căsuța de preț: „1.450”, „12,5”; gol fără preț. */
export const leiInput = (bani: number | null | undefined): string =>
  bani === null || bani === undefined ? '' : formatNumber(bani / 100, 2)

/** Cantitatea în căsuță: „20”, „2,5”. */
export const quantityInput = (quantity: number): string => formatNumber(quantity, 3)

/**
 * Ce a scris omul într-o căsuță de preț: bani, null (gol = fără preț) sau `undefined` dacă nu se poate
 * citi (atunci căsuța e marcată și nu se salvează).
 */
export const readLei = (text: string): number | null | undefined => parsePriceBani(text)

// ——— Totalul, refăcut în browser ———

export type LiveLine = {
  id: number
  kind: QuoteItemKind
  label: string
  thicknessCm: number | null
  widthCm: number | null
  lengthM: number | null
  quantity: number
  unitPriceBani: number | null
  priceBasis: PriceBasis
  /** Prețul standard (reducerea); null = fără. */
  listUnitPriceBani?: number | null
}

/**
 * Ce scrie omul acum, încă nesalvat: prețul, cantitatea, felul prețului și prețul standard pe rânduri,
 * transportul, livrarea.
 */
export type OfferDrafts = {
  prices: Record<number, string>
  quantities: Record<number, string>
  bases: Record<number, PriceBasis>
  listPrices?: Record<number, string>
  deliveryCost?: string
  delivery?: DeliveryMode
}

export const EMPTY_DRAFTS: OfferDrafts = { prices: {}, quantities: {}, bases: {}, listPrices: {} }

/** Sunt prețuri, cantități sau alte căsuțe ale rândurilor încă nesalvate. */
export const hasLineDrafts = (drafts: OfferDrafts): boolean =>
  [drafts.prices, drafts.quantities, drafts.bases, drafts.listPrices ?? {}].some((record) => Object.keys(record).length > 0)

/**
 * Totalul ofertei din rândurile salvate plus ce scrie omul acum (ca pe ecranul aprobat: „Totalul se face
 * singur”), cu reducerea (prețul standard). Un preț care nu se poate citi lasă rândul fără valoare; un preț
 * standard care nu se poate citi, fără reducere.
 */
export const liveQuote = (
  lines: readonly LiveLine[],
  drafts: OfferDrafts,
  saved: { delivery: DeliveryMode; deliveryCostBani: number | null },
) => {
  const items = lines.map((line) => {
    const priceText = drafts.prices[line.id]
    const quantityTextDraft = drafts.quantities[line.id]
    const listText = drafts.listPrices?.[line.id]
    const price = priceText === undefined ? line.unitPriceBani : (readLei(priceText) ?? null)
    const listPrice = listText === undefined ? (line.listUnitPriceBani ?? null) : (readLei(listText) ?? null)
    const quantity = quantityTextDraft === undefined ? line.quantity : (parseQuantity(quantityTextDraft) ?? line.quantity)
    return { ...line, unitPriceBani: price, listUnitPriceBani: listPrice, quantity, priceBasis: drafts.bases[line.id] ?? line.priceBasis }
  })
  const delivery = drafts.delivery ?? saved.delivery
  const costText = drafts.deliveryCost
  const deliveryCostBani = costText === undefined ? saved.deliveryCostBani : (readLei(costText) ?? null)
  const transportBani = chargedTransportBani(delivery, deliveryCostBani)
  return { ...computeQuote(items, transportBani), transportBani, delivery, deliveryCostBani }
}

// ——— Salvarea automată (coada de pe pagina cererii) ———

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error'

/** O salvare: cu versiunea de acum (`versioned`, implicit) sau fără (notițe, fișiere: nu suprascriu nimic). */
export type SaveWork<T extends { version: number }> = (version: number) => Promise<Result<T>>

export const SAVE_OFFLINE = 'Nu am putut salva: serverul nu răspunde. Verifică internetul și încearcă din nou.'

/**
 * Coada salvărilor de pe pagina cererii, fără React (se poate testa): salvările pleacă una după alta, fiecare
 * cu versiunea întoarsă de cea dinainte. După un „altcineva a schimbat cererea”, nicio salvare nu mai pleacă
 * (ar scrie peste ce n-a văzut omul) până nu se reîncarcă pagina. O salvare fără versiune (notiță, fișier)
 * după care versiunea a sărit peste una (a schimbat și altcineva între timp) duce tot acolo.
 */
export const createSaveQueue = (
  initialVersion: number,
  events: { status?: (status: SaveStatus) => void; pending?: (delta: number) => void; conflict?: (message: string) => void } = {},
) => {
  let version = initialVersion
  let conflict: string | null = null
  let chain: Promise<unknown> = Promise.resolve()

  const stop = (message: string) => {
    conflict = message
    events.conflict?.(message)
  }

  const save = <T extends { version: number }>(work: SaveWork<T>, options: { versioned?: boolean } = {}): Promise<Result<T>> => {
    if (conflict) return Promise.resolve({ ok: false, error: { code: 'conflict', message: conflict } })
    events.pending?.(1)
    events.status?.('saving')
    const run = chain.then(async (): Promise<Result<T>> => {
      if (conflict) return { ok: false, error: { code: 'conflict', message: conflict } }
      const expected = version
      let result: Result<T>
      try {
        result = await work(version)
      } catch {
        result = { ok: false, error: { code: 'invalid', message: SAVE_OFFLINE } }
      }
      if (result.ok) {
        if (options.versioned === false && result.data.version !== expected + 1) stop(REQUEST_CONFLICT)
        version = Math.max(version, result.data.version)
        events.status?.('saved')
      } else {
        events.status?.('error')
        if (result.error.code === 'conflict' && result.error.message === REQUEST_CONFLICT) stop(result.error.message)
      }
      return result
    })
    chain = run.catch(() => undefined).finally(() => events.pending?.(-1))
    return run
  }

  return {
    save,
    /** Pagina s-a refăcut de pe server: versiunea de acolo, dacă e mai nouă. */
    syncServerVersion: (serverVersion: number) => {
      if (serverVersion > version) version = serverVersion
    },
    currentVersion: () => version,
    conflict: () => conflict,
  }
}

/** Ciorna unei căsuțe se șterge doar dacă e încă textul trimis (dacă omul a scris altceva între timp, rămâne). */
export const withoutDraftIfSame = <T,>(record: Record<number, T>, id: number, sent: T | undefined): Record<number, T> => {
  if (record[id] !== sent) return record
  const next = { ...record }
  delete next[id]
  return next
}

/**
 * Cu ce se compară o căsuță salvată la ieșire, ca să știm dacă s-a schimbat ceva: ultima valoare trimisă de
 * noi (încă în drum, sau salvată și pagina n-a adus-o încă), altfel cea de pe pagină. Fără asta, un text
 * readus la valoarea veche cât pleca cel nou („B”, apoi iar „A”) se compara cu „A” de pe pagina încă
 * neîmprospătată, părea neschimbat și se pierdea. Pagina „a adus-o” când versiunea ei ajunge la cea a
 * salvării noastre. Valorile vin deja aduse la aceeași formă (fără spații la capete, lei în bani).
 */
export const createSentValues = () => {
  const sending = new Map<string, { value: string; token: number }>()
  const saved = new Map<string, { value: string; version: number }>()
  let tokens = 0
  return {
    baseline: (field: string, onPage: string, pageVersion: number): string => {
      const inFlight = sending.get(field)
      if (inFlight) return inFlight.value
      const mine = saved.get(field)
      return mine && mine.version > pageVersion ? mine.value : onPage
    },
    /** Pleacă o salvare; semnul întors merge la `done`. */
    send: (field: string, value: string): number => {
      tokens += 1
      sending.set(field, { value, token: tokens })
      return tokens
    },
    /** S-a terminat o salvare: cu versiunea cererii după ea, sau null dacă n-a reușit. */
    done: (field: string, token: number, value: string, version: number | null) => {
      if (version !== null) saved.set(field, { value, version })
      if (sending.get(field)?.token === token) sending.delete(field)
    },
    /**
     * O salvare a mai multor rânduri deodată (reducerea în procente, „Scoate reducerea”, prețurile din
     * catalog) sau una care a schimbat și alt câmp (felul prețului golește prețul standard): valoarea de pe
     * server după ea, ca un text scris înapoi la valoarea de dinainte să nu pară neschimbat.
     */
    record: (field: string, value: string, version: number) => {
      const mine = saved.get(field)
      if (!mine || mine.version < version) saved.set(field, { value, version })
    },
  }
}

export type SentValues = ReturnType<typeof createSentValues>

/** Ce a schimbat omul la contact și încă nu s-a confirmat salvat: o salvare nouă pleacă de la ele. */
export const mergeContactEdits = <T extends object>(edited: Partial<T>, patch: Partial<T>): Partial<T> => ({ ...edited, ...patch })

/**
 * După o salvare reușită, câmpurile trimise ies din „schimbate” (dacă omul nu le-a schimbat din nou între
 * timp), ca o salvare de mai târziu să plece de la ce e pe server, nu de la o valoare veche a noastră.
 * După una nereușită, ies și ele (nu se mai trimit pe tăcute).
 */
export const settleContactEdits = <T extends object>(edited: Partial<T>, sent: Partial<T>): Partial<T> => {
  const next = { ...edited }
  for (const key of Object.keys(sent) as (keyof T)[]) {
    if (next[key] === sent[key]) delete next[key]
  }
  return next
}
