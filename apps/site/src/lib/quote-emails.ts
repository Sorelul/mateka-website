/**
 * Emailurile trimise la o cerere de ofertă nouă: notificarea pentru depozit și confirmarea
 * pentru client. Doar construiesc textul (HTML + text simplu). Acum le folosește doar adminul vechi (Payload),
 * prin quote-offer.ts; cererile de pe site au emailurile în @mateka/core/services/requests-emails.
 */
import type { QuoteRequest, SiteSetting } from '@/payload-types'

import { telHref } from './contact'
import {
  button,
  cell,
  clientFooterHtml,
  COLOR,
  escapeHtml,
  FONT,
  headCell,
  heading,
  layout,
  paragraph,
  table,
  withBreaks,
} from './email-html'
import { countLabel, formatVolume } from './lumber'

export type QuoteEmail = { subject: string; html: string; text: string }

type QuoteItem = NonNullable<QuoteRequest['items']>[number]

type QuoteEmailInput = {
  request: QuoteRequest
  settings: SiteSetting
  siteUrl: string
  hasAttachment: boolean
}

export const DELIVERY_LABEL: Record<QuoteRequest['delivery'], string> = {
  pickup: 'Ridică de la depozit',
  city: 'Livrare în Tulcea',
  county: 'Livrare în județ',
}

const dateFormatter = new Intl.DateTimeFormat('ro-RO', {
  dateStyle: 'long',
  timeStyle: 'short',
  timeZone: 'Europe/Bucharest',
})

const lumberItemsOf = (request: QuoteRequest): QuoteItem[] => (request.items ?? []).filter((item) => item.kind === 'lumber')
const productItemsOf = (request: QuoteRequest): QuoteItem[] => (request.items ?? []).filter((item) => item.kind === 'product')

/** „2 dimensiuni de cherestea (40 de bucăți, 0,300 m³)”, „1 produs”: folosit și în mesajul de pe site. */
/** Începutul mesajului când clientul nu știe ce-i trebuie și ne-a spus ce construiește (vezi formularul). */
export const HELP_REQUEST_PREFIX = 'Vrea ajutor cu lista.'

export const quoteSummaryParts =(request: Pick<QuoteRequest, 'items' | 'totalPieces' | 'totalVolumeM3'>): string[] => {
  const items = request.items ?? []
  const lumberCount = items.filter((item) => item.kind === 'lumber').length
  const productCount = items.filter((item) => item.kind === 'product').length
  const parts: string[] = []
  if (lumberCount > 0) {
    parts.push(
      `${countLabel(lumberCount, 'dimensiune', 'dimensiuni')} de cherestea (${countLabel(request.totalPieces ?? 0, 'bucată', 'bucăți')}, ${formatVolume(request.totalVolumeM3 ?? 0)})`,
    )
  }
  if (productCount > 0) parts.push(countLabel(productCount, 'produs', 'produse'))
  return parts
}

const productUrl = (item: QuoteItem, siteUrl: string): string | null =>
  item.product && typeof item.product === 'object' && item.product.slug ? `${siteUrl}/produs/${item.product.slug}` : null

// ——— Bucăți de HTML ———

const lumberTableHtml = (request: QuoteRequest): string => {
  const items = lumberItemsOf(request)
  if (items.length === 0) return ''
  const rows = items
    .map((item) =>
      `<tr>${cell(escapeHtml(item.label ?? ''))}${cell(String(item.quantity), 'text-align:right;white-space:nowrap')}${cell(formatVolume(item.volumeM3 ?? 0), 'text-align:right;white-space:nowrap')}</tr>`,
    )
    .join('')
  const total = `<tr>${cell('<strong>Total</strong>', 'border-bottom:0')}${cell(`<strong>${request.totalPieces ?? 0}</strong>`, 'text-align:right;border-bottom:0')}${cell(`<strong>${formatVolume(request.totalVolumeM3 ?? 0)}</strong>`, 'text-align:right;white-space:nowrap;border-bottom:0')}</tr>`
  return (
    heading('Cherestea') +
    table(headCell('Dimensiune') + headCell('Bucăți', 'text-align:right') + headCell('Volum', 'text-align:right'), rows + total)
  )
}

const productTableHtml = (request: QuoteRequest, siteUrl: string): string => {
  const items = productItemsOf(request)
  if (items.length === 0) return ''
  const rows = items
    .map((item) => {
      const url = productUrl(item, siteUrl)
      const label = url
        ? `<a href="${escapeHtml(url)}" style="color:${COLOR.ink}">${escapeHtml(item.label ?? '')}</a>`
        : escapeHtml(item.label ?? '')
      return `<tr>${cell(label)}${cell(String(item.quantity), 'text-align:right;white-space:nowrap')}</tr>`
    })
    .join('')
  return heading('Alte produse') + table(headCell('Produs') + headCell('Cantitate', 'text-align:right'), rows)
}

// ——— Bucăți de text simplu ———

const lumberLinesText = (request: QuoteRequest): string[] => {
  const items = lumberItemsOf(request)
  if (items.length === 0) return []
  return [
    'CHERESTEA',
    ...items.map((item) => `- ${item.label}: ${item.quantity} buc., ${formatVolume(item.volumeM3 ?? 0)}`),
    `Total: ${request.totalPieces ?? 0} buc., ${formatVolume(request.totalVolumeM3 ?? 0)}`,
    '',
  ]
}

const productLinesText = (request: QuoteRequest): string[] => {
  const items = productItemsOf(request)
  if (items.length === 0) return []
  return ['ALTE PRODUSE', ...items.map((item) => `- ${item.label}: ${item.quantity}`), '']
}

// ——— Emailul pentru depozit ———

export const buildDepotEmail = ({ request, siteUrl, hasAttachment }: QuoteEmailInput): QuoteEmail => {
  const parts = quoteSummaryParts(request)
  if (hasAttachment) parts.push('poză cu lista')
  if (request.message?.startsWith(HELP_REQUEST_PREFIX)) parts.push('vrea ajutor cu lista')
  const subject = `Cerere nouă: ${request.name} · ${parts.join(', ') || 'fără produse'}`
  const adminUrl = `${siteUrl}/admin/collections/quote-requests/${request.id}`
  const receivedAt = dateFormatter.format(new Date(request.createdAt))
  const delivery = request.address ? `${DELIVERY_LABEL[request.delivery]}, ${request.address}` : DELIVERY_LABEL[request.delivery]
  const source = request.source
  const campaign = [source?.utmSource, source?.utmMedium, source?.utmCampaign].filter(Boolean).join(' / ')

  const details = [
    ['Telefon', `<a href="${telHref(request.phone)}" style="color:${COLOR.ink};font-size:20px;font-weight:bold">${escapeHtml(request.phone)}</a>`],
    ...(request.email ? [['Email', `<a href="mailto:${escapeHtml(request.email)}" style="color:${COLOR.ink}">${escapeHtml(request.email)}</a>`]] : []),
    ['Marfa', escapeHtml(delivery)],
  ]
  const detailsHtml = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 8px">${details
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;width:90px;vertical-align:top;font-family:${FONT};font-size:13px;color:${COLOR.muted}">${label}</td><td style="padding:6px 0;font-family:${FONT};font-size:15px;color:${COLOR.ink}">${value}</td></tr>`,
    )
    .join('')}</table>`

  const body = [
    `<h1 style="margin:0 0 4px;font-family:${FONT};font-size:24px;line-height:1.25;color:${COLOR.ink}">${escapeHtml(request.name)} a cerut o ofertă</h1>`,
    paragraph(escapeHtml(receivedAt), `color:${COLOR.muted};font-size:13px`),
    detailsHtml,
    request.message
      ? heading('Mesajul clientului') +
        paragraph(withBreaks(request.message), `padding:12px 14px;background:${COLOR.paper};border-radius:6px`)
      : '',
    lumberTableHtml(request),
    productTableHtml(request, siteUrl),
    hasAttachment ? paragraph('<strong>Clientul a trimis și o poză cu lista. E atașată la acest email.</strong>') : '',
    button(adminUrl, 'Deschide cererea în admin'),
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
    ...(request.message ? ['MESAJUL CLIENTULUI', request.message, ''] : []),
    ...lumberLinesText(request),
    ...productLinesText(request),
    ...(hasAttachment ? ['Clientul a trimis și o poză cu lista (atașată).', ''] : []),
    `Deschide cererea în admin: ${adminUrl}`,
  ].join('\n')

  return { subject, html: layout(subject, body, footer), text }
}

// ——— Confirmarea pentru client ———

export const buildClientEmail = ({ request, settings, siteUrl, hasAttachment }: QuoteEmailInput): QuoteEmail => {
  const subject = 'Am primit cererea ta de ofertă · Mateka Pro Distribution'
  const phones = (settings.phones ?? []).map((phone) => phone.number).filter(Boolean)
  const when = settings.responseTime?.trim() || 'cât mai curând'
  const canReply = Boolean(settings.email)
  const lumberNote = lumberItemsOf(request).length > 0 ? ' Prețul la cherestea se face pe m³, în funcție de cantitate.' : ''
  const intro = `Te sunăm la ${request.phone} ${when}, cu prețul și disponibilitatea.${lumberNote}`
  const introHtml = `Te sunăm la <strong>${escapeHtml(request.phone)}</strong> ${escapeHtml(when)}, cu prețul și disponibilitatea.${lumberNote}`
  const deliveryText =
    request.delivery === 'pickup' ? 'Ridici de la depozit.' : `${DELIVERY_LABEL[request.delivery]}: ${request.address ?? ''}`

  const phonesHtml = phones
    .map((phone) => `<a href="${telHref(phone)}" style="color:${COLOR.ink};font-weight:bold">${escapeHtml(phone)}</a>`)
    .join(' sau ')
  const changeLine = canReply
    ? `Dacă vrei să schimbi ceva, răspunde la acest email${phones.length ? ` sau sună-ne la ${phonesHtml}` : ''}.`
    : phones.length
      ? `Dacă vrei să schimbi ceva, sună-ne la ${phonesHtml}.`
      : ''

  const body = [
    `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:24px;line-height:1.25;color:${COLOR.ink}">Am primit cererea ta</h1>`,
    paragraph(introHtml),
    lumberTableHtml(request),
    productTableHtml(request, siteUrl),
    hasAttachment ? paragraph('Ne-ai trimis și o poză cu lista; ne uităm pe ea când pregătim oferta.') : '',
    paragraph(`<strong>${escapeHtml(deliveryText)}</strong>`),
    changeLine ? paragraph(changeLine) : '',
  ].join('')

  const footer = clientFooterHtml(
    settings,
    siteUrl,
    'Primești acest email pentru că ai trimis o cerere de ofertă pe site-ul nostru.',
  )

  const changeText = canReply
    ? `Dacă vrei să schimbi ceva, răspunde la acest email${phones.length ? ` sau sună-ne la ${phones.join(' sau ')}` : ''}.`
    : phones.length
      ? `Dacă vrei să schimbi ceva, sună-ne la ${phones.join(' sau ')}.`
      : ''

  const text = [
    'Am primit cererea ta',
    '',
    intro,
    '',
    ...lumberLinesText(request),
    ...productLinesText(request),
    ...(hasAttachment ? ['Ne-ai trimis și o poză cu lista; ne uităm pe ea când pregătim oferta.', ''] : []),
    deliveryText,
    '',
    ...(changeText ? [changeText, ''] : []),
    `Mateka Pro Distribution · ${settings.address || 'Str. Taberei 47, Tulcea'} · ${siteUrl}`,
  ].join('\n')

  return { subject, html: layout(subject, body, footer), text }
}
