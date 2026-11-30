/**
 * Textele emailurilor cererilor (HTML pentru clienții de email + text simplu) și al ofertei pe WhatsApp,
 * mutate din site-ul cu Payload (quote-emails.ts și quote-offer.ts, scoase în valul 3), cu aceleași cuvinte:
 * - anunțul pentru depozit (cerere nouă de pe site), cu linkul spre cerere în admin;
 * - confirmarea pentru client: ce am primit, fără niciun preț (prețul de la „Cere ofertă” e intern);
 * - oferta (email și WhatsApp), din exact ce se păstrează în `quote_offer_sends`.
 * Doar construiesc textul; trimiterea e în requests-site.ts (prin coadă) și requests-offer.ts (direct).
 * Doar pe server (piesele de HTML vin din ../email).
 */
import type { DeliveryMode, OfferSendContent, OfferSendItem, PriceUnit, QuoteItemKind, QuoteRequestSource, SitePhone } from '@mateka/db/values'

import { button, COLOR, escapeHtml, FONT, layout, paragraph, title } from '../email'
import { countRo, formatLei, formatNumber, formatVolume, TIME_ZONE } from '../format'
import { DELIVERY_LABELS, discountTotals, formatLineVolume, hasDiscount, linePriceUnitLabel } from '../forms/requests'
import { normalizePhone, toE164 } from '../search'

export type QuoteEmail = { subject: string; html: string; text: string }

/** Datele de pe site de care au nevoie emailurile (`site_settings`). */
export type EmailSettings = {
  address: string | null
  phones: SitePhone[]
  email: string | null
  openingHours: string[]
  responseTime: string | null
}

export const DEFAULT_EMAIL_SETTINGS: EmailSettings = { address: null, phones: [], email: null, openingHours: [], responseTime: null }

/** Adresa depozitului când nu e scrisă în „Date de pe site”. */
const DEFAULT_ADDRESS = 'Str. Taberei 47, Tulcea'

/** Cererea, cum o văd emailurile de la intrare. */
export type EmailRequest = {
  id: number
  name: string
  phone: string
  email: string | null
  delivery: DeliveryMode
  address: string | null
  message: string | null
  needsHelp: boolean
  projectNote: string | null
  smallOrderConfirmed: boolean
  createdAt: Date
  source: QuoteRequestSource | null
  totalPieces: number
  totalVolumeM3: number
}

/** Un rând, fără preț: emailurile de la intrare nu arată prețuri. */
export type EmailLine = {
  kind: QuoteItemKind
  label: string
  quantity: number
  unit: PriceUnit | null
  volumeM3: number | null
  /** Adresa produsului pe site, pentru link (doar produsele care se văd pe site). */
  productSlug: string | null
}

// ——— Bucăți de HTML (tabele, stiluri inline: Gmail și Outlook ignoră <style>) ———

const withBreaks = (value: string): string => escapeHtml(value).replace(/\r?\n/g, '<br>')

const cell = (content: string, style = ''): string =>
  `<td style="padding:10px 12px;border-bottom:1px solid ${COLOR.line};font-family:${FONT};font-size:15px;line-height:1.4;color:${COLOR.ink};${style}">${content}</td>`

const headCell = (content: string, style = ''): string =>
  `<th style="padding:8px 12px;border-bottom:2px solid ${COLOR.ink};font-family:${FONT};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;text-align:left;color:${COLOR.muted};${style}">${content}</th>`

const table = (head: string, rows: string): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`

const heading = (content: string): string =>
  `<h2 style="margin:28px 0 10px;font-family:${FONT};font-size:18px;line-height:1.3;color:${COLOR.ink}">${content}</h2>`

const telHref = (phone: string): string => `tel:${toE164(phone)}`

/** Subsolul emailurilor către clienți: adresa, programul, site-ul și de ce primesc emailul. */
const clientFooterHtml = (settings: EmailSettings, siteUrl: string, reason: string): string =>
  [
    escapeHtml(settings.address || DEFAULT_ADDRESS),
    settings.openingHours.length > 0 ? ` · ${settings.openingHours.map(escapeHtml).join(', ')}` : '',
    ` · <a href="${escapeHtml(siteUrl)}" style="color:${COLOR.muted}">${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))}</a>`,
    `<br>${escapeHtml(reason)}`,
  ].join('')

const sitePhones = (settings: EmailSettings): string[] => settings.phones.map((phone) => phone.number.trim()).filter(Boolean)

const receivedFormatter = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeStyle: 'short', timeZone: TIME_ZONE })
const dayFormatter = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'long', timeZone: TIME_ZONE })

/** „6 decembrie 2026” (ziua din România). */
export const formatLongDate = (date: Date): string => dayFormatter.format(date)

// ——— Ce a cerut clientul (fără prețuri) ———

/** „2 dimensiuni de cherestea (40 de bucăți, 0,300 m³)”, „un produs”: și în răspunsul formularului de pe site. */
export const quoteSummaryParts = (input: {
  items: readonly { kind: QuoteItemKind }[]
  totalPieces: number
  totalVolumeM3: number
}): string[] => {
  const lumberCount = input.items.filter((item) => item.kind === 'lumber').length
  const productCount = input.items.filter((item) => item.kind === 'product').length
  const parts: string[] = []
  if (lumberCount > 0) {
    parts.push(
      `${countRo(lumberCount, 'o dimensiune', 'dimensiuni')} de cherestea (${countRo(input.totalPieces, 'o bucată', 'bucăți')}, ${formatVolume(input.totalVolumeM3)})`,
    )
  }
  if (productCount > 0) parts.push(countRo(productCount, 'un produs', 'produse'))
  return parts
}

const productUrl = (line: EmailLine, siteUrl: string): string | null =>
  line.productSlug ? `${siteUrl}/produs/${line.productSlug}` : null

const quantityText = (line: EmailLine): string => formatNumber(line.quantity)

const lumberTableHtml = (request: EmailRequest, lines: readonly EmailLine[]): string => {
  const items = lines.filter((line) => line.kind === 'lumber')
  if (items.length === 0) return ''
  const rows = items
    .map(
      (line) =>
        `<tr>${cell(escapeHtml(line.label))}${cell(quantityText(line), 'text-align:right;white-space:nowrap')}${cell(formatVolume(line.volumeM3 ?? 0), 'text-align:right;white-space:nowrap')}</tr>`,
    )
    .join('')
  const total = `<tr>${cell('<strong>Total</strong>', 'border-bottom:0')}${cell(`<strong>${request.totalPieces}</strong>`, 'text-align:right;border-bottom:0')}${cell(`<strong>${formatVolume(request.totalVolumeM3)}</strong>`, 'text-align:right;white-space:nowrap;border-bottom:0')}</tr>`
  return (
    heading('Cherestea') +
    table(headCell('Dimensiune') + headCell('Bucăți', 'text-align:right') + headCell('Volum', 'text-align:right'), rows + total)
  )
}

const productTableHtml = (lines: readonly EmailLine[], siteUrl: string): string => {
  const items = lines.filter((line) => line.kind === 'product')
  if (items.length === 0) return ''
  const rows = items
    .map((line) => {
      const url = productUrl(line, siteUrl)
      const label = url
        ? `<a href="${escapeHtml(url)}" style="color:${COLOR.ink}">${escapeHtml(line.label)}</a>`
        : escapeHtml(line.label)
      return `<tr>${cell(label)}${cell(quantityText(line), 'text-align:right;white-space:nowrap')}</tr>`
    })
    .join('')
  return heading('Alte produse') + table(headCell('Produs') + headCell('Cantitate', 'text-align:right'), rows)
}

const lumberLinesText = (request: EmailRequest, lines: readonly EmailLine[]): string[] => {
  const items = lines.filter((line) => line.kind === 'lumber')
  if (items.length === 0) return []
  return [
    'CHERESTEA',
    ...items.map((line) => `- ${line.label}: ${quantityText(line)} buc., ${formatVolume(line.volumeM3 ?? 0)}`),
    `Total: ${request.totalPieces} buc., ${formatVolume(request.totalVolumeM3)}`,
    '',
  ]
}

const productLinesText = (lines: readonly EmailLine[]): string[] => {
  const items = lines.filter((line) => line.kind === 'product')
  if (items.length === 0) return []
  return ['ALTE PRODUSE', ...items.map((line) => `- ${line.label}: ${quantityText(line)}`), '']
}

const deliveryLine = (request: Pick<EmailRequest, 'delivery' | 'address'>): string =>
  request.address ? `${DELIVERY_LABELS[request.delivery]}, ${request.address}` : DELIVERY_LABELS[request.delivery]

// ——— Anunțul pentru depozit ———

export type DepotEmailInput = {
  request: EmailRequest
  lines: readonly EmailLine[]
  siteUrl: string
  /** Adresa adminului (ADMIN_URL); fără ea, emailul nu are butonul spre cerere. */
  adminUrl: string | null
  hasAttachment: boolean
}

/** Linkul spre cerere în adminul nou: `<ADMIN_URL>/cereri/<id>`. */
export const adminRequestUrl = (adminUrl: string | null, requestId: number): string | null =>
  adminUrl ? `${adminUrl.replace(/\/+$/, '')}/cereri/${requestId}` : null

export const depotNotificationEmail = ({ request, lines, siteUrl, adminUrl, hasAttachment }: DepotEmailInput): QuoteEmail => {
  const parts = quoteSummaryParts({ items: lines, totalPieces: request.totalPieces, totalVolumeM3: request.totalVolumeM3 })
  if (hasAttachment) parts.push('poză cu lista')
  if (request.needsHelp) parts.push('vrea ajutor cu lista')
  const subject = `Cerere nouă: ${request.name} · ${parts.join(', ') || 'fără produse'}`
  const requestUrl = adminRequestUrl(adminUrl, request.id)
  const receivedAt = receivedFormatter.format(request.createdAt)
  const delivery = deliveryLine(request)
  const source = request.source
  const campaign = [source?.utmSource, source?.utmMedium, source?.utmCampaign].filter(Boolean).join(' / ')

  const details = [
    ['Telefon', `<a href="${telHref(request.phone)}" style="color:${COLOR.ink};font-size:20px;font-weight:bold">${escapeHtml(request.phone)}</a>`],
    ...(request.email
      ? [['Email', `<a href="mailto:${escapeHtml(request.email)}" style="color:${COLOR.ink}">${escapeHtml(request.email)}</a>`]]
      : []),
    ['Marfa', escapeHtml(delivery)],
  ]
  const detailsHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 8px">${details
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;width:90px;vertical-align:top;font-family:${FONT};font-size:13px;color:${COLOR.muted}">${label}</td><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:${COLOR.ink}">${value}</td></tr>`,
    )
    .join('')}</table>`
  const box = (content: string) => paragraph(content, `padding:12px 14px;background:${COLOR.paper};border-radius:6px`)

  const body = [
    `<h1 style="margin:0 0 4px;font-family:${FONT};font-size:24px;line-height:1.25;color:${COLOR.ink}">${escapeHtml(request.name)} a cerut o ofertă</h1>`,
    paragraph(escapeHtml(receivedAt), `color:${COLOR.muted};font-size:13px`),
    detailsHtml,
    request.needsHelp
      ? heading('Vrea ajutor cu lista') + (request.projectNote ? box(`<strong>Ce construiește:</strong> ${withBreaks(request.projectNote)}`) : '')
      : '',
    request.smallOrderConfirmed ? paragraph('A confirmat în formular că vrea doar atât.') : '',
    request.message ? heading('Mesajul clientului') + box(withBreaks(request.message)) : '',
    lumberTableHtml(request, lines),
    productTableHtml(lines, siteUrl),
    hasAttachment ? paragraph('<strong>Clientul a trimis și o poză cu lista. E atașată la acest email.</strong>') : '',
    requestUrl ? button(requestUrl, 'Deschide cererea în admin') : '',
  ].join('')

  const footer = [
    'Primit de pe site',
    source?.page ? `, pagina ${escapeHtml(source.page)}` : '',
    campaign ? ` · campanie: ${escapeHtml(campaign)}` : '',
    request.email ? '. Dacă dai „Reply”, răspunsul ajunge la client.' : '.',
  ].join('')

  const text = [
    `${request.name} a cerut o ofertă (${receivedAt})`,
    '',
    `Telefon: ${request.phone}`,
    ...(request.email ? [`Email: ${request.email}`] : []),
    `Marfa: ${delivery}`,
    '',
    ...(request.needsHelp ? ['VREA AJUTOR CU LISTA', ...(request.projectNote ? [`Ce construiește: ${request.projectNote}`] : []), ''] : []),
    ...(request.smallOrderConfirmed ? ['A confirmat în formular că vrea doar atât.', ''] : []),
    ...(request.message ? ['MESAJUL CLIENTULUI', request.message, ''] : []),
    ...lumberLinesText(request, lines),
    ...productLinesText(lines),
    ...(hasAttachment ? ['Clientul a trimis și o poză cu lista (atașată).', ''] : []),
    ...(requestUrl ? [`Deschide cererea în admin: ${requestUrl}`] : []),
  ].join('\n')

  return { subject, html: layout(subject, body, footer), text }
}

// ——— Confirmarea pentru client (fără prețuri) ———

export type ClientEmailInput = {
  request: EmailRequest
  lines: readonly EmailLine[]
  settings: EmailSettings
  siteUrl: string
  hasAttachment: boolean
}

export const clientConfirmationEmail = ({ request, lines, settings, siteUrl, hasAttachment }: ClientEmailInput): QuoteEmail => {
  const subject = 'Am primit cererea ta de ofertă · Mateka Pro Distribution'
  const phones = sitePhones(settings)
  const when = settings.responseTime?.trim() || 'cât mai curând'
  const canReply = Boolean(settings.email)
  const lumberNote = lines.some((line) => line.kind === 'lumber') ? ' Prețul la cherestea se face pe m³, în funcție de cantitate.' : ''
  // Fără textul scris de client (telefon, adresă, mesaj, lucrare): emailul pleacă la adresa scrisă în
  // formular, deci n-ar trebui să poată duce mai departe textul altcuiva.
  const intro = `Te sunăm ${when}, la numărul lăsat în formular, cu prețul și disponibilitatea.${lumberNote}`
  const introHtml = escapeHtml(intro)
  const deliveryText = request.delivery === 'pickup' ? 'Ridici de la depozit.' : `${DELIVERY_LABELS[request.delivery]}.`
  const helpText = request.needsHelp ? 'Ne-ai spus ce vrei să construiești; facem lista împreună când te sunăm.' : ''
  const attachmentText = hasAttachment ? 'Ne-ai trimis și o poză cu lista; ne uităm pe ea când pregătim oferta.' : ''

  const phonesHtml = phones
    .map((phone) => `<a href="${telHref(phone)}" style="color:${COLOR.ink};font-weight:bold">${escapeHtml(phone)}</a>`)
    .join(' sau ')
  const changeLine = canReply
    ? `Dacă vrei să schimbi ceva, răspunde la acest email${phones.length ? ` sau sună-ne la ${phonesHtml}` : ''}.`
    : phones.length
      ? `Dacă vrei să schimbi ceva, sună-ne la ${phonesHtml}.`
      : ''
  const changeText = canReply
    ? `Dacă vrei să schimbi ceva, răspunde la acest email${phones.length ? ` sau sună-ne la ${phones.join(' sau ')}` : ''}.`
    : phones.length
      ? `Dacă vrei să schimbi ceva, sună-ne la ${phones.join(' sau ')}.`
      : ''

  const body = [
    `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:24px;line-height:1.25;color:${COLOR.ink}">Am primit cererea ta</h1>`,
    paragraph(introHtml),
    lumberTableHtml(request, lines),
    productTableHtml(lines, siteUrl),
    helpText ? paragraph(escapeHtml(helpText)) : '',
    attachmentText ? paragraph(escapeHtml(attachmentText)) : '',
    paragraph(`<strong>${escapeHtml(deliveryText)}</strong>`),
    changeLine ? paragraph(changeLine) : '',
  ].join('')

  const footer = clientFooterHtml(settings, siteUrl, 'Primești acest email pentru că ai trimis o cerere de ofertă pe site-ul nostru.')

  const text = [
    'Am primit cererea ta',
    '',
    intro,
    '',
    ...lumberLinesText(request, lines),
    ...productLinesText(lines),
    ...(helpText ? [helpText, ''] : []),
    ...(attachmentText ? [attachmentText, ''] : []),
    deliveryText,
    '',
    ...(changeText ? [changeText, ''] : []),
    `Mateka Pro Distribution · ${settings.address || DEFAULT_ADDRESS} · ${siteUrl}`,
  ].join('\n')

  return { subject, html: layout(subject, body, footer), text }
}

// ——— Oferta ———

export type OfferMessageInput = {
  /** Numele clientului, cum apare în salut. */
  name: string
  /** Ce primește clientul: rândurile cu prețuri, livrarea, transportul, mesajul (rândul din `quote_offer_sends`). */
  content: OfferSendContent
  totalBani: number
  settings: EmailSettings
  siteUrl: string
  now: Date
}

export type OfferMessages = {
  subject: string
  html: string
  text: string
  whatsappText: string
  /** Până când e bună oferta (acum + zilele), sau null fără zile. */
  validUntil: Date | null
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * Cum se arată prețul standard lângă cel plătit, la un rând cu reducere: în HTML tăiat (`<s>`), pe WhatsApp
 * tăiat (`~…~`), în textul simplu al emailului „(în loc de …)”. Primește textele gata scrise (și escapate,
 * în HTML).
 */
type StrikeStyle = (standard: string, price: string) => string

const strikeHtml: StrikeStyle = (standard, price) => `<s style="color:${COLOR.muted}">${standard}</s> ${price}`
const strikeWhatsapp: StrikeStyle = (standard, price) => `~${standard}~ ${price}`
const strikeText: StrikeStyle = (standard, price) => `${price} (în loc de ${standard})`

/** Valorile standard ale rândului, doar dacă arată o reducere (trimiterile vechi nu le au). */
const discountOf = (item: OfferSendItem): { unit: number; total: number } | null =>
  hasDiscount(item) && item.listLineTotalBani !== null && item.listLineTotalBani !== undefined
    ? { unit: item.listUnitPriceBani!, total: item.listLineTotalBani }
    : null

/**
 * „20 buc. (0,300 m³) × 1.800,00 lei/m³”, „2 × 45,00 lei/sac”; cu reducere, și prețul standard
 * (`strike`). `escape` se aplică textelor înainte de `strike` (HTML).
 */
const offerLineDetail = (item: OfferSendItem, strike: StrikeStyle, escape: (value: string) => string = (value) => value): string => {
  const unit = linePriceUnitLabel(item)
  const discount = discountOf(item)
  const charged = escape(`${formatLei(item.unitPriceBani)}/${unit}`)
  const price = discount ? strike(escape(`${formatLei(discount.unit)}/${unit}`), charged) : charged
  return item.kind === 'lumber'
    ? `${escape(`${formatNumber(item.quantity)} buc.${item.volumeM3 ? ` (${formatLineVolume(item.volumeM3)})` : ''}`)} × ${price}`
    : `${escape(formatNumber(item.quantity))} × ${price}`
}

/** Valoarea rândului; cu reducere, și valoarea la prețul standard (`strike`). */
const offerLineValue = (item: OfferSendItem, strike: StrikeStyle): string => {
  const discount = discountOf(item)
  return discount ? strike(formatLei(discount.total), formatLei(item.lineTotalBani)) : formatLei(item.lineTotalBani)
}

export const offerMessages = ({ name, content, totalBani, settings, siteUrl, now }: OfferMessageInput): OfferMessages => {
  const hasTransport = content.delivery !== 'pickup'
  const transport = hasTransport ? content.deliveryCostBani : 0
  const validUntil = content.validDays ? new Date(now.getTime() + content.validDays * DAY_MS) : null
  const phones = sitePhones(settings)
  const note = content.note?.trim() || ''
  const address = settings.address || DEFAULT_ADDRESS
  // Transportul nu are reducere: economia e doar din rânduri.
  const { discountBani } = discountTotals(content.items)
  const savingsText = discountBani > 0 ? `Economisești ${formatLei(discountBani)}.` : ''

  const subject = `Oferta ta de la Mateka Pro Distribution · ${formatLei(totalBani)}`
  const transportValue = transport ? formatLei(transport) : 'gratuit'
  const deliveryText =
    content.delivery === 'pickup'
      ? `Ridici marfa de la depozit (${address}).`
      : `${DELIVERY_LABELS[content.delivery]}: ${content.address ?? ''}.`
  const validText = validUntil ? `Oferta e valabilă până pe ${formatLongDate(validUntil)}.` : ''
  const phoneList = phones.join(' sau ')
  const emailOrderText = settings.email
    ? `Pentru comandă, răspunde la acest email${phones.length ? ` sau sună-ne la ${phoneList}` : ''}.`
    : phones.length
      ? `Pentru comandă, sună-ne la ${phoneList}.`
      : ''
  const whatsappOrderText = `Pentru comandă, răspunde aici${phones.length ? ` sau sună-ne la ${phoneList}` : ''}.`

  // ——— Email HTML ———
  const muted = (value: string) => `<br><span style="color:${COLOR.muted};font-size:13px">${value}</span>`
  const valueCell = (value: string, style = '') => cell(value, `text-align:right;white-space:nowrap;vertical-align:top;${style}`)
  const rows = content.items
    .map(
      (item) =>
        `<tr>${cell(escapeHtml(item.label) + muted(offerLineDetail(item, strikeHtml, escapeHtml)))}${valueCell(offerLineValue(item, strikeHtml))}</tr>`,
    )
    .join('')
  const transportRow = hasTransport ? `<tr>${cell('Transport')}${valueCell(transportValue)}</tr>` : ''
  const totalRow = `<tr>${cell('<strong>Total, cu TVA</strong>', `${savingsText ? '' : 'border-bottom:0;'}font-size:17px`)}${valueCell(`<strong>${formatLei(totalBani)}</strong>`, `${savingsText ? '' : 'border-bottom:0;'}font-size:17px`)}</tr>`
  const savingsRow = savingsText
    ? `<tr>${cell(`<strong>${escapeHtml(savingsText)}</strong>`, `border-bottom:0;color:${COLOR.accent}`)}${cell('', 'border-bottom:0')}</tr>`
    : ''

  const body = [
    title(`Oferta pentru ${escapeHtml(name)}`),
    paragraph('Îți mulțumim pentru cerere. Mai jos sunt prețurile pentru lista ta; toate includ TVA.'),
    table(headCell('Produs') + headCell('Valoare', 'text-align:right'), rows + transportRow + totalRow + savingsRow),
    note ? paragraph(withBreaks(note), `padding:12px 14px;background:${COLOR.paper};border-radius:6px`) : '',
    paragraph(`<strong>${escapeHtml(deliveryText)}</strong>`),
    validText ? paragraph(escapeHtml(validText)) : '',
    emailOrderText ? paragraph(escapeHtml(emailOrderText)) : '',
  ].join('')
  const footer = clientFooterHtml(settings, siteUrl, 'Primești acest email pentru că ai cerut o ofertă de la noi.')

  // ——— Text simplu (email) și WhatsApp: aceleași rânduri; prețul standard tăiat doar pe WhatsApp ———
  const lines = (bold: (value: string) => string, strike: StrikeStyle, orderText: string): string =>
    [
      `Bună ziua, ${name}! Oferta Mateka Pro Distribution pentru lista ta:`,
      '',
      ...content.items.map((item) => `• ${item.label}: ${offerLineDetail(item, strike)} = ${offerLineValue(item, strike)}`),
      ...(hasTransport ? [`Transport: ${transportValue}`] : []),
      '',
      bold(`Total: ${formatLei(totalBani)} (cu TVA)`),
      ...(savingsText ? [savingsText] : []),
      '',
      ...(note ? [note, ''] : []),
      deliveryText,
      ...(validText ? [validText] : []),
      ...(orderText ? [orderText] : []),
    ].join('\n')

  return {
    subject,
    html: layout(subject, body, footer),
    text: `${lines((value) => value, strikeText, emailOrderText)}\n\nMateka Pro Distribution · ${address} · ${siteUrl}`,
    whatsappText: lines((value) => `*${value}*`, strikeWhatsapp, whatsappOrderText),
    validUntil,
  }
}

/** Un link wa.me prea lung nu se mai deschide; peste limită, textul se copiază și se deschide doar chatul. */
export const WHATSAPP_URL_LIMIT = 2000

export type WhatsappLinks = {
  /** Chatul cu clientul, fără text. */
  chatUrl: string
  /** Chatul cu oferta scrisă deja; null dacă textul e prea lung pentru link (atunci se copiază). */
  url: string | null
}

/** Linkurile wa.me; null dacă telefonul clientului nu arată a număr. */
export const whatsappLinks = (phone: string, text: string): WhatsappLinks | null => {
  const digits = normalizePhone(phone)
  if (!digits) return null
  const chatUrl = `https://wa.me/${digits}`
  const url = `${chatUrl}?text=${encodeURIComponent(text)}`
  return { chatUrl, url: url.length <= WHATSAPP_URL_LIMIT ? url : null }
}
