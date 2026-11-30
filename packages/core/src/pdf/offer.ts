/**
 * Oferta în PDF (A4), din instantaneul unei trimiteri (`quote_offer_sends.content`) sau din oferta în lucru
 * (cea descărcată înainte de trimitere, pe care colegii o pun de mână pe WhatsApp: ajunge la client, deci
 * titlul e „Ofertă de preț nr. <cerere>”, fără „previzualizare”). E o funcție doar a intrării: firma vine din
 * `content.company` (la o trimitere veche, fără ea, doar „Mateka Pro Distribution”, niciodată datele de
 * azi), clientul îl dă cine cheamă, prețurile și reducerea vin din rânduri.
 *
 * Aceeași intrare dă exact aceiași octeți (ARHITECTURA.md, „Etapa 4, valul 4”): fără nimic aleator, iar
 * toate datele din PDF (data ofertei, valabilitatea, `CreationDate`/`ModDate`) sunt ziua din București a
 * trimiterii. Așa, o reîncercare a emailului în aceeași zi, cu aceeași cheie de idempotență, trimite același
 * atașament, iar PDF-ul unei trimiteri, descărcat mai târziu, e cel atașat la email.
 * Doar pe server (fonturile se citesc de pe disc, vezi ./fonts).
 */
import type { OfferClient, OfferSendContent, OfferSendItem } from '@mateka/db/values'
import PDFDocument from 'pdfkit'

import { formatLei, formatNumber, TIME_ZONE } from '../format'
import { DELIVERY_LABELS, discountTotals, formatLineVolume, hasDiscount, linePriceUnitLabel, UNIT_SHORT_LABELS } from '../forms/requests'
import { pdfFont, type PdfFont } from './fonts'

export type OfferPdfInput = {
  requestId: number
  /** A câta trimitere a cererii e (1, 2…, după ordinea trimiterilor); null = oferta în lucru (încă netrimisă). */
  sendNumber: number | null
  /** Ce primește clientul: rândurile, livrarea, transportul, mesajul, firma (rândul din `quote_offer_sends`). */
  content: OfferSendContent
  totalBani: number
  /** Momentul trimiterii (sau acum, la oferta în lucru); în PDF intră doar ziua din București. */
  issuedAt: Date
  /** Până când e bună oferta; în PDF intră doar ziua. */
  validUntil: Date | null
  /** Cui e oferta: `content.client` la o trimitere, contactul de acum al cererii la oferta în lucru. */
  client: OfferClient
}

export type OfferPdfOptions = {
  /** Fluxurile necomprimate, doar pentru teste (să se poată citi fontul și textul). Implicit comprimate. */
  compress?: boolean
}

/** Numele firmei când instantaneul nu are datele ei (trimiterile de dinainte de PDF). */
export const OFFER_FALLBACK_COMPANY = 'Mateka Pro Distribution'

/** „123-2”, sau „123” la oferta în lucru. */
export const offerNumber = (requestId: number, sendNumber: number | null): string =>
  sendNumber === null ? String(requestId) : `${requestId}-${sendNumber}`

/** „oferta-mateka-123-2.pdf”; la oferta în lucru „oferta-mateka-123.pdf”. */
export const offerPdfFileName = (requestId: number, sendNumber: number | null): string =>
  `oferta-mateka-${offerNumber(requestId, sendNumber)}.pdf`

// ——— Datele: ziua din București ———

const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie']

const dayParts = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, year: 'numeric', month: 'numeric', day: 'numeric' })

/** Ziua din București a unui moment: anul, luna (1–12), ziua. */
const bucharestDay = (date: Date): { year: number; month: number; day: number } => {
  const parts: Record<string, number> = {}
  for (const part of dayParts.formatToParts(date)) if (part.type !== 'literal') parts[part.type] = Number(part.value)
  return { year: parts.year!, month: parts.month!, day: parts.day! }
}

/** „30 noiembrie 2026”. */
const longDay = (date: Date): string => {
  const { year, month, day } = bucharestDay(date)
  return `${day} ${MONTHS[month - 1]} ${year}`
}

/** Data din metadatele PDF-ului: ziua din București, la 00:00 UTC (aceeași pentru orice oră din zi). */
const metadataDay = (date: Date): Date => {
  const { year, month, day } = bucharestDay(date)
  return new Date(Date.UTC(year, month - 1, day))
}

// ——— Ce scrie pe rânduri ———

const UNIT_PLURALS: Partial<Record<string, string>> = { sac: 'saci', set: 'seturi', palet: 'paleți' }

/** „20 buc.”, „2 saci”, „40,5 m²”. */
const quantityText = (item: OfferSendItem): string => {
  if (item.kind === 'lumber') return `${formatNumber(item.quantity)} buc.`
  const unit = item.unit ?? 'buc'
  const plural = item.quantity !== 1 ? UNIT_PLURALS[unit] : undefined
  return `${formatNumber(item.quantity)} ${plural ?? UNIT_SHORT_LABELS[unit]}`
}

// ——— Așezarea în pagină ———

const COLOR = { ink: '#1C1A17', muted: '#6B645B', line: '#DDD8CF', paper: '#F3F1EC', accent: '#C2410C' }
const PAGE = { margin: 48, bottom: 60 }
const FONT_NAMES: Record<PdfFont, string> = { regular: 'Barlow', semibold: 'Barlow-SemiBold', bold: 'Barlow-Bold' }

/** Coloanele tabelului: produsul, cantitatea, prețul, valoarea. */
const columns = (left: number, width: number) => {
  const value = 92
  const price = 104
  const quantity = 82
  const product = width - value - price - quantity
  return {
    product: { x: left, width: product - 10 },
    quantity: { x: left + product, width: quantity - 10 },
    price: { x: left + product + quantity, width: price - 10 },
    value: { x: left + product + quantity + price, width: value },
  }
}

type Doc = PDFKit.PDFDocument

/** Textul unei celule; întoarce înălțimea lui. */
const cellText = (
  doc: Doc,
  text: string,
  at: { x: number; y: number; width: number },
  style: { font?: PdfFont; size?: number; color?: string; align?: 'left' | 'right'; strike?: boolean } = {},
): number => {
  doc.font(FONT_NAMES[style.font ?? 'regular']).fontSize(style.size ?? 10).fillColor(style.color ?? COLOR.ink)
  const options = { width: at.width, align: style.align ?? 'left', strike: style.strike ?? false, lineGap: 1 }
  const height = doc.heightOfString(text, options)
  doc.text(text, at.x, at.y, options)
  return height
}

/** Înălțimea unui text, fără să-l scrie. */
const textHeight = (doc: Doc, text: string, width: number, font: PdfFont = 'regular', size = 10): number =>
  doc.font(FONT_NAMES[font]).fontSize(size).heightOfString(text, { width, lineGap: 1 })

/** Ce scrie într-o celulă: rânduri de text, unul sub altul. */
type CellLine = { text: string; font?: PdfFont; size?: number; color?: string; strike?: boolean }

const cellHeight = (doc: Doc, lines: readonly CellLine[], width: number): number =>
  lines.reduce((sum, line) => sum + textHeight(doc, line.text, width, line.font, line.size), 0)

const drawCell = (doc: Doc, lines: readonly CellLine[], at: { x: number; y: number; width: number }, align: 'left' | 'right') => {
  let y = at.y
  for (const line of lines) y += cellText(doc, line.text, { ...at, y }, { ...line, align })
}

/** Celulele unui rând de ofertă. */
const rowCells = (item: OfferSendItem) => {
  const discounted = hasDiscount(item) && item.listLineTotalBani !== null && item.listLineTotalBani !== undefined
  const unit = `pe ${linePriceUnitLabel(item)}`
  return {
    product: [{ text: item.label, font: 'semibold' as const }],
    quantity: [
      { text: quantityText(item) },
      ...(item.kind === 'lumber' && item.volumeM3 ? [{ text: formatLineVolume(item.volumeM3), size: 9, color: COLOR.muted }] : []),
    ],
    price: [
      ...(discounted ? [{ text: formatLei(item.listUnitPriceBani!), size: 9, color: COLOR.muted, strike: true }] : []),
      { text: formatLei(item.unitPriceBani), font: discounted ? ('semibold' as const) : ('regular' as const) },
      { text: unit, size: 9, color: COLOR.muted },
    ],
    value: [
      ...(discounted ? [{ text: formatLei(item.listLineTotalBani!), size: 9, color: COLOR.muted, strike: true }] : []),
      { text: formatLei(item.lineTotalBani), font: 'semibold' as const },
    ],
  } satisfies Record<string, CellLine[]>
}

const ROW_PADDING = 6

const drawTableHead = (doc: Doc, cols: ReturnType<typeof columns>, left: number, width: number) => {
  const y = doc.y
  const head = { font: 'semibold' as const, size: 8.5, color: COLOR.muted }
  cellText(doc, 'PRODUS', { ...cols.product, y }, head)
  cellText(doc, 'CANTITATE', { ...cols.quantity, y }, { ...head, align: 'right' })
  cellText(doc, 'PREȚ, CU TVA', { ...cols.price, y }, { ...head, align: 'right' })
  cellText(doc, 'VALOARE', { ...cols.value, y }, { ...head, align: 'right' })
  const bottom = y + 14
  doc.moveTo(left, bottom).lineTo(left + width, bottom).lineWidth(1).strokeColor(COLOR.ink).stroke()
  doc.y = bottom + ROW_PADDING
}

/**
 * Oferta în PDF, ca Buffer. Pagini A4, cu antetul firmei, clientul și livrarea, tabelul (cu prețul standard
 * tăiat la rândurile cu reducere), totalurile (la prețul standard, reducerea, transportul, de plată),
 * „Prețurile includ TVA”, valabilitatea și mesajul; jos, numărul ofertei și pagina.
 */
export const renderOfferPdf = (input: OfferPdfInput, options: OfferPdfOptions = {}): Promise<Buffer> => {
  const { content } = input
  const company = content.company ?? null
  const number = offerNumber(input.requestId, input.sendNumber)
  const title = `Ofertă de preț nr. ${number}`
  const day = metadataDay(input.issuedAt)

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: PAGE.margin, left: PAGE.margin, right: PAGE.margin, bottom: PAGE.bottom },
    bufferPages: true,
    compress: options.compress ?? true,
    lang: 'ro-RO',
    // În constructor: pdfkit face din ele și identificatorul fișierului (`/ID`), tot fără nimic aleator.
    info: {
      Title: title,
      Author: company?.name ?? OFFER_FALLBACK_COMPANY,
      Creator: 'Mateka Pro Distribution',
      Producer: 'Mateka Pro Distribution',
      CreationDate: day,
      ModDate: day,
    },
  })
  const chunks: Buffer[] = []
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })

  for (const font of Object.keys(FONT_NAMES) as PdfFont[]) doc.registerFont(FONT_NAMES[font], pdfFont(font))

  const left = PAGE.margin
  const width = doc.page.width - PAGE.margin * 2
  const bottomLimit = () => doc.page.height - PAGE.bottom

  // ——— Antetul: firma ———
  cellText(doc, company?.name ?? OFFER_FALLBACK_COMPANY, { x: left, y: PAGE.margin, width }, { font: 'bold', size: 15 })
  const identity = [
    [company?.cif ? `CIF ${company.cif}` : null, company?.regCom ? `Reg. Com. ${company.regCom}` : null].filter(Boolean).join(' · '),
    company?.registeredAddress ? `Sediul: ${company.registeredAddress}` : '',
    // Lipsește la trimiterile de dinainte de capitalul social: rândul nu apare.
    company?.shareCapital ? `Capital social: ${company.shareCapital}` : '',
    company?.depotAddress ? `Depozit: ${company.depotAddress}` : '',
    [company?.phones.length ? `Tel. ${company.phones.join(', ')}` : null, company?.email ?? null].filter(Boolean).join(' · '),
  ].filter(Boolean)
  let y = doc.y + 2
  for (const line of identity) y += cellText(doc, line, { x: left, y, width }, { size: 9, color: COLOR.muted })
  y += 10
  doc.moveTo(left, y).lineTo(left + width, y).lineWidth(2).strokeColor(COLOR.accent).stroke()
  y += 16

  // ——— Titlul, data, valabilitatea ———
  y += cellText(doc, title, { x: left, y, width }, { font: 'bold', size: 20 })
  const dates = [`Data: ${longDay(input.issuedAt)}`, input.validUntil ? `Valabilă până pe ${longDay(input.validUntil)}` : null]
    .filter(Boolean)
    .join('   ·   ')
  y += cellText(doc, dates, { x: left, y: y + 2, width }, { size: 10, color: COLOR.muted }) + 14

  // ——— Clientul și livrarea, pe două coloane ———
  const half = (width - 20) / 2
  const pickup = content.delivery === 'pickup'
  const clientLines: CellLine[] = [
    { text: 'PENTRU', font: 'semibold', size: 8.5, color: COLOR.muted },
    { text: input.client.name, font: 'semibold', size: 11 },
    ...(input.client.phone ? [{ text: `Telefon: ${input.client.phone}` }] : []),
    ...(input.client.email ? [{ text: `Email: ${input.client.email}` }] : []),
  ]
  const deliveryLines: CellLine[] = [
    { text: pickup ? 'RIDICARE' : 'LIVRARE', font: 'semibold', size: 8.5, color: COLOR.muted },
    { text: DELIVERY_LABELS[content.delivery], font: 'semibold', size: 11 },
    ...(pickup
      ? company?.depotAddress
        ? [{ text: `De la depozit: ${company.depotAddress}` }]
        : []
      : content.address
        ? [{ text: `Adresa: ${content.address}` }]
        : []),
  ]
  drawCell(doc, clientLines, { x: left, y, width: half }, 'left')
  drawCell(doc, deliveryLines, { x: left + half + 20, y, width: half }, 'left')
  y += Math.max(cellHeight(doc, clientLines, half), cellHeight(doc, deliveryLines, half)) + 18

  // ——— Tabelul ———
  const cols = columns(left, width)
  doc.y = y
  drawTableHead(doc, cols, left, width)
  for (const item of content.items) {
    const cells = rowCells(item)
    const height =
      Math.max(
        cellHeight(doc, cells.product, cols.product.width),
        cellHeight(doc, cells.quantity, cols.quantity.width),
        cellHeight(doc, cells.price, cols.price.width),
        cellHeight(doc, cells.value, cols.value.width),
      ) +
      ROW_PADDING * 2
    if (doc.y + height > bottomLimit()) {
      doc.addPage()
      doc.y = PAGE.margin
      drawTableHead(doc, cols, left, width)
    }
    const top = doc.y
    drawCell(doc, cells.product, { ...cols.product, y: top }, 'left')
    drawCell(doc, cells.quantity, { ...cols.quantity, y: top }, 'right')
    drawCell(doc, cells.price, { ...cols.price, y: top }, 'right')
    drawCell(doc, cells.value, { ...cols.value, y: top }, 'right')
    const bottom = top + height - ROW_PADDING
    doc.moveTo(left, bottom).lineTo(left + width, bottom).lineWidth(0.5).strokeColor(COLOR.line).stroke()
    doc.y = bottom + ROW_PADDING
  }

  // ——— Totalurile ———
  const discount = discountTotals(content.items)
  const hasTransport = content.delivery !== 'pickup'
  type TotalRow = { label: string; value: string; strong?: boolean; color?: string }
  const totals: TotalRow[] = [
    ...(discount.discountBani > 0
      ? [
          { label: 'Total la prețul standard', value: formatLei(discount.standardTotalBani) },
          { label: 'Reducere', value: `-${formatLei(discount.discountBani)}`, color: COLOR.accent },
        ]
      : []),
    ...(hasTransport ? [{ label: 'Transport', value: content.deliveryCostBani ? formatLei(content.deliveryCostBani) : 'gratuit' }] : []),
    { label: 'Total de plată, cu TVA', value: formatLei(input.totalBani), strong: true },
  ]
  const totalsWidth = 260
  const totalsLeft = left + width - totalsWidth
  const totalsHeight = totals.length * 22 + 10
  if (doc.y + totalsHeight > bottomLimit()) {
    doc.addPage()
    doc.y = PAGE.margin
  }
  y = doc.y + 4
  for (const row of totals) {
    const size = row.strong ? 13 : 10.5
    const font: PdfFont = row.strong ? 'bold' : 'regular'
    if (row.strong) {
      doc.moveTo(totalsLeft, y - 2).lineTo(left + width, y - 2).lineWidth(1).strokeColor(COLOR.ink).stroke()
      y += 4
    }
    cellText(doc, row.label, { x: totalsLeft, y, width: 150 }, { font, size, color: row.color })
    cellText(doc, row.value, { x: totalsLeft + 150, y, width: totalsWidth - 150 }, { font, size, color: row.color, align: 'right' })
    y += row.strong ? 22 : 18
  }

  // ——— TVA, valabilitatea, livrarea, mesajul ———
  doc.x = left
  doc.y = y + 8
  const after = (text: string, style: { font?: PdfFont; size?: number; color?: string } = {}) => {
    doc
      .font(FONT_NAMES[style.font ?? 'regular'])
      .fontSize(style.size ?? 10)
      .fillColor(style.color ?? COLOR.ink)
      .text(text, left, doc.y, { width, lineGap: 2 })
    doc.moveDown(0.4)
  }
  after('Prețurile includ TVA.', { font: 'semibold' })
  if (input.validUntil) after(`Oferta e valabilă până pe ${longDay(input.validUntil)}.`)
  after(
    pickup
      ? `Marfa se ridică de la depozit${company?.depotAddress ? ` (${company.depotAddress})` : ''}.`
      : `${DELIVERY_LABELS[content.delivery]}${content.address ? `: ${content.address}` : ''}.`,
  )
  const note = content.note?.trim()
  if (note) {
    doc.moveDown(0.6)
    after('Mesajul nostru', { font: 'semibold', size: 9, color: COLOR.muted })
    after(note)
  }
  const contact = company?.phones.length ? `Pentru comandă, sunați-ne la ${company.phones.join(' sau ')}${company.email ? ` sau scrieți-ne la ${company.email}` : ''}.` : ''
  if (contact) {
    doc.moveDown(0.6)
    after(contact, { color: COLOR.muted, size: 9.5 })
  }

  // ——— Subsolul fiecărei pagini ———
  const range = doc.bufferedPageRange()
  for (let index = range.start; index < range.start + range.count; index += 1) {
    doc.switchToPage(index)
    // Sub marginea de jos: fără ea, pdfkit ar crede că textul nu mai încape și ar face o pagină nouă.
    const bottomMargin = doc.page.margins.bottom
    doc.page.margins.bottom = 0
    const footer = `${company?.name ?? OFFER_FALLBACK_COMPANY} · Ofertă de preț nr. ${number} · pagina ${index + 1} din ${range.count}`
    doc
      .font(FONT_NAMES.regular)
      .fontSize(8)
      .fillColor(COLOR.muted)
      .text(footer, left, doc.page.height - 36, { width, align: 'center', lineBreak: false })
    doc.page.margins.bottom = bottomMargin
  }

  doc.end()
  return done
}
