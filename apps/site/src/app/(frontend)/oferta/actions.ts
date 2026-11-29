'use server'

import { after } from 'next/server'

import { QUOTE_ATTACHMENT_MAX_BYTES, isAllowedAttachmentType } from '@/lib/attachments'
import { formatSection, lumberTypeLabel, pieceVolumeM3, roundVolume } from '@/lib/lumber'
import { getPayloadClient } from '@/lib/payload'
import { visiblePrice } from '@/lib/product-labels'
import { HELP_REQUEST_PREFIX, quoteSummaryParts } from '@/lib/quote-emails'
import { requestIpHash, tooManyRequestsFromIp } from '@/lib/quote-limits'
import { sendQuoteEmails, type QuoteEmailAttachment } from '@/lib/send-quote-emails'
import type { QuoteRequest } from '@/payload-types'

export type SubmitQuoteState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; summary: string; phone: string }

const MAX_LINES = 100
const MAX_QUANTITY = 10_000
const DELIVERY_OPTIONS = ['pickup', 'city', 'county'] as const
type Delivery = (typeof DELIVERY_OPTIONS)[number]

type LumberInput = { productId: number; lengthM: number; quantity: number }
type ProductInput = { productId: number; quantity: number }
type QuoteItem = NonNullable<QuoteRequest['items']>[number]

const text = (formData: FormData, key: string, maxLength = 500): string => {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

/** Un câmp pe un singur rând (nume, telefon): fără Enter-uri, care ar ajunge și în subiectul emailului. */
const line = (formData: FormData, key: string, maxLength = 500): string =>
  text(formData, key, maxLength).replace(/\s+/g, ' ')

/** Citește o listă JSON trimisă de formular; întoarce null dacă ceva nu arată cum trebuie. */
const parseLines = <T>(raw: string, toLine: (item: Record<string, unknown>) => T | null): T[] | null => {
  try {
    const parsed: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed) || parsed.length > MAX_LINES) return null
    const lines: T[] = []
    for (const item of parsed) {
      const line = item && typeof item === 'object' ? toLine(item as Record<string, unknown>) : null
      if (!line) return null
      lines.push(line)
    }
    return lines
  } catch {
    return null
  }
}

const validQuantity = (value: unknown): number | null => {
  const quantity = Number(value)
  return Number.isInteger(quantity) && quantity >= 1 && quantity <= MAX_QUANTITY ? quantity : null
}

const toLumberLine = (item: Record<string, unknown>): LumberInput | null => {
  const productId = Number(item.productId)
  const lengthM = Number(item.lengthM)
  const quantity = validQuantity(item.quantity)
  return Number.isInteger(productId) && Number.isFinite(lengthM) && quantity ? { productId, lengthM, quantity } : null
}

const toProductLine = (item: Record<string, unknown>): ProductInput | null => {
  const productId = Number(item.productId)
  const quantity = validQuantity(item.quantity)
  return Number.isInteger(productId) && quantity ? { productId, quantity } : null
}

const error = (message: string): SubmitQuoteState => ({ status: 'error', message })

export async function submitQuoteRequest(_previous: SubmitQuoteState, formData: FormData): Promise<SubmitQuoteState> {
  // Câmp-capcană pentru boți: oamenii nu îl văd, deci rămâne gol.
  if (text(formData, 'website')) {
    // Răspundem „succes” ca botul să nu insiste, dar lăsăm urmă în log (în caz că a completat-o un om, prin autofill).
    console.warn('[cerere-oferta] câmpul-capcană a fost completat; cererea nu a fost salvată')
    return { status: 'success', summary: 'cererea ta', phone: '' }
  }

  const name = line(formData, 'name', 120)
  const phone = line(formData, 'phone', 40)
  // Cu litere mici, ca limita de confirmări pe adresă să nu se poată ocoli scriind-o altfel.
  const email = line(formData, 'email', 200).toLowerCase()
  const deliveryRaw = text(formData, 'delivery', 20)
  const address = line(formData, 'address', 300)
  const message = text(formData, 'message', 2000)
  // „Nu știu exact ce-mi trebuie”: ce construiește clientul, ca lista s-o facem noi la telefon.
  const project = text(formData, 'project', 1500)
  // Clientul a confirmat că vrea doar puținele bucăți din listă (formularul l-a întrebat).
  const smallConfirmed = formData.get('smallConfirmed') === '1'
  const consent = formData.get('consent') === 'on'
  const lumberLines = parseLines(text(formData, 'rows', 20_000), toLumberLine)
  const productLines = parseLines(text(formData, 'products', 20_000), toProductLine)
  const attachment = formData.get('attachment')
  const file = attachment instanceof File && attachment.size > 0 ? attachment : null

  if (!lumberLines || !productLines) return error('Lista nu a putut fi citită. Reîncarcă pagina și încearcă din nou.')

  const missing: string[] = []
  if (lumberLines.length === 0 && productLines.length === 0 && !file && project.length < 5) {
    missing.push('cel puțin o dimensiune de cherestea, un produs din catalog, o poză cu lista sau ce vrei să construiești')
  }
  if (name.length < 2) missing.push('numele')
  const phoneDigits = phone.replace(/\D/g, '')
  if (phoneDigits.length < 10 || phoneDigits.length > 15) missing.push('un număr de telefon valid')
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) missing.push('un email valid (sau lasă-l gol)')
  const delivery: Delivery = (DELIVERY_OPTIONS as readonly string[]).includes(deliveryRaw)
    ? (deliveryRaw as Delivery)
    : 'pickup'
  if (delivery !== 'pickup' && address.length < 3) missing.push('adresa de livrare')
  if (!consent) missing.push('acordul pentru folosirea datelor')
  if (file && file.size > QUOTE_ATTACHMENT_MAX_BYTES) missing.push('o poză mai mică de 10 MB')
  if (file && !isAllowedAttachmentType(file.type)) missing.push('o poză (JPG, PNG, WebP, HEIC) sau un PDF')
  if (missing.length > 0) return error(`Mai lipsește: ${missing.join(', ')}.`)

  const payload = await getPayloadClient()

  const ipHash = await requestIpHash(payload)
  if (ipHash && (await tooManyRequestsFromIp(payload, ipHash))) {
    payload.logger.warn({ ipHash }, 'Cerere de ofertă refuzată: prea multe cereri recente de pe același IP')
    return error('Ai trimis deja mai multe cereri de curând. Le-am primit și te sunăm noi; dacă e urgent, sună-ne.')
  }

  // Totul se recalculează pe server, din produsele publicate: nu ne bazăm pe ce trimite browserul.
  const productIds = [...new Set([...lumberLines, ...productLines].map((line) => line.productId))]
  const { docs: products } = productIds.length
    ? await payload.find({
        collection: 'products',
        where: { id: { in: productIds } },
        depth: 0,
        limit: productIds.length,
        pagination: false,
        overrideAccess: false,
      })
    : { docs: [] }
  const productsById = new Map(products.map((product) => [product.id, product]))

  const items: QuoteItem[] = []
  for (const line of lumberLines) {
    const product = productsById.get(line.productId)
    const lumber = product?.kind === 'lumber' ? product.lumber : null
    if (!product || !lumber?.thicknessCm || !lumber.widthCm || !(lumber.lengthsM ?? []).includes(line.lengthM)) {
      return error('Una dintre dimensiuni nu mai e disponibilă. Reîncarcă pagina și verifică lista.')
    }
    items.push({
      kind: 'lumber',
      product: product.id,
      label: `${lumberTypeLabel(lumber.lumberType)} ${formatSection(lumber.thicknessCm, lumber.widthCm)} · ${line.lengthM} m`,
      thicknessCm: lumber.thicknessCm,
      widthCm: lumber.widthCm,
      lengthM: line.lengthM,
      quantity: line.quantity,
      volumeM3: roundVolume(pieceVolumeM3(lumber.thicknessCm, lumber.widthCm, line.lengthM) * line.quantity),
    })
  }
  for (const line of productLines) {
    const product = productsById.get(line.productId)
    if (!product || product.kind === 'lumber') {
      return error('Un produs din cerere nu mai e disponibil. Reîncarcă pagina și verifică lista.')
    }
    items.push({
      kind: 'product',
      product: product.id,
      label: product.title,
      quantity: line.quantity,
      // Prețul din catalog, ca punct de plecare pentru ofertă; în admin se poate schimba.
      unitPrice: visiblePrice(product) ?? undefined,
    })
  }

  // Până la adminul nou (cu câmpuri proprii), ce construiește clientul și confirmarea stau în mesaj, primele.
  const notes = [
    project ? `${HELP_REQUEST_PREFIX} Ce construiește: ${project}` : '',
    smallConfirmed && !project ? 'A confirmat în formular că vrea doar atât.' : '',
    message,
  ].filter(Boolean)

  const lumberItems = items.filter((item) => item.kind === 'lumber')
  const totalPieces = lumberItems.reduce((sum, item) => sum + item.quantity, 0)
  const totalVolumeM3 = roundVolume(lumberItems.reduce((sum, item) => sum + (item.volumeM3 ?? 0), 0))

  let request: QuoteRequest
  let emailAttachment: QuoteEmailAttachment | null = null
  try {
    const attachments: number[] = []
    if (file) {
      const content = Buffer.from(await file.arrayBuffer())
      const uploaded = await payload.create({
        collection: 'quote-attachments',
        data: {},
        file: {
          data: content,
          mimetype: file.type,
          name: file.name || 'lista',
          size: file.size,
        },
      })
      attachments.push(uploaded.id)
      emailAttachment = { filename: uploaded.filename || file.name || 'lista', content }
    }

    request = await payload.create({
      collection: 'quote-requests',
      data: {
        status: 'new',
        name,
        phone,
        email: email || undefined,
        delivery,
        address: delivery === 'pickup' ? undefined : address,
        message: notes.length > 0 ? notes.join('\n\n') : undefined,
        items,
        totalPieces,
        totalVolumeM3,
        attachments,
        consentAt: new Date().toISOString(),
        source: {
          page: text(formData, 'page', 300) || '/oferta',
          referrer: text(formData, 'referrer', 300) || undefined,
          utmSource: text(formData, 'utm_source', 100) || undefined,
          utmMedium: text(formData, 'utm_medium', 100) || undefined,
          utmCampaign: text(formData, 'utm_campaign', 100) || undefined,
          ipHash: ipHash ?? undefined,
        },
      },
    })
  } catch (caught) {
    payload.logger.error({ err: caught }, 'Nu am putut salva cererea de ofertă')
    return error('Nu am putut trimite cererea acum. Încearcă din nou sau sună-ne.')
  }

  // Emailurile pleacă după ce clientul a primit răspunsul: nu așteaptă după Resend.
  const savedRequest = request
  after(() => sendQuoteEmails(payload, savedRequest, emailAttachment))

  const parts = quoteSummaryParts(request)
  if (file) parts.push('poza cu lista ta')
  if (project) parts.push('descrierea lucrării tale')
  return { status: 'success', summary: parts.join(', '), phone }
}
