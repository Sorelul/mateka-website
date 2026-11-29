/**
 * Livrarea din coada `outbox` (`deliverOutbox`): două rulări în paralel trimit o singură dată; o rulare
 * care rămâne în urmă (împrumutul a expirat) nu mai scrie peste alta; fiecare email are cheia lui pentru
 * Resend (o reîncercare după o cădere n-o trimite de două ori); fără cheie Resend (sau fără adresa
 * site-ului) lucrarea așteaptă fără să consume încercări; la eșec se amână, după N încercări se renunță
 * (și se vede); atașamentele se citesc din stocare după `files.id`.
 */
import { mkdir, rm } from 'node:fs/promises'

import type { Db } from '@mateka/db'
import { files, outbox } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  deliverOutbox,
  enqueue,
  EXPIRED_ERROR,
  NO_API_KEY_ERROR,
  NO_SITE_CONFIG_ERROR,
  OUTBOX_LEASE_MS,
  OUTBOX_MAX_ATTEMPTS,
  outboxIdempotencyKey,
  outboxRetryDelayMs,
  unsentEmails,
  type OutgoingEmail,
} from '../src/outbox'
import { saveFile, storagePath } from '../src/storage'
import { testDb } from './helpers'
import { PNG, privateNow, tempStorage } from './requests-fixtures'

let db: Db
let storage: Awaited<ReturnType<typeof tempStorage>>

const email = async (now: Date, subject = `Test ${Math.random().toString(36).slice(2, 8)}`, extra: Partial<OutgoingEmail> = {}) =>
  (await enqueue(db, { kind: 'email', payload: { to: ['test@example.com'], subject, html: '<p>Test</p>', text: 'Test', ...extra } }, { now })).id

const jobOf = async (id: number) => (await db.select().from(outbox).where(eq(outbox.id, id)))[0]!

/** Un trimițător de probă: ține minte ce a „trimis” și poate răspunde încet. */
const recorder = (options: { delayMs?: number; fail?: string } = {}) => {
  const sent: OutgoingEmail[] = []
  const send = async (message: OutgoingEmail) => {
    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs))
    if (options.fail) throw new Error(options.fail)
    sent.push(message)
    return { sent: true as const, id: `test-${sent.length}` }
  }
  return { sent, send }
}

beforeAll(async () => {
  db = testDb()
  storage = await tempStorage('mateka-cereri-coada-')
})

afterAll(async () => {
  await db.$client.end()
  await storage.remove()
})

describe('o singură livrare', () => {
  it('două rulări în același timp trimit fiecare email o singură dată, cu cheia lui pentru Resend', async () => {
    const now = privateNow()
    const ids = [await email(now, 'Unu'), await email(now, 'Doi'), await email(now, 'Trei')]
    const { sent, send } = recorder({ delayMs: 40 })
    const reports = await Promise.all([
      deliverOutbox(db, { ids, now, send }),
      deliverOutbox(db, { ids, now, send }),
      deliverOutbox(db, { ids, now: new Date(now.getTime() + 1000), send }),
    ])
    expect(sent.map((message) => message.subject).sort()).toEqual(['Doi', 'Trei', 'Unu'])
    expect(sent.map((message) => message.idempotencyKey).sort()).toEqual(ids.map(outboxIdempotencyKey).sort())
    expect(reports.reduce((sum, report) => sum + report.claimed, 0)).toBe(3)
    expect(reports.reduce((sum, report) => sum + report.done, 0)).toBe(3)
    // `attempts` numără doar eșecurile.
    for (const id of ids) expect(await jobOf(id)).toMatchObject({ attempts: 0, lastError: null })
    for (const id of ids) expect((await jobOf(id)).doneAt).not.toBeNull()

    // Ce s-a trimis nu se mai trimite.
    expect(await deliverOutbox(db, { ids, now: new Date(now.getTime() + OUTBOX_LEASE_MS * 2), send })).toMatchObject({ claimed: 0 })
  })

  it('ia doar lucrările cerute și doar pe cele scadente', async () => {
    const now = privateNow()
    const due = await email(now)
    const later = await email(new Date(now.getTime() + 60_000))
    const other = await email(now)
    const { sent, send } = recorder()
    expect(await deliverOutbox(db, { ids: [due, later], now, send })).toMatchObject({ claimed: 1, done: 1 })
    expect(sent).toHaveLength(1)
    expect((await jobOf(later)).doneAt).toBeNull()
    expect((await jobOf(other)).doneAt).toBeNull()
    expect(await deliverOutbox(db, { ids: [], now, send })).toMatchObject({ claimed: 0 })
  })

  it('o rulare rămasă în urmă (împrumutul a expirat) nu mai scrie peste rularea care a preluat lucrarea', async () => {
    const now = privateNow()
    const id = await email(now)
    let release: () => void = () => {}
    const slowSent: OutgoingEmail[] = []
    const slow = async (message: OutgoingEmail) => {
      slowSent.push(message)
      await new Promise<void>((resolve) => (release = resolve))
      throw new Error('Resend a refuzat emailul: răspunsul a venit prea târziu (test)')
    }
    const first = deliverOutbox(db, { ids: [id], now, send: slow })
    while (slowSent.length === 0) await new Promise((resolve) => setTimeout(resolve, 5))

    // Împrumutul primei rulări a expirat: a doua o preia și o trimite (cu aceeași cheie).
    const later = new Date(now.getTime() + OUTBOX_LEASE_MS + 1000)
    const { sent, send } = recorder()
    expect(await deliverOutbox(db, { ids: [id], now: later, send })).toMatchObject({ claimed: 1, done: 1 })
    release()
    // Prima rulare vede că lucrarea nu mai e a ei: nu scrie eșecul peste „trimis”.
    expect(await first).toMatchObject({ claimed: 1, done: 0, retrying: 0 })
    expect(await jobOf(id)).toMatchObject({ doneAt: later, attempts: 0, lastError: null })
    expect(sent[0]!.idempotencyKey).toBe(slowSent[0]!.idempotencyKey)
  })

  it('căzut după trimitere, înainte de „trimis”: reîncercarea are aceeași cheie (Resend nu-l trimite a doua oară)', async () => {
    const now = privateNow()
    const id = await email(now)
    const keys: (string | undefined)[] = []
    const lostAfterSending = async (message: OutgoingEmail) => {
      keys.push(message.idempotencyKey)
      throw new Error('fetch failed: conexiunea s-a închis după trimitere (test)')
    }
    expect(await deliverOutbox(db, { ids: [id], now, send: lostAfterSending })).toMatchObject({ retrying: 1 })
    const { sent, send } = recorder()
    expect(await deliverOutbox(db, { ids: [id], now: new Date(now.getTime() + outboxRetryDelayMs(1)), send })).toMatchObject({ done: 1 })
    expect(sent[0]!.idempotencyKey).toBe(keys[0])
    expect(keys[0]).toBe(outboxIdempotencyKey(id))
  })
})

describe('fără configurare', () => {
  it('fără cheie Resend: emailul nu e trimis; rămâne în coadă, cu motivul, fără să consume încercări', async () => {
    const saved = process.env.RESEND_API_KEY
    delete process.env.RESEND_API_KEY
    try {
      const now = privateNow()
      const id = await email(now)
      // Trimițătorul adevărat (sendEmail), fără cheie.
      expect(await deliverOutbox(db, { ids: [id], now })).toMatchObject({ claimed: 1, done: 0, waitingForKey: 1 })
      const job = await jobOf(id)
      expect(job).toMatchObject({ doneAt: null, attempts: 0, lastError: NO_API_KEY_ERROR })
      expect(job.nextAttemptAt.getTime()).toBe(now.getTime() + 5 * 60_000)

      // De oricâte ori ar rula, nu se renunță la el.
      for (let round = 1; round <= OUTBOX_MAX_ATTEMPTS + 2; round += 1) {
        await deliverOutbox(db, { ids: [id], now: new Date(now.getTime() + round * 10 * 60_000) })
      }
      expect(await jobOf(id)).toMatchObject({ doneAt: null, attempts: 0 })

      // Cu cheia pusă, pleacă la următoarea rulare.
      const { send } = recorder()
      expect(await deliverOutbox(db, { ids: [id], now: new Date(now.getTime() + 24 * 60 * 60_000), send })).toMatchObject({ done: 1 })
    } finally {
      if (saved !== undefined) process.env.RESEND_API_KEY = saved
    }
  })

  it('un anunț către site fără adresa sau secretul site-ului așteaptă la fel', async () => {
    const saved = { url: process.env.SITE_REVALIDATE_URL, secret: process.env.REVALIDATE_SECRET }
    delete process.env.SITE_REVALIDATE_URL
    delete process.env.REVALIDATE_SECRET
    try {
      const now = privateNow()
      const { id } = await enqueue(db, { kind: 'revalidate', payload: { tags: ['catalog'] } }, { now })
      expect(await deliverOutbox(db, { ids: [id], now })).toMatchObject({ waitingForSite: 1 })
      expect(await jobOf(id)).toMatchObject({ doneAt: null, attempts: 0, lastError: NO_SITE_CONFIG_ERROR })
    } finally {
      if (saved.url !== undefined) process.env.SITE_REVALIDATE_URL = saved.url
      if (saved.secret !== undefined) process.env.REVALIDATE_SECRET = saved.secret
    }
  })
})

describe('la eșec', () => {
  it('se amână (1 minut, apoi 5), cu ultima eroare păstrată; ora e cea a fiecărei lucrări', async () => {
    const now = privateNow()
    const id = await email(now)
    const failing = recorder({ fail: 'Resend a refuzat emailul: test' })
    expect(await deliverOutbox(db, { ids: [id], now, send: failing.send })).toMatchObject({ claimed: 1, retrying: 1 })
    let job = await jobOf(id)
    expect(job).toMatchObject({ attempts: 1, doneAt: null, lastError: 'Resend a refuzat emailul: test' })
    expect(job.nextAttemptAt.getTime()).toBe(now.getTime() + outboxRetryDelayMs(1))
    expect(outboxRetryDelayMs(1)).toBe(60_000)

    // Înainte de termen nu se reia.
    expect(await deliverOutbox(db, { ids: [id], now: new Date(now.getTime() + 30_000), send: failing.send })).toMatchObject({ claimed: 0 })
    // Ceasul citit la fiecare lucrare (aici: o funcție).
    const second = new Date(now.getTime() + 60_000)
    await deliverOutbox(db, { ids: [id], now: () => second, send: failing.send })
    job = await jobOf(id)
    expect(job.attempts).toBe(2)
    expect(job.nextAttemptAt.getTime()).toBe(second.getTime() + 5 * 60_000)
  })

  it(`după ${OUTBOX_MAX_ATTEMPTS} încercări se renunță: rămâne nefăcută, cu eroarea, se numără pentru administrator și nu mai e luată`, async () => {
    const now = privateNow()
    const id = await email(now)
    await db.update(outbox).set({ attempts: OUTBOX_MAX_ATTEMPTS - 1, createdAt: now }).where(eq(outbox.id, id))
    const later = new Date(now.getTime() + 60 * 60_000)
    const before = (await unsentEmails(db, later)).count
    const failing = recorder({ fail: 'Tot nu merge' })
    expect(await deliverOutbox(db, { ids: [id], now, send: failing.send })).toMatchObject({ gaveUp: 1 })
    expect(await jobOf(id)).toMatchObject({ attempts: OUTBOX_MAX_ATTEMPTS, doneAt: null, lastError: 'Tot nu merge' })
    // Se vede în Acasă (pentru administrator), la fel ca celelalte care n-au plecat de peste o jumătate de oră.
    expect((await unsentEmails(db, later)).count).toBe(before)
    expect(before).toBeGreaterThanOrEqual(1)
    const { send } = recorder()
    expect(await deliverOutbox(db, { ids: [id], now: new Date(now.getTime() + 7 * 24 * 60 * 60_000), send })).toMatchObject({ claimed: 0 })
  })

  it('Resend refuză adresa de răspuns (scrisă de client): emailul pleacă fără ea', async () => {
    const now = privateNow()
    const id = await email(now, 'Cu răspuns', { replyTo: 'client@example.com' })
    const sent: OutgoingEmail[] = []
    const picky = async (message: OutgoingEmail) => {
      if (message.replyTo) throw new Error('Resend a refuzat emailul: Invalid `reply_to` field.')
      sent.push(message)
      return { sent: true as const, id: 'test' }
    }
    expect(await deliverOutbox(db, { ids: [id], now, send: picky })).toMatchObject({ done: 1 })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.replyTo).toBeUndefined()
  })

  it('anunțul către site: același drum (aici reușește)', async () => {
    const now = privateNow()
    const { id } = await enqueue(db, { kind: 'revalidate', payload: { paths: ['/'], tags: ['catalog'] } }, { now })
    const seen: unknown[] = []
    const report = await deliverOutbox(db, { ids: [id], now, revalidate: async (payload) => void seen.push(payload) })
    expect(report).toMatchObject({ done: 1 })
    expect(seen).toEqual([{ paths: ['/'], tags: ['catalog'] }])
  })
})

describe('atașamentele', () => {
  const storedPng = async () => {
    const stored = await saveFile({ visibility: 'private', bytes: PNG, mimeType: 'image/png' }, storage.root)
    if (!stored.ok) throw new Error('Fișierul de test nu s-a scris.')
    const [file] = await db
      .insert(files)
      .values({ visibility: 'private', storageKey: stored.data.storageKey, originalName: 'lista.png', mimeType: 'image/png', sizeBytes: PNG.byteLength })
      .returning({ id: files.id })
    return file!.id
  }

  it('se citesc din stocare după id; unul care lipsește (rândul) se sare, emailul pleacă fără el', async () => {
    const fileId = await storedPng()
    const now = privateNow()
    const id = await email(now, 'Cu poză', { attachmentFileIds: [fileId, 2_000_000_000] } as Partial<OutgoingEmail>)
    const { sent, send } = recorder()
    expect(await deliverOutbox(db, { ids: [id], now, send, storageRoot: storage.root })).toMatchObject({ done: 1 })
    expect(sent[0]!.attachments).toHaveLength(1)
    expect(sent[0]!.attachments![0]).toMatchObject({ filename: 'lista.png', contentType: 'image/png' })
    expect(new Uint8Array(sent[0]!.attachments![0]!.content)).toEqual(PNG)
  })

  it('o altă eroare la citire (aici: în locul fișierului e un folder) nu pierde poza: lucrarea se reia', async () => {
    const fileId = await storedPng()
    const [row] = await db.select({ storageKey: files.storageKey }).from(files).where(eq(files.id, fileId))
    const onDisk = storagePath(row!.storageKey, storage.root)
    await rm(onDisk)
    await mkdir(onDisk)
    const now = privateNow()
    const id = await email(now, 'Cu poză, disc ciudat', { attachmentFileIds: [fileId] } as Partial<OutgoingEmail>)
    const { sent, send } = recorder()
    expect(await deliverOutbox(db, { ids: [id], now, send, storageRoot: storage.root })).toMatchObject({ retrying: 1 })
    expect(sent).toHaveLength(0)
  })
})

describe('emailurile care n-au plecat', () => {
  it('după 24 de ore se renunță la ele, cu motivul (nu mai pleacă toate odată când apare cheia)', async () => {
    const now = privateNow()
    const old = await email(now, 'Confirmare veche')
    // createdAt e pus de bază (ora de acum): aici, momentul testului.
    await db.update(outbox).set({ lastError: NO_API_KEY_ERROR, createdAt: now }).where(eq(outbox.id, old))
    const fresh = await email(new Date(now.getTime() + 23 * 60 * 60_000), 'Confirmare de azi')
    await db.update(outbox).set({ createdAt: new Date(now.getTime() + 23 * 60 * 60_000) }).where(eq(outbox.id, fresh))
    const { sent, send } = recorder()
    const report = await deliverOutbox(db, { ids: [old, fresh], now: new Date(now.getTime() + 24 * 60 * 60_000 + 1000), send })
    expect(report).toMatchObject({ gaveUp: expect.any(Number), done: 1 })
    expect(report.gaveUp).toBeGreaterThanOrEqual(1)
    expect(sent.map((message) => message.subject)).toEqual(['Confirmare de azi'])
    const expired = await jobOf(old)
    expect(expired).toMatchObject({ doneAt: null, attempts: OUTBOX_MAX_ATTEMPTS })
    expect(expired.lastError).toBe(`${EXPIRED_ERROR} Ultima eroare: ${NO_API_KEY_ERROR}`)
  })

  it('Acasă numără emailurile nefăcute de peste o jumătate de oră și spune când lipsește cheia', async () => {
    const now = privateNow()
    const before = await unsentEmails(db, new Date(now.getTime() + 40 * 60_000))
    const waiting = await email(now, 'Așteaptă cheia')
    await db.update(outbox).set({ lastError: NO_API_KEY_ERROR, createdAt: now }).where(eq(outbox.id, waiting))
    const recent = await email(new Date(now.getTime() + 25 * 60_000), 'Abia pusă')
    await db.update(outbox).set({ createdAt: new Date(now.getTime() + 25 * 60_000) }).where(eq(outbox.id, recent))
    const sentOne = await email(now, 'Trimis')
    await db.update(outbox).set({ doneAt: now, createdAt: now }).where(eq(outbox.id, sentOne))
    const after = await unsentEmails(db, new Date(now.getTime() + 40 * 60_000))
    expect(after.count).toBe(before.count + 1)
    expect(after.missingKey).toBe(true)
  })
})
