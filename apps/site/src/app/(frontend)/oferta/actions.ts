'use server'

import { deliverOutbox } from '@mateka/core/outbox'
import { LIST_UNREADABLE, submitSiteQuote, type SiteQuoteInput } from '@mateka/core/services/requests-site'
import type { DeliveryMode } from '@mateka/db/values'
import { after } from 'next/server'

import { requestIpHash } from '@/lib/client-ip'
import { siteDb } from '@/lib/new-db'

/**
 * Formularul „Cerere de ofertă”: doar citește formularul, câmpul-capcană și amprenta IP-ului, apoi
 * cheamă serviciul cererilor (`submitSiteQuote` din @mateka/core). Verificările, limitele pe IP,
 * rândurile refăcute din bază, fișierul și emailurile (puse în `outbox`) sunt toate acolo.
 * Emailurile pleacă după ce clientul a primit răspunsul (`after`); ce nu pleacă acum reîncearcă
 * `npm run outbox:drain`.
 */

export type SubmitQuoteState =
  | { status: 'idle' }
  | { status: 'error'; message: string }
  | { status: 'success'; summary: string; phone: string }

const MAX_LIST_CHARS = 20_000

const text = (formData: FormData, key: string, maxLength = 500): string => {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim().slice(0, maxLength) : ''
}

/** Un câmp pe un singur rând (nume, telefon): fără Enter-uri, care ar ajunge și în subiectul emailului. */
const line = (formData: FormData, key: string, maxLength = 500): string =>
  text(formData, key, maxLength).replace(/\s+/g, ' ')

/** O listă JSON trimisă de formular (rândurile); null dacă nu se poate citi. Serviciul verifică fiecare rând. */
const jsonList = (formData: FormData, key: string): unknown[] | null => {
  const raw = formData.get(key)
  if (raw === null || raw === '') return []
  if (typeof raw !== 'string' || raw.length > MAX_LIST_CHARS) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

const error = (message: string): SubmitQuoteState => ({ status: 'error', message })

export async function submitQuoteRequest(_previous: SubmitQuoteState, formData: FormData): Promise<SubmitQuoteState> {
  // Câmp-capcană pentru boți: oamenii nu îl văd, deci rămâne gol.
  if (text(formData, 'website')) {
    // Răspundem „succes” ca botul să nu insiste, dar lăsăm urmă în log (în caz că a completat-o un om, prin autofill).
    console.warn('[cerere-oferta] câmpul-capcană a fost completat; cererea nu a fost salvată')
    return { status: 'success', summary: 'cererea ta', phone: '' }
  }

  const lumber = jsonList(formData, 'rows')
  const products = jsonList(formData, 'products')
  if (!lumber || !products) return error(LIST_UNREADABLE)

  const phone = line(formData, 'phone', 40)
  const upload = formData.get('attachment')
  const file = upload instanceof File && upload.size > 0 ? upload : null

  const input: SiteQuoteInput = {
    name: line(formData, 'name', 120),
    phone,
    email: line(formData, 'email', 200) || null,
    delivery: text(formData, 'delivery', 20) as DeliveryMode,
    address: line(formData, 'address', 300) || null,
    message: text(formData, 'message', 2000) || null,
    projectNote: text(formData, 'project', 1500) || null,
    smallOrderConfirmed: formData.get('smallConfirmed') === '1',
    consent: formData.get('consent') === 'on',
    // Forma fiecărui rând o verifică serviciul (id-uri, lungimi, cantități).
    lumber: lumber as SiteQuoteInput['lumber'],
    products: products as SiteQuoteInput['products'],
    attachment: file
      ? { name: file.name || 'lista', type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) }
      : null,
    source: {
      page: text(formData, 'page', 300) || '/oferta',
      referrer: text(formData, 'referrer', 300) || undefined,
      utmSource: text(formData, 'utm_source', 100) || undefined,
      utmMedium: text(formData, 'utm_medium', 100) || undefined,
      utmCampaign: text(formData, 'utm_campaign', 100) || undefined,
    },
    ipHash: await requestIpHash(),
  }

  const db = siteDb()
  let result: Awaited<ReturnType<typeof submitSiteQuote>>
  try {
    result = await submitSiteQuote(db, input)
  } catch (caught) {
    console.error('[cerere-oferta] Nu am putut salva cererea de ofertă:', caught)
    return error('Nu am putut trimite cererea acum. Încearcă din nou sau sună-ne.')
  }
  if (!result.ok) return error(result.error.message)

  // Anunțul pentru depozit și confirmarea pentru client: după răspuns, ca omul să nu aștepte după Resend.
  const { outboxIds } = result.data
  after(async () => {
    try {
      await deliverOutbox(db, { ids: outboxIds })
    } catch (caught) {
      console.error('[cerere-oferta] Emailurile n-au plecat acum; rămân în coadă:', caught)
    }
  })

  return { status: 'success', summary: result.data.summary, phone }
}
