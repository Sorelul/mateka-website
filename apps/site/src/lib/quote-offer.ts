/**
 * Oferta trimisă clientului din admin: valoarea pe fiecare rând, totalul, ce mai lipsește ca
 * oferta să poată pleca și textul ei (email HTML, text simplu, mesaj de WhatsApp).
 *
 * Modul pur: îl folosesc hook-ul colecției, endpoint-ul din admin și scripturile, deci nu are voie
 * să importe `server-only` sau `next/*`.
 */
import type { QuoteRequest, SiteSetting } from '@/payload-types'

import { toE164 } from './contact'
import {
  cell,
  clientFooterHtml,
  COLOR,
  escapeHtml,
  headCell,
  layout,
  paragraph,
  table,
  title,
  withBreaks,
} from './email-html'
import { formatVolume, pieceVolumeM3, roundVolume } from './lumber'
import { formatPrice, PRICE_UNIT_LABEL } from './product-labels'
import { DELIVERY_LABEL } from './quote-emails'

type QuoteItem = NonNullable<QuoteRequest['items']>[number]

/** Câmpurile unui rând de care depinde calculul; așa merge și cu datele încă nesalvate din hook. */
type ItemForTotals = Pick<
  QuoteItem,
  'kind' | 'thicknessCm' | 'widthCm' | 'lengthM' | 'quantity' | 'unitPrice' | 'priceBasis'
>

const DAY_MS = 24 * 60 * 60 * 1000

const roundMoney = (value: number): number => Math.round(value * 100) / 100

/** Volumul unui rând de cherestea, calculat din dimensiuni; null dacă lipsește vreuna. */
export const lumberVolume = (item: ItemForTotals): number | null => {
  const { thicknessCm, widthCm, lengthM, quantity } = item
  if (!thicknessCm || !widthCm || !lengthM || !quantity) return null
  return roundVolume(pieceVolumeM3(thicknessCm, widthCm, lengthM) * quantity)
}

const pricedPerCubicMeter = (item: Pick<QuoteItem, 'kind' | 'priceBasis'>): boolean =>
  item.kind === 'lumber' && (item.priceBasis ?? 'm3') === 'm3'

/**
 * Valoarea unui rând: preț × m³ sau preț × bucăți la cherestea, preț × cantitate la produse.
 * Se pornește de la volumul deja rotunjit, ca clientul să poată reface calculul din ofertă.
 */
const lineTotalOf = (item: ItemForTotals, volumeM3: number | null): number | null => {
  if (typeof item.unitPrice !== 'number') return null
  if (pricedPerCubicMeter(item)) return volumeM3 ? roundMoney(volumeM3 * item.unitPrice) : null
  return item.quantity ? roundMoney(item.quantity * item.unitPrice) : null
}

/**
 * Transportul care intră în total: doar la livrare. La „ridică de la depozit” nu se pune, chiar dacă
 * a rămas o sumă în câmp (de exemplu după ce clientul s-a răzgândit). Aceeași regulă o folosesc și
 * calculul totalului, și textul ofertei, ca rândurile să dea mereu totalul.
 */
export const chargedTransport = (
  delivery: QuoteRequest['delivery'] | null | undefined,
  deliveryCost: number | null | undefined,
): number => (delivery && delivery !== 'pickup' ? (deliveryCost ?? 0) : 0)

/**
 * Recalculează volumele, valoarea pe rând, totalurile de cherestea și totalul ofertei (rânduri +
 * transport). Totalul rămâne null până are preț fiecare rând. Nu se bazează pe ce vine din formular.
 */
export const computeQuote = <T extends ItemForTotals>(items: T[], transport: number) => {
  const computed = items.map((item) => {
    const volumeM3 = item.kind === 'lumber' ? lumberVolume(item) : null
    return { ...item, volumeM3, lineTotal: lineTotalOf(item, volumeM3) }
  })
  const lumber = computed.filter((item) => item.kind === 'lumber')
  const allPriced = computed.length > 0 && computed.every((item) => item.lineTotal !== null)
  return {
    items: computed,
    totalPieces: lumber.reduce((sum, item) => sum + (item.quantity ?? 0), 0),
    totalVolumeM3: roundVolume(lumber.reduce((sum, item) => sum + (item.volumeM3 ?? 0), 0)),
    offerTotal: allPriced
      ? roundMoney(computed.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0) + transport)
      : null,
  }
}

/** Ce mai trebuie completat în admin ca oferta să poată pleca. Listă goală = gata. */
export const offerProblems = (request: QuoteRequest): string[] => {
  const items = request.items ?? []
  const problems: string[] = []
  if (items.length === 0) {
    problems.push('Cererea nu are niciun rând. Adaugă rândurile mai sus (din poză sau de la telefon) și pune prețurile.')
  }
  items.forEach((item, index) => {
    const row = `Rândul ${index + 1} (${item.label || 'fără descriere'})`
    if (typeof item.unitPrice !== 'number') problems.push(`${row} nu are preț.`)
    else if (item.lineTotal == null) problems.push(`${row} nu are dimensiunile complete pentru prețul pe m³.`)
  })
  if (request.delivery !== 'pickup' && typeof request.offer?.deliveryCost !== 'number') {
    problems.push('Completează transportul (pune 0 dacă e gratuit).')
  }
  return problems
}

// ——— Textul ofertei ———

type OfferInput = { request: QuoteRequest; settings: SiteSetting; siteUrl: string; now: Date }

export type OfferContent = { subject: string; html: string; text: string; whatsappText: string; validUntil: Date | null }

const dayFormatter = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeZone: 'Europe/Bucharest' })

const unitOf = (item: QuoteItem): string => {
  if (item.kind === 'lumber') return pricedPerCubicMeter(item) ? 'm³' : 'buc.'
  const product = item.product && typeof item.product === 'object' ? item.product : null
  return product?.priceUnit ? PRICE_UNIT_LABEL[product.priceUnit] : 'buc.'
}

/** „20 buc. (0,300 m³) × 1.800,00 lei/m³”, „2 × 45,00 lei/sac”. */
const itemDetail = (item: QuoteItem): string => {
  const price = `${formatPrice(item.unitPrice ?? 0)}/${unitOf(item)}`
  return item.kind === 'lumber'
    ? `${item.quantity} buc. (${formatVolume(item.volumeM3 ?? 0)}) × ${price}`
    : `${item.quantity} × ${price}`
}

export const buildOffer = ({ request, settings, siteUrl, now }: OfferInput): OfferContent => {
  const items = request.items ?? []
  const total = request.offer?.total ?? 0
  const hasTransport = request.delivery !== 'pickup'
  const transport = chargedTransport(request.delivery, request.offer?.deliveryCost)
  const validUntil = request.offer?.validDays ? new Date(now.getTime() + request.offer.validDays * DAY_MS) : null
  const phones = (settings.phones ?? []).map((phone) => phone.number).filter(Boolean)
  const note = request.offer?.note?.trim() || ''
  const address = settings.address || 'Str. Taberei 47, Tulcea'

  const subject = `Oferta ta de la Mateka Pro Distribution · ${formatPrice(total)}`
  const transportValue = transport ? formatPrice(transport) : 'gratuit'
  const deliveryText =
    request.delivery === 'pickup'
      ? `Ridici marfa de la depozit (${address}).`
      : `${DELIVERY_LABEL[request.delivery]}: ${request.address ?? ''}.`
  const validText = validUntil ? `Oferta e valabilă până pe ${dayFormatter.format(validUntil)}.` : ''
  const phoneList = phones.join(' sau ')
  const emailOrderText = settings.email
    ? `Pentru comandă, răspunde la acest email${phones.length ? ` sau sună-ne la ${phoneList}` : ''}.`
    : phones.length
      ? `Pentru comandă, sună-ne la ${phoneList}.`
      : ''
  const whatsappOrderText = `Pentru comandă, răspunde aici${phones.length ? ` sau sună-ne la ${phoneList}` : ''}.`

  // ——— Email HTML ———
  const muted = (content: string) => `<br><span style="color:${COLOR.muted};font-size:13px">${content}</span>`
  const valueCell = (content: string, style = '') => cell(content, `text-align:right;white-space:nowrap;vertical-align:top;${style}`)
  const rows = items
    .map((item) => `<tr>${cell(escapeHtml(item.label ?? '') + muted(escapeHtml(itemDetail(item))))}${valueCell(formatPrice(item.lineTotal ?? 0))}</tr>`)
    .join('')
  const transportRow = hasTransport ? `<tr>${cell('Transport')}${valueCell(transportValue)}</tr>` : ''
  const totalRow = `<tr>${cell('<strong>Total, cu TVA</strong>', 'border-bottom:0;font-size:17px')}${valueCell(`<strong>${formatPrice(total)}</strong>`, 'border-bottom:0;font-size:17px')}</tr>`

  const body = [
    title(`Oferta pentru ${escapeHtml(request.name)}`),
    paragraph('Îți mulțumim pentru cerere. Mai jos sunt prețurile pentru lista ta; toate includ TVA.'),
    table(headCell('Produs') + headCell('Valoare', 'text-align:right'), rows + transportRow + totalRow),
    note ? paragraph(withBreaks(note), `padding:12px 14px;background:${COLOR.paper};border-radius:6px`) : '',
    paragraph(`<strong>${escapeHtml(deliveryText)}</strong>`),
    validText ? paragraph(escapeHtml(validText)) : '',
    emailOrderText ? paragraph(escapeHtml(emailOrderText)) : '',
  ].join('')
  const footer = clientFooterHtml(settings, siteUrl, 'Primești acest email pentru că ai cerut o ofertă de la noi.')

  // ——— Text simplu (email) și WhatsApp: aceleași rânduri ———
  const lines = (bold: (value: string) => string, orderText: string): string =>
    [
      `Bună ziua, ${request.name}! Oferta Mateka Pro Distribution pentru lista ta:`,
      '',
      ...items.map((item) => `• ${item.label}: ${itemDetail(item)} = ${formatPrice(item.lineTotal ?? 0)}`),
      ...(hasTransport ? [`Transport: ${transportValue}`] : []),
      '',
      bold(`Total: ${formatPrice(total)} (cu TVA)`),
      '',
      ...(note ? [note, ''] : []),
      deliveryText,
      ...(validText ? [validText] : []),
      ...(orderText ? [orderText] : []),
    ].join('\n')

  return {
    subject,
    html: layout(subject, body, footer),
    text: `${lines((value) => value, emailOrderText)}\n\nMateka Pro Distribution · ${address} · ${siteUrl}`,
    whatsappText: lines((value) => `*${value}*`, whatsappOrderText),
    validUntil,
  }
}

/** Un link wa.me prea lung nu se mai deschide; peste limită, textul se copiază și se deschide doar chatul. */
const WHATSAPP_URL_LIMIT = 2000

export const whatsappLinks = (phone: string, text: string): { chatUrl: string; url: string | null } => {
  const chatUrl = `https://wa.me/${toE164(phone).slice(1)}`
  const url = `${chatUrl}?text=${encodeURIComponent(text)}`
  return { chatUrl, url: url.length <= WHATSAPP_URL_LIMIT ? url : null }
}

/** Ce primește panoul din admin ca să arate oferta înainte de trimitere. */
export type OfferPreview = {
  updatedAt: string
  status: QuoteRequest['status']
  total: number | null
  problems: string[]
  email: string | null
  subject: string
  html: string
  whatsappText: string
  whatsappUrl: string | null
  whatsappChatUrl: string
  sentAt: string | null
  sentVia: 'email' | 'whatsapp' | null
  /** real: pleacă prin Resend; simulated: local, fără cheie, doar se scrie în consolă; missing: producție fără cheie. */
  emailMode: 'real' | 'simulated' | 'missing'
}
