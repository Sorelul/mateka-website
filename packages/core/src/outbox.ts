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

import type { Db, DbOrTx } from '@mateka/db'
import { files, outbox } from '@mateka/db/schema'
import type { OutboxEmailPayload, OutboxKind, OutboxPayload, OutboxRevalidatePayload } from '@mateka/db/values'
import { and, asc, count, eq, gte, inArray, isNull, lt, lte, sql } from 'drizzle-orm'

import { sendEmail, type EmailMessage, type EmailResult } from './email'
import { readStoredFile } from './storage'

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

// ——— Livrarea din coadă (deliverOutbox) ———

/** Un fișier atașat la email (de exemplu poza listei), citit din stocare după `files.id`. */
export type EmailAttachment = { filename: string; content: Buffer; contentType?: string }

/** Emailul care pleacă din coadă: `EmailMessage` (cu atașamente și cheia pentru Resend). */
export type OutgoingEmail = EmailMessage

/** Cine trimite emailul; implicit `sendEmail` (Resend). Testele pun altul. */
export type EmailSender = (message: OutgoingEmail) => Promise<EmailResult>

/**
 * După atâtea încercări nereușite se renunță: rândul rămâne cu `doneAt` gol, cu `attempts` = atât și cu
 * ultima eroare, scrise în aceeași schimbare (`countGivenUpEmails` le numără pentru administrator).
 */
export const OUTBOX_MAX_ATTEMPTS = 8

/**
 * Cât „împrumută” o rulare lucrarea pe care o trimite acum: îi mută `nextAttemptAt` atât de departe, ca altă
 * rulare să n-o ia și ea. Se ia câte o lucrare, chiar înainte de trimitere, deci împrumutul nu expiră cât
 * așteaptă altele. Dacă procesul moare în timpul trimiterii, lucrarea se reia după atât, cu aceeași cheie
 * pentru Resend (`outbox-<id>`), deci emailul nu pleacă de două ori.
 */
export const OUTBOX_LEASE_MS = 10 * 60_000

/**
 * Cât se așteaptă după a 1-a, a 2-a… încercare nereușită (minute): 1, 5, 15 minute, apoi 1, 3, 6, 12 ore.
 * Toate la un loc țin sub 24 de ore, cât ține Resend minte cheia unui email.
 */
const RETRY_DELAYS_MINUTES = [1, 5, 15, 60, 180, 360, 720] as const

export const outboxRetryDelayMs = (attempts: number): number =>
  RETRY_DELAYS_MINUTES[Math.min(Math.max(attempts, 1), RETRY_DELAYS_MINUTES.length) - 1]! * 60_000

/** Fără cheie Resend, emailul nu pleacă și nici nu se socotește încercare: se reia la următoarea rulare. */
export const NO_API_KEY_ERROR =
  'Lipsește RESEND_API_KEY: emailul n-a plecat. După ce se pune cheia, coada îl trimite la următoarea rulare.'

/** La fel, un anunț către site fără adresa sau secretul site-ului. */
export const NO_SITE_CONFIG_ERROR =
  'Lipsește SITE_REVALIDATE_URL sau REVALIDATE_SECRET: anunțul către site n-a plecat. După ce se pun, coada îl trimite la următoarea rulare.'

/** Cât se amână o lucrare care așteaptă configurarea (sarcina programată rulează la 5 minute). */
const WAIT_FOR_CONFIG_MS = 5 * 60_000

/** Câte lucrări ia o rulare, implicit. */
export const OUTBOX_BATCH = 50

/** Cheia pentru Resend a unui email din coadă: aceeași la fiecare încercare (Resend nu-l trimite de două ori). */
export const outboxIdempotencyKey = (jobId: number): string => `outbox-${jobId}`

export type DeliverOutboxOptions = {
  /** Doar lucrările astea (de exemplu cele puse de o cerere nouă); și ele doar dacă sunt scadente. */
  ids?: readonly number[]
  limit?: number
  /** Ceasul: un moment fix (teste) sau o funcție. Implicit ora de acum, citită din nou la fiecare lucrare. */
  now?: Date | (() => Date)
  send?: EmailSender
  revalidate?: (payload: OutboxRevalidatePayload) => Promise<void>
  /** Folderul de stocare (implicit STORAGE_DIR). */
  storageRoot?: string
}

export type DeliverOutboxReport = {
  /** Câte lucrări a luat rularea. */
  claimed: number
  /** Trimise (sau anunțuri primite de site). */
  done: number
  /** N-au mers acum; se reîncearcă mai târziu. */
  retrying: number
  /** N-au mers nici a N-a oară: s-a renunțat (rămân în coadă cu ultima eroare). */
  gaveUp: number
  /** Emailuri care așteaptă cheia Resend (nu se socotesc încercări). */
  waitingForKey: number
  /** Anunțuri către site care așteaptă adresa și secretul site-ului (nu se socotesc încercări). */
  waitingForSite: number
}

type ClaimedJob = typeof outbox.$inferSelect

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 1000)

/**
 * Ia o lucrare scadentă și o „împrumută”, într-o tranzacție scurtă: `FOR UPDATE SKIP LOCKED` (două rulări
 * simultane nu iau aceeași lucrare), apoi `nextAttemptAt` mutat cu OUTBOX_LEASE_MS (o rulare de după nu o
 * mai vede scadentă). Momentul împrumutului e și „biletul” rulării: rezultatul se scrie doar dacă lucrarea
 * are încă biletul ei (altfel a luat-o între timp altă rulare, după ce împrumutul a expirat).
 * `attempts` numără doar încercările care au eșuat; o rulare care moare nu consumă din ele.
 */
const claimOne = async (db: Db, now: Date, ids: readonly number[] | undefined): Promise<ClaimedJob | null> =>
  db.transaction(async (tx) => {
    const [due] = await tx
      .select({ id: outbox.id })
      .from(outbox)
      .where(
        and(
          isNull(outbox.doneAt),
          lte(outbox.nextAttemptAt, now),
          lt(outbox.attempts, OUTBOX_MAX_ATTEMPTS),
          ids ? inArray(outbox.id, [...ids]) : undefined,
        ),
      )
      .orderBy(asc(outbox.nextAttemptAt), asc(outbox.id))
      .limit(1)
      .for('update', { skipLocked: true })
    if (!due) return null
    const [claimed] = await tx
      .update(outbox)
      .set({ nextAttemptAt: new Date(now.getTime() + OUTBOX_LEASE_MS) })
      .where(eq(outbox.id, due.id))
      .returning()
    return claimed ?? null
  })

/**
 * Fișierele de atașat, citite din stocare. Doar un fișier care chiar nu mai există (rândul din `files`
 * sau fișierul de pe disc) se sare, cu un rând în log: emailul pleacă fără el. Orice altă eroare (disc
 * indisponibil, drepturi) se aruncă, iar lucrarea se reia mai târziu.
 */
const loadAttachments = async (
  db: Db,
  jobId: number,
  fileIds: readonly number[],
  root: string | undefined,
): Promise<EmailAttachment[]> => {
  if (fileIds.length === 0) return []
  const rows = await db
    .select({ id: files.id, storageKey: files.storageKey, originalName: files.originalName, mimeType: files.mimeType })
    .from(files)
    .where(inArray(files.id, [...fileIds]))
  const attachments: EmailAttachment[] = []
  for (const fileId of fileIds) {
    const row = rows.find((candidate) => candidate.id === fileId)
    if (!row) {
      console.warn(`[outbox] Lucrarea #${jobId}: fișierul ${fileId} nu mai există; emailul pleacă fără el.`)
      continue
    }
    try {
      const content = await readStoredFile(row.storageKey, root)
      attachments.push({ filename: row.originalName, content, contentType: row.mimeType })
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error
      console.warn(`[outbox] Lucrarea #${jobId}: fișierul ${fileId} lipsește de pe disc; emailul pleacă fără el.`)
    }
  }
  return attachments
}

/**
 * Resend a refuzat adresa de răspuns (`replyTo`, scrisă de client): emailul pleacă și fără ea. Se
 * recunoaște după câmpul numit de Resend în eroare (`reply_to`), nu după orice „reply” din text.
 */
const replyToRefused = (error: unknown): boolean => /\breply_to\b/.test(errorText(error))

const sendQueuedEmail = async (db: Db, job: ClaimedJob, options: DeliverOutboxOptions): Promise<EmailResult> => {
  const payload = job.payload as OutboxEmailPayload
  const attachments = await loadAttachments(db, job.id, payload.attachmentFileIds ?? [], options.storageRoot)
  const message: OutgoingEmail = {
    to: payload.to,
    subject: payload.subject,
    html: payload.html,
    text: payload.text,
    replyTo: payload.replyTo,
    ...(attachments.length > 0 ? { attachments } : {}),
    idempotencyKey: outboxIdempotencyKey(job.id),
  }
  const send = options.send ?? sendEmail
  try {
    return await send(message)
  } catch (error) {
    if (!payload.replyTo || !replyToRefused(error)) throw error
    console.warn(`[outbox] Lucrarea #${job.id}: Resend a refuzat adresa de răspuns; emailul pleacă fără ea.`)
    const { replyTo: _replyTo, ...withoutReply } = message
    return send({ ...withoutReply, idempotencyKey: `${outboxIdempotencyKey(job.id)}-fara-raspuns` })
  }
}

type Outcome = Exclude<keyof DeliverOutboxReport, 'claimed'>

const deliverOne = async (db: Db, job: ClaimedJob, clock: () => Date, options: DeliverOutboxOptions): Promise<Outcome | null> => {
  // Rezultatul se scrie doar dacă lucrarea e încă a acestei rulări (același împrumut, încă nefăcută).
  const fence = and(eq(outbox.id, job.id), eq(outbox.nextAttemptAt, job.nextAttemptAt), isNull(outbox.doneAt))
  const write = async (values: Partial<typeof outbox.$inferInsert>, outcome: Outcome): Promise<Outcome | null> => {
    const updated = await db.update(outbox).set(values).where(fence).returning({ id: outbox.id })
    if (updated.length > 0) return outcome
    console.warn(`[outbox] Lucrarea #${job.id} a fost preluată între timp de altă rulare; rezultatul de aici nu se mai scrie.`)
    return null
  }
  const wait = (lastError: string, outcome: Outcome) =>
    write({ nextAttemptAt: new Date(clock().getTime() + WAIT_FOR_CONFIG_MS), lastError }, outcome)

  try {
    if (job.kind === 'email') {
      const result = await sendQueuedEmail(db, job, options)
      // Fără cheie Resend: nu e o încercare; emailul așteaptă cheia, nu se renunță la el.
      if (!result.sent) return await wait(NO_API_KEY_ERROR, 'waitingForKey')
    } else if (job.kind === 'revalidate') {
      const payload = job.payload as OutboxRevalidatePayload
      if (options.revalidate) await options.revalidate(payload)
      else if (!process.env.SITE_REVALIDATE_URL || !process.env.REVALIDATE_SECRET) return await wait(NO_SITE_CONFIG_ERROR, 'waitingForSite')
      else await deliverRevalidate(payload, { now: clock() })
    } else {
      throw new Error(`Lucrare de un fel necunoscut („${String(job.kind)}”).`)
    }
    return await write({ doneAt: clock(), lastError: null }, 'done')
  } catch (error) {
    const message = errorText(error)
    const attempts = job.attempts + 1
    if (attempts >= OUTBOX_MAX_ATTEMPTS) {
      console.error(`[outbox] Am renunțat la lucrarea #${job.id} (${job.kind}) după ${attempts} încercări: ${message}`)
      return write({ attempts, lastError: message }, 'gaveUp')
    }
    console.warn(`[outbox] Lucrarea #${job.id} (${job.kind}) n-a mers (încercarea ${attempts}); se reia mai târziu. ${message}`)
    return write({ attempts, lastError: message, nextAttemptAt: new Date(clock().getTime() + outboxRetryDelayMs(attempts)) }, 'retrying')
  }
}

/**
 * Trimite lucrările scadente din coadă (emailuri și anunțuri către site), câte una: `doneAt` la reușită;
 * la eșec `attempts` crește și încercarea următoare se amână (1, 5, 15 minute, apoi ore); după
 * OUTBOX_MAX_ATTEMPTS se renunță, cu ultima eroare păstrată. Fără RESEND_API_KEY un email nu e trimis
 * (la fel un anunț fără adresa site-ului): rămâne în coadă, cu eroarea care spune de ce, fără să consume
 * din încercări.
 *
 * Două rulări în același timp (după o cerere de pe site și sarcina programată) nu trimit de două ori: o
 * lucrare e „împrumutată” de o singură rulare (vezi `claimOne`), iar fiecare email are cheia lui pentru
 * Resend. Nu aruncă pentru o lucrare care nu merge; aruncă doar dacă baza nu răspunde.
 */
export const deliverOutbox = async (db: Db, options: DeliverOutboxOptions = {}): Promise<DeliverOutboxReport> => {
  const report: DeliverOutboxReport = { claimed: 0, done: 0, retrying: 0, gaveUp: 0, waitingForKey: 0, waitingForSite: 0 }
  if (options.ids && options.ids.length === 0) return report
  const fixed = options.now
  const clock = typeof fixed === 'function' ? fixed : fixed ? () => fixed : () => new Date()
  const limit = Math.min(Math.max(Math.trunc(options.limit ?? OUTBOX_BATCH) || OUTBOX_BATCH, 1), 500)

  report.gaveUp += await expireOld(db, clock())
  for (let index = 0; index < limit; index += 1) {
    const job = await claimOne(db, clock(), options.ids)
    if (!job) break
    report.claimed += 1
    const outcome = await deliverOne(db, job, clock, options)
    if (outcome) report[outcome] += 1
  }
  return report
}

/**
 * Cât ține o lucrare în coadă: după atât, Resend nu mai ține minte cheia emailului (o reîncercare l-ar putea
 * trimite a doua oară), iar o confirmare de ieri nu mai e de folos. Lucrările nefăcute mai vechi se trec la
 * „renunțat”, cu motivul (de exemplu emailurile adunate cât a lipsit cheia nu pleacă toate odată după).
 */
export const OUTBOX_MAX_AGE_MS = 24 * 60 * 60_000

export const EXPIRED_ERROR = 'Renunțat: n-a plecat în 24 de ore, iar acum ar fi prea târziu.'

const expireOld = async (db: Db, now: Date): Promise<number> => {
  const expired = await db
    .update(outbox)
    .set({
      attempts: OUTBOX_MAX_ATTEMPTS,
      lastError: sql`${EXPIRED_ERROR} || coalesce(' Ultima eroare: ' || ${outbox.lastError}, '')`,
    })
    .where(and(isNull(outbox.doneAt), lt(outbox.attempts, OUTBOX_MAX_ATTEMPTS), lt(outbox.createdAt, new Date(now.getTime() - OUTBOX_MAX_AGE_MS))))
    .returning({ id: outbox.id })
  if (expired.length > 0) console.error(`[outbox] Am renunțat la ${expired.length} lucrări mai vechi de 24 de ore.`)
  return expired.length
}

/** De când se socotește că un email „n-a plecat”: o jumătate de oră (trimiterea obișnuită ține câteva secunde). */
export const UNSENT_AFTER_MS = 30 * 60_000
/** Până în urmă cât se uită semnul din Acasă (altfel un email vechi la care s-a renunțat ar rămâne acolo mereu). */
const UNSENT_WINDOW_MS = 7 * 24 * 60 * 60_000

export type UnsentEmails = {
  /** Emailuri nefăcute de peste o jumătate de oră (din ultima săptămână), și cele la care s-a renunțat. */
  count: number
  /** Unele așteaptă cheia Resend: motivul de spus omului. */
  missingKey: boolean
}

/** Pentru Acasă (doar administratorul): emailurile care n-au plecat de peste o jumătate de oră și de ce. */
export const unsentEmails = async (db: DbOrTx, now: Date = new Date()): Promise<UnsentEmails> => {
  const [row] = await db
    .select({
      count: count(),
      missingKey: sql<number>`(count(*) filter (where ${outbox.lastError} = ${NO_API_KEY_ERROR}))::int`,
    })
    .from(outbox)
    .where(
      and(
        eq(outbox.kind, 'email'),
        isNull(outbox.doneAt),
        lt(outbox.createdAt, new Date(now.getTime() - UNSENT_AFTER_MS)),
        gte(outbox.createdAt, new Date(now.getTime() - UNSENT_WINDOW_MS)),
      ),
    )
  return { count: row?.count ?? 0, missingKey: (row?.missingKey ?? 0) > 0 }
}
