/**
 * Oferta: previzualizarea (exact ce primește clientul), trimiterea pe email (directă, doar pe versiunea
 * văzută, scrisă doar când emailul chiar a plecat) și „Am trimis” pe WhatsApp.
 */
import type { Db } from '@mateka/db'
import { auditLog, quoteOfferSends, quoteRequests, siteSettings } from '@mateka/db/schema'
import { and, desc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { EmailResult } from '../src/email'
import type { OutgoingEmail } from '../src/outbox'
import type { Actor, Result } from '../src/services/context'
import { addRequestNote, changeRequestStage, createPhoneRequest } from '../src/services/requests'
import { addRequestLine, updateOffer } from '../src/services/requests-lines'
import {
  EMAIL_FAILED,
  EMAIL_MAYBE_SENT,
  NO_CLIENT_EMAIL,
  NO_EMAIL_KEY,
  NO_WHATSAPP,
  previewOffer,
  recordWhatsappOffer,
  sendOfferEmail,
} from '../src/services/requests-offer'
import { REQUEST_CONFLICT } from '../src/services/requests-shared'
import { contextFor, createTestUser, testDb } from './helpers'
import { insertProduct, newEmail, newPhone, privateNow, setSiteSettings, usePhonePrefix, type TestProduct } from './requests-fixtures'

usePhonePrefix('104')

let db: Db
let vanzari: Actor
let vede: Actor
let dulap: TestProduct

const okData = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

/** Un trimițător de probă: ține minte ce a trimis; răspunde ce i se spune. */
const sender = (answer: () => Promise<EmailResult> = async () => ({ sent: true, id: 'test' }), delayMs = 0) => {
  const sent: OutgoingEmail[] = []
  const send = async (message: OutgoingEmail) => {
    sent.push(message)
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
    return answer()
  }
  return { sent, send }
}

/** O cerere cu un rând de cherestea cu preț (0,6 m³ × 1.450 lei), livrare în Tulcea, transport 150 lei. */
const readyRequest = async (overrides: Record<string, unknown> = {}, now = privateNow()) => {
  const ctx = contextFor(db, vanzari, now)
  const { id } = okData(
    await createPhoneRequest(ctx, {
      name: 'Test local',
      phone: newPhone().written,
      email: newEmail(),
      delivery: 'city',
      address: 'Str. Test 4',
      message: '',
      projectNote: '',
      needsHelp: false,
      ...overrides,
    }),
  )
  const added = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'product', productId: dulap.id, lengthM: 4, quantity: 20 } }))
  // Rândul pornește fără preț: îl pune colegul (aici, prețul din catalog).
  const { version } = okData(
    await updateOffer(ctx, {
      requestId: id,
      version: added.version,
      deliveryCost: '150',
      validDays: 7,
      note: 'Livrăm joi.',
      prices: [{ itemId: added.itemId, unitPrice: '1.450' }],
    }),
  )
  return { id, version, now }
}

const sendsOf = (id: number) => db.select().from(quoteOfferSends).where(eq(quoteOfferSends.requestId, id))
const rowOf = async (id: number) => (await db.select().from(quoteRequests).where(eq(quoteRequests.id, id)))[0]!

beforeAll(async () => {
  db = testDb()
  await setSiteSettings(db, { email: 'depozit@example.com', phones: [{ number: '0700 000 001' }] })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  vede = await createTestUser(db, { role: 'vede' })
  dulap = await insertProduct(db, { kind: 'lumber', lumberType: 'dulap', thicknessCm: 5, widthCm: 15, lengthsM: [4], priceBani: 145_000, priceUnit: 'm3' })
})

afterAll(async () => {
  await db.delete(siteSettings)
  await db.$client.end()
})

describe('previzualizarea', () => {
  it('cât lipsește ceva, spune ce; apoi arată exact ce primește clientul, cu versiunea', async () => {
    const ctx = contextFor(db, vanzari)
    const { id } = okData(
      await createPhoneRequest(ctx, { name: 'Test local', phone: newPhone().written, email: '', delivery: 'city', address: '', message: '', projectNote: '', needsHelp: false }),
    )
    const empty = okData(await previewOffer(contextFor(db, vede), id))
    expect(empty).toMatchObject({ version: 1, offer: null, whatsapp: null })
    expect(empty.problems).toEqual([
      'Cererea nu are niciun rând. Adaugă rândurile (din poză sau de la telefon) și pune prețurile.',
      'Completează transportul (pune 0 dacă e gratuit).',
      'Scrie adresa de livrare.',
    ])

    const ready = await readyRequest()
    const preview = okData(await previewOffer(contextFor(db, vede, ready.now), ready.id, { siteUrl: 'https://exemplu.ro' }))
    expect(preview).toMatchObject({ version: ready.version, problems: [] })
    expect(preview.offer).toMatchObject({
      totalBani: 102_000,
      subject: 'Oferta ta de la Mateka Pro Distribution · 1.020,00 lei',
      content: {
        delivery: 'city',
        address: 'Str. Test 4',
        deliveryCostBani: 15_000,
        note: 'Livrăm joi.',
        validDays: 7,
        items: [{ kind: 'lumber', label: 'Dulap 5 × 15 cm · 4 m', quantity: 20, volumeM3: 0.6, unitPriceBani: 145_000, lineTotalBani: 87_000 }],
      },
    })
    expect(preview.offer!.text).toContain('Transport: 150,00 lei')
    expect(preview.whatsapp!.url).toContain('https://wa.me/40700')
  })
})

describe('pe email', () => {
  it('pleacă direct, se notează cu ce a primit clientul și cererea trece la „Așteaptă răspuns”', async () => {
    const ready = await readyRequest()
    const { sent, send } = sender()
    const ctx = contextFor(db, vanzari, ready.now)
    const result = okData(await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send, siteUrl: 'https://exemplu.ro' }))
    const row = await rowOf(ready.id)
    expect(result).toMatchObject({ sent: true, version: ready.version + 1, message: `Oferta a plecat pe email la ${row.email}.` })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ to: [row.email], replyTo: 'depozit@example.com', subject: 'Oferta ta de la Mateka Pro Distribution · 1.020,00 lei' })

    expect(row).toMatchObject({
      stage: 'asteapta',
      stageChangedAt: ready.now,
      offerSentAt: ready.now,
      offerSentVia: 'email',
      offerSentById: vanzari.id,
      offerValidUntil: new Date(ready.now.getTime() + 7 * 24 * 60 * 60 * 1000),
      version: ready.version + 1,
    })
    const [record] = await sendsOf(ready.id)
    expect(record).toMatchObject({ sentVia: 'email', recipient: row.email, totalBani: 102_000, sentById: vanzari.id })
    expect(record!.content).toMatchObject({ deliveryCostBani: 15_000, items: [{ lineTotalBani: 87_000 }] })
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'quote_request'), eq(auditLog.entityId, String(ready.id))))
      .orderBy(desc(auditLog.id))
      .limit(1)
    expect(audit).toMatchObject({ action: 'send_offer', summary: `A trimis oferta pe email la ${row.email}: 1.020,00 lei.` })
  })

  it('fără cheie Resend (sau dacă Resend refuză): eroare clară și nimic notat', async () => {
    const ready = await readyRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const noKey = sender(async () => ({ sent: false, reason: 'no_api_key' }))
    expect(await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: noKey.send })).toEqual({
      ok: false,
      error: { code: 'invalid', message: NO_EMAIL_KEY },
    })
    const refused = sender(async () => {
      throw new Error('Resend a refuzat emailul: test')
    })
    expect(await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: refused.send })).toEqual({
      ok: false,
      error: { code: 'invalid', message: EMAIL_FAILED },
    })

    // Și cu trimițătorul adevărat, fără cheie.
    const saved = process.env.RESEND_API_KEY
    delete process.env.RESEND_API_KEY
    try {
      expect(await sendOfferEmail(ctx, { id: ready.id, version: ready.version })).toMatchObject({ ok: false, error: { message: NO_EMAIL_KEY } })
    } finally {
      if (saved !== undefined) process.env.RESEND_API_KEY = saved
    }

    expect(await sendsOf(ready.id)).toHaveLength(0)
    expect(await rowOf(ready.id)).toMatchObject({ stage: 'oferta', offerSentAt: null, version: ready.version })
  })

  it('Resend nu răspunde: „nu știm sigur dacă a plecat”, nimic notat; din nou, aceeași cheie (nu pleacă de două ori)', async () => {
    const ready = await readyRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const timedOut = sender(async () => {
      throw new Error('Resend a refuzat emailul: Unable to fetch data. The request could not be resolved.')
    })
    expect(await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: timedOut.send })).toEqual({
      ok: false,
      error: { code: 'invalid', message: EMAIL_MAYBE_SENT },
    })
    expect(await sendsOf(ready.id)).toHaveLength(0)
    // Între timp un coleg scrie o notiță (versiune nouă): cheia rămâne aceeași, pentru că oferta e aceeași.
    const noted = okData(await addRequestNote(ctx, { requestId: ready.id, text: 'Revin.' }))
    const working = sender()
    expect(okData(await sendOfferEmail(ctx, { id: ready.id, version: noted.version }, { send: working.send })).sent).toBe(true)
    expect(working.sent[0]!.idempotencyKey).toBe(timedOut.sent[0]!.idempotencyKey)
    expect(working.sent[0]!.idempotencyKey).toMatch(/^oferta-[0-9]+-[0-9a-f]{32}-0$/)
  })

  it('doar pe versiunea văzută: dacă cererea s-a schimbat, nu pleacă nimic', async () => {
    const ready = await readyRequest()
    okData(await updateOffer(contextFor(db, vanzari), { requestId: ready.id, version: ready.version, validDays: 3 }))
    const { sent, send } = sender()
    expect(await sendOfferEmail(contextFor(db, vanzari), { id: ready.id, version: ready.version }, { send })).toEqual({
      ok: false,
      error: { code: 'conflict', message: REQUEST_CONFLICT },
    })
    expect(sent).toHaveLength(0)
  })

  it('apăsat de două ori în același timp: pleacă un singur email', async () => {
    const ready = await readyRequest()
    const { sent, send } = sender(undefined, 50)
    const ctx = contextFor(db, vanzari, ready.now)
    const results = await Promise.all([
      sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send }),
      sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send }),
    ])
    expect(sent).toHaveLength(1)
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.find((result) => !result.ok)).toMatchObject({ ok: false, error: { code: 'conflict' } })
    expect(await sendsOf(ready.id)).toHaveLength(1)
  })

  it('a doua trimitere în 10 minute cere confirmare; cu confirmarea pleacă', async () => {
    const ready = await readyRequest()
    const { sent, send } = sender()
    const first = okData(await sendOfferEmail(contextFor(db, vanzari, ready.now), { id: ready.id, version: ready.version }, { send }))
    if (!first.sent) throw new Error('Trebuia să plece.')
    const soon = contextFor(db, vanzari, new Date(ready.now.getTime() + 3 * 60_000))
    expect(okData(await sendOfferEmail(soon, { id: ready.id, version: first.version }, { send }))).toEqual({
      sent: false,
      needsConfirm: true,
      message: 'Oferta a plecat pe email acum 3 minute. O trimiți din nou?',
    })
    expect(sent).toHaveLength(1)
    expect(okData(await sendOfferEmail(soon, { id: ready.id, version: first.version, confirmResend: true }, { send })).sent).toBe(true)
    expect(sent).toHaveLength(2)
    expect(await sendsOf(ready.id)).toHaveLength(2)
  })

  it('fără emailul clientului, cu ce lipsește din ofertă sau fără drept: refuzat', async () => {
    const noEmail = await readyRequest({ email: '' })
    const { sent, send } = sender()
    expect(await sendOfferEmail(contextFor(db, vanzari), { id: noEmail.id, version: noEmail.version }, { send })).toEqual({
      ok: false,
      error: { code: 'invalid', message: NO_CLIENT_EMAIL },
    })
    const unpriced = okData(
      await createPhoneRequest(contextFor(db, vanzari), { name: 'Test local', phone: newPhone().written, email: newEmail(), delivery: 'pickup', address: '', message: '', projectNote: '', needsHelp: false }),
    )
    expect(await sendOfferEmail(contextFor(db, vanzari), { id: unpriced.id, version: 1 }, { send })).toMatchObject({
      ok: false,
      error: { code: 'invalid', message: expect.stringContaining('niciun rând') },
    })
    expect(await sendOfferEmail(contextFor(db, vede), { id: noEmail.id, version: noEmail.version }, { send })).toMatchObject({
      ok: false,
      error: { code: 'forbidden' },
    })
    expect(sent).toHaveLength(0)
  })

  it('o cerere încheiată rămâne încheiată după o ofertă nouă', async () => {
    const ready = await readyRequest()
    const won = okData(await changeRequestStage(contextFor(db, vanzari), { id: ready.id, version: ready.version, stage: 'castigata' }))
    const { send } = sender()
    okData(await sendOfferEmail(contextFor(db, vanzari), { id: ready.id, version: won.version }, { send }))
    expect((await rowOf(ready.id)).stage).toBe('castigata')
  })
})

describe('pe WhatsApp', () => {
  it('„Am trimis” notează trimiterea pe numărul clientului, tot după versiunea văzută', async () => {
    const ready = await readyRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    expect(await recordWhatsappOffer(ctx, { id: ready.id, version: ready.version - 1 })).toMatchObject({ ok: false, error: { code: 'conflict' } })
    const result = okData(await recordWhatsappOffer(ctx, { id: ready.id, version: ready.version }))
    const row = await rowOf(ready.id)
    expect(result).toMatchObject({ version: ready.version + 1, message: 'Oferta e notată ca trimisă pe WhatsApp.' })
    expect(row).toMatchObject({ stage: 'asteapta', offerSentVia: 'whatsapp', offerSentAt: ready.now })
    expect(await sendsOf(ready.id)).toMatchObject([{ sentVia: 'whatsapp', recipient: row.phone, totalBani: 102_000 }])
  })

  it('un telefon care nu arată a număr: refuzat', async () => {
    const ready = await readyRequest({ phone: 'int. 12' })
    expect(await recordWhatsappOffer(contextFor(db, vanzari), { id: ready.id, version: ready.version })).toEqual({
      ok: false,
      error: { code: 'invalid', message: NO_WHATSAPP },
    })
  })
})

describe('cheia ofertei pentru Resend', () => {
  const timedOut = () =>
    sender(async () => {
      throw Object.assign(new Error('Resend a refuzat emailul: Internal server error.'), { statusCode: 500 })
    })

  it('aceeași peste miezul nopții (data din HTML nu contează); alta după o trimitere notată sau altă adresă de răspuns', async () => {
    const ready = await readyRequest({}, new Date('2003-03-03T21:00:00Z'))
    const beforeMidnight = timedOut()
    expect(
      await sendOfferEmail(contextFor(db, vanzari, new Date('2003-03-03T21:58:00Z')), { id: ready.id, version: ready.version }, { send: beforeMidnight.send }),
    ).toMatchObject({ ok: false, error: { message: EMAIL_MAYBE_SENT } })
    const afterMidnight = sender()
    const sent = okData(
      await sendOfferEmail(contextFor(db, vanzari, new Date('2003-03-03T22:05:00Z')), { id: ready.id, version: ready.version }, { send: afterMidnight.send }),
    )
    expect(afterMidnight.sent[0]!.html).not.toBe(beforeMidnight.sent[0]!.html)
    expect(afterMidnight.sent[0]!.idempotencyKey).toBe(beforeMidnight.sent[0]!.idempotencyKey)

    // După o trimitere notată, o retrimitere confirmată are altă cheie.
    if (!sent.sent) throw new Error('Trebuia să plece.')
    const again = sender()
    okData(
      await sendOfferEmail(contextFor(db, vanzari, new Date('2003-03-03T22:06:00Z')), { id: ready.id, version: sent.version, confirmResend: true }, { send: again.send }),
    )
    expect(again.sent[0]!.idempotencyKey).not.toBe(afterMidnight.sent[0]!.idempotencyKey)

    // Altă adresă de răspuns (din Date de pe site) = altă cheie.
    const other = await readyRequest({}, new Date('2003-04-04T10:00:00Z'))
    const first = timedOut()
    await sendOfferEmail(contextFor(db, vanzari, new Date('2003-04-04T10:00:00Z')), { id: other.id, version: other.version }, { send: first.send })
    await setSiteSettings(db, { email: 'alt-depozit@example.com', phones: [{ number: '0700 000 001' }] })
    try {
      const second = timedOut()
      await sendOfferEmail(contextFor(db, vanzari, new Date('2003-04-04T10:01:00Z')), { id: other.id, version: other.version }, { send: second.send })
      expect(second.sent[0]!.idempotencyKey).not.toBe(first.sent[0]!.idempotencyKey)
    } finally {
      await setSiteSettings(db, { email: 'depozit@example.com', phones: [{ number: '0700 000 001' }] })
    }
  })

  it('un refuz clar (4xx) spune că nu a plecat; un 5xx, că nu știm', async () => {
    const ready = await readyRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const refused = sender(async () => {
      throw Object.assign(new Error('Resend a refuzat emailul: The `to` field is invalid.'), { statusCode: 422 })
    })
    expect(await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: refused.send })).toMatchObject({ ok: false, error: { message: EMAIL_FAILED } })
    expect(await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: timedOut().send })).toMatchObject({ ok: false, error: { message: EMAIL_MAYBE_SENT } })
  })
})
