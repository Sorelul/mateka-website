'use server'

import { QUOTE_ATTACHMENT_MAX_BYTES, isAllowedAttachmentType } from '@/lib/attachments'
import { countLabel, formatSection, formatVolume, lumberTypeLabel, pieceVolumeM3, roundVolume } from '@/lib/lumber'
import { getPayloadClient } from '@/lib/payload'

export type SubmitLumberListState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; summary: string; phone: string }

const MAX_ROWS = 60
const MAX_QUANTITY = 10_000
const DELIVERY_OPTIONS = ['pickup', 'city', 'county'] as const
type Delivery = (typeof DELIVERY_OPTIONS)[number]

type RowInput = { productId: number; lengthM: number; quantity: number }

const text = (formData: FormData, key: string, maxLength = 500): string => {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

const parseRows = (raw: string): RowInput[] | null => {
  try {
    const parsed: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed) || parsed.length > MAX_ROWS) return null
    const rows: RowInput[] = []
    for (const item of parsed) {
      const productId = Number(item?.productId)
      const lengthM = Number(item?.lengthM)
      const quantity = Number(item?.quantity)
      if (!Number.isInteger(productId) || !Number.isFinite(lengthM)) return null
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return null
      rows.push({ productId, lengthM, quantity })
    }
    return rows
  } catch {
    return null
  }
}

const error = (message: string): SubmitLumberListState => ({ status: 'error', message })

export async function submitLumberList(
  _previous: SubmitLumberListState,
  formData: FormData,
): Promise<SubmitLumberListState> {
  // Câmp-capcană pentru boți: oamenii nu îl văd, deci rămâne gol.
  if (text(formData, 'website')) {
    // Răspundem „succes” ca botul să nu insiste, dar lăsăm urmă în log (în caz că a completat-o un om, prin autofill).
    console.warn('[lista-cherestea] câmpul-capcană a fost completat; cererea nu a fost salvată')
    return { status: 'success', summary: 'lista ta', phone: '' }
  }

  const name = text(formData, 'name', 120)
  const phone = text(formData, 'phone', 40)
  const email = text(formData, 'email', 200)
  const deliveryRaw = text(formData, 'delivery', 20)
  const address = text(formData, 'address', 300)
  const message = text(formData, 'message', 2000)
  const consent = formData.get('consent') === 'on'
  const rows = parseRows(text(formData, 'rows', 20_000))
  const attachment = formData.get('attachment')
  const file = attachment instanceof File && attachment.size > 0 ? attachment : null

  const missing: string[] = []
  if (!rows) return error('Lista nu a putut fi citită. Reîncarcă pagina și încearcă din nou.')
  if (rows.length === 0 && !file) missing.push('cel puțin un rând în listă (sau o poză cu lista)')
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
  if (file && !isAllowedAttachmentType(file.type)) {
    missing.push('o poză (JPG, PNG, WebP, HEIC) sau un PDF')
  }
  if (missing.length > 0) return error(`Mai lipsește: ${missing.join(', ')}.`)

  const payload = await getPayloadClient()

  // Recalculăm totul pe server, din produsele reale: nu ne bazăm pe ce trimite browserul.
  const productIds = [...new Set(rows.map((row) => row.productId))]
  const { docs: products } = productIds.length
    ? await payload.find({
        collection: 'products',
        where: { and: [{ id: { in: productIds } }, { kind: { equals: 'lumber' } }] },
        depth: 0,
        limit: productIds.length,
        pagination: false,
        overrideAccess: false,
      })
    : { docs: [] }
  const productsById = new Map(products.map((product) => [product.id, product]))

  const items = []
  for (const row of rows) {
    const product = productsById.get(row.productId)
    const lumber = product?.lumber
    if (!product || !lumber?.thicknessCm || !lumber.widthCm || !(lumber.lengthsM ?? []).includes(row.lengthM)) {
      return error('Una dintre dimensiuni nu mai e disponibilă. Reîncarcă pagina și verifică lista.')
    }
    const volumeM3 = roundVolume(pieceVolumeM3(lumber.thicknessCm, lumber.widthCm, row.lengthM) * row.quantity)
    items.push({
      kind: 'lumber' as const,
      product: product.id,
      label: `${lumberTypeLabel(lumber.lumberType)} ${formatSection(lumber.thicknessCm, lumber.widthCm)} · ${row.lengthM} m`,
      thicknessCm: lumber.thicknessCm,
      widthCm: lumber.widthCm,
      lengthM: row.lengthM,
      quantity: row.quantity,
      volumeM3,
    })
  }
  const totalPieces = items.reduce((sum, item) => sum + item.quantity, 0)
  const totalVolumeM3 = roundVolume(items.reduce((sum, item) => sum + item.volumeM3, 0))

  try {
    const attachments: number[] = []
    if (file) {
      const uploaded = await payload.create({
        collection: 'quote-attachments',
        data: {},
        file: {
          data: Buffer.from(await file.arrayBuffer()),
          mimetype: file.type,
          name: file.name || 'lista',
          size: file.size,
        },
      })
      attachments.push(uploaded.id)
    }

    await payload.create({
      collection: 'quote-requests',
      data: {
        status: 'new',
        name,
        phone,
        email: email || undefined,
        delivery,
        address: delivery === 'pickup' ? undefined : address,
        message: message || undefined,
        items,
        totalPieces,
        totalVolumeM3,
        attachments,
        consentAt: new Date().toISOString(),
        source: {
          page: text(formData, 'page', 300) || '/cherestea/lista',
          referrer: text(formData, 'referrer', 300) || undefined,
          utmSource: text(formData, 'utm_source', 100) || undefined,
          utmMedium: text(formData, 'utm_medium', 100) || undefined,
          utmCampaign: text(formData, 'utm_campaign', 100) || undefined,
        },
      },
    })
  } catch (caught) {
    payload.logger.error({ err: caught }, 'Nu am putut salva cererea de cherestea')
    return error('Nu am putut trimite lista acum. Încearcă din nou sau sună-ne.')
  }

  const summary =
    items.length > 0
      ? `${countLabel(items.length, 'dimensiune', 'dimensiuni')}, ${countLabel(totalPieces, 'bucată', 'bucăți')}, în total ${formatVolume(totalVolumeM3)}`
      : 'poza cu lista ta'
  return { status: 'success', summary, phone }
}
