/**
 * Lucrările de după o salvare, care pot eșua fără să strice salvarea (ARHITECTURA.md):
 * emailuri și anunțul către site că s-a schimbat ceva.
 *
 * Anunțul către site (`revalidateSite`): POST la SITE_REVALIDATE_URL cu corpul JSON
 * `{ "paths": [...], "tags": [...] }` și două headere:
 * - `x-mateka-timestamp`: secundele Unix ale trimiterii;
 * - `x-mateka-signature`: `sha256=` + HMAC-SHA256 (hex) cu REVALIDATE_SECRET peste `${timestamp}.${corp}`.
 * Site-ul verifică semnătura cu `verifyRevalidateSignature` și refuză cererile mai vechi de 5 minute.
 * Dacă apelul eșuează, se scrie în `outbox` și se reîncearcă mai târziu; cine cheamă nu primește niciodată eroare.
 * Doar pe server.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'

import type { DbOrTx } from '@mateka/db'
import { outbox } from '@mateka/db/schema'
import type { OutboxEmailPayload, OutboxKind, OutboxPayload, OutboxRevalidatePayload } from '@mateka/db/values'

export const REVALIDATE_HEADERS = {
  timestamp: 'x-mateka-timestamp',
  signature: 'x-mateka-signature',
} as const

/** Cât de veche poate fi o cerere semnată (secunde). */
export const REVALIDATE_MAX_AGE_SECONDS = 300

type EnqueueInput =
  | { kind: Extract<OutboxKind, 'email'>; payload: OutboxEmailPayload }
  | { kind: Extract<OutboxKind, 'revalidate'>; payload: OutboxRevalidatePayload }

/**
 * Pune o lucrare în coadă. Într-un serviciu se cheamă cu tranzacția schimbării (`tx`), ca lucrarea
 * să existe doar dacă schimbarea s-a salvat.
 */
export const enqueue = async (
  db: DbOrTx,
  job: EnqueueInput,
  options: { now?: Date; lastError?: string; attempts?: number } = {},
): Promise<{ id: number }> => {
  const [row] = await db
    .insert(outbox)
    .values({
      kind: job.kind,
      payload: job.payload as OutboxPayload,
      nextAttemptAt: options.now ?? new Date(),
      attempts: options.attempts ?? 0,
      lastError: options.lastError ?? null,
    })
    .returning({ id: outbox.id })
  return row!
}

export const signRevalidateBody = (secret: string, timestamp: string, body: string): string =>
  `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}`

/** Pentru site: semnătura e bună și cererea e proaspătă. */
export const verifyRevalidateSignature = (input: {
  secret: string
  timestamp: string | null
  signature: string | null
  body: string
  now?: Date
}): boolean => {
  if (!input.secret || !input.timestamp || !input.signature) return false
  if (!/^\d{1,12}$/.test(input.timestamp)) return false
  const ageSeconds = Math.abs((input.now ?? new Date()).getTime() / 1000 - Number(input.timestamp))
  if (ageSeconds > REVALIDATE_MAX_AGE_SECONDS) return false
  const expected = Buffer.from(signRevalidateBody(input.secret, input.timestamp, input.body))
  const given = Buffer.from(input.signature)
  return expected.length === given.length && timingSafeEqual(expected, given)
}

type RevalidateOptions = {
  url?: string
  secret?: string
  now?: Date
  fetch?: typeof fetch
  /** Cât așteptăm site-ul (ms). */
  timeoutMs?: number
}

/**
 * Trimite anunțul o dată. Aruncă eroare dacă nu merge; pentru coada `outbox` (procesul care
 * reîncearcă) și pentru `revalidateSite`.
 */
export const deliverRevalidate = async (
  payload: OutboxRevalidatePayload,
  options: RevalidateOptions = {},
): Promise<void> => {
  const url = options.url ?? process.env.SITE_REVALIDATE_URL
  const secret = options.secret ?? process.env.REVALIDATE_SECRET
  if (!url || !secret) throw new Error('Lipsește SITE_REVALIDATE_URL sau REVALIDATE_SECRET.')
  const body = JSON.stringify({ paths: payload.paths ?? [], tags: payload.tags ?? [] })
  const timestamp = String(Math.floor((options.now ?? new Date()).getTime() / 1000))
  const response = await (options.fetch ?? fetch)(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      [REVALIDATE_HEADERS.timestamp]: timestamp,
      [REVALIDATE_HEADERS.signature]: signRevalidateBody(secret, timestamp, body),
    },
    body,
    signal: AbortSignal.timeout(options.timeoutMs ?? 5000),
  })
  if (!response.ok) throw new Error(`Site-ul a răspuns ${response.status} la anunțul de schimbare.`)
}

/**
 * Anunță site-ul că s-au schimbat pagini (după ce tranzacția s-a salvat). Nu aruncă niciodată:
 * - `skipped`: SITE_REVALIDATE_URL nu e setat (local);
 * - `sent`: site-ul a confirmat;
 * - `queued`: n-a mers, e în `outbox` pentru o nouă încercare;
 * - `failed`: n-a mers nici scrierea în coadă (doar în log; paginile se refac oricum în cel mult o oră).
 */
export const revalidateSite = async (
  db: DbOrTx,
  payload: OutboxRevalidatePayload,
  options: RevalidateOptions = {},
): Promise<'skipped' | 'sent' | 'queued' | 'failed'> => {
  const url = options.url ?? process.env.SITE_REVALIDATE_URL
  if (!url) return 'skipped'
  try {
    await deliverRevalidate(payload, { ...options, url })
    return 'sent'
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.warn(`[revalidate] Site-ul n-a primit anunțul; se reîncearcă din coadă. ${message}`)
    try {
      const now = options.now ?? new Date()
      await enqueue(
        db,
        { kind: 'revalidate', payload },
        { now: new Date(now.getTime() + 60_000), attempts: 1, lastError: message },
      )
      return 'queued'
    } catch (queueError) {
      console.error('[revalidate] Nici coada nu a mers:', queueError)
      return 'failed'
    }
  }
}
