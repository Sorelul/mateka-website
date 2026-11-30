/**
 * Reducerea și PDF-ul ofertei, prin servicii: prețul standard pus de om (niciodată din catalog), istoricul,
 * reducerea în procente, oprirea ofertei cu un standard prea mic, instantaneul trimiterii (cu firma, fără ea
 * în cheia pentru Resend), PDF-ul atașat la email (aceiași octeți la o reîncercare din aceeași zi, 409 =
 * „poate a plecat”), PDF-ul previzualizării și al fiecărei trimiteri, lungimile scoase de la produs.
 */
import type { Db } from '@mateka/db'
import { auditLog, productLengths, quoteOfferSends, quoteRequestItems, quoteRequests, siteSettings } from '@mateka/db/schema'
import type { OfferSendContent } from '@mateka/db/values'
import { and, desc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { EmailResult } from '../src/email'
import { LIST_PRICE_NOT_HIGHER } from '../src/forms/requests'
import type { OutgoingEmail } from '../src/outbox'
import { renderOfferPdf } from '../src/pdf/offer'
import type { Actor, Result } from '../src/services/context'
import { createPhoneRequest, getRequest, updateRequestContact } from '../src/services/requests'
import { addRequestLine, updateOffer, updateRequestLine } from '../src/services/requests-lines'
import {
  EMAIL_MAYBE_SENT,
  EMAIL_SENT_EARLIER,
  offerPdfPreview,
  previewOffer,
  recordWhatsappOffer,
  sendOfferEmail,
  sentOfferPdf,
} from '../src/services/requests-offer'
import { LUMBER_GONE, submitSiteQuote } from '../src/services/requests-site'
import { contextFor, createTestUser, testDb } from './helpers'
import {
  insertProduct,
  newEmail,
  newPhone,
  privateNow,
  setSiteSettings,
  siteInput,
  tempStorage,
  usePhonePrefix,
  type TestProduct,
} from './requests-fixtures'

usePhonePrefix('105')

let db: Db
let vanzari: Actor
let vede: Actor
let fara: Actor
let dulap: TestProduct
let cuie: TestProduct

const COMPANY = {
  companyName: 'Firmă de test SRL',
  companyCif: 'RO00000000',
  companyRegCom: 'J00/000/2000',
  companyRegisteredAddress: 'Str. Test 9, Tulcea',
  companyShareCapital: '200 lei',
}

const okData = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

/** Schimbă numele clientului pe cerere (restul contactului rămâne). */
const rename = async (id: number, version: number, name: string) => {
  const [row] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, id))
  return okData(
    await updateRequestContact(contextFor(db, vanzari), {
      id,
      version,
      name,
      phone: row!.phone,
      email: row!.email ?? '',
      delivery: row!.delivery,
      address: row!.address ?? '',
      message: row!.message ?? '',
      projectNote: row!.projectNote ?? '',
      needsHelp: row!.needsHelp,
    }),
  )
}

/** Un trimițător de probă: ține minte ce a trimis; răspunde ce i se spune. */
const sender = (answer: () => Promise<EmailResult> = async () => ({ sent: true, id: 'test' })) => {
  const sent: OutgoingEmail[] = []
  const send = async (message: OutgoingEmail) => {
    sent.push(message)
    return answer()
  }
  return { sent, send }
}

const failing = (statusCode: number | null, message = 'Resend a refuzat emailul: test') =>
  sender(async () => {
    throw Object.assign(new Error(message), { statusCode })
  })

/**
 * O cerere cu un dulap (0,6 m³ la 1.450 lei, standard 1.600) și un produs fără reducere (2 × 45 lei),
 * livrare în Tulcea, transport 150 lei: total 1.110 lei, standard 1.050 lei pe rânduri, reducere 90 lei.
 */
const discountedRequest = async (now = privateNow()) => {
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
    }),
  )
  const first = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'product', productId: dulap.id, lengthM: 4, quantity: 20 } }))
  const second = okData(await addRequestLine(ctx, { requestId: id, version: first.version, line: { source: 'product', productId: cuie.id, quantity: 2 } }))
  const { version } = okData(
    await updateOffer(ctx, {
      requestId: id,
      version: second.version,
      deliveryCost: '150',
      validDays: 7,
      note: 'Livrăm joi.',
      prices: [
        { itemId: first.itemId, unitPrice: '1.450', listUnitPrice: '1.600' },
        { itemId: second.itemId, unitPrice: '45' },
      ],
    }),
  )
  return { id, version, now, lumberItemId: first.itemId, productItemId: second.itemId }
}

const itemsOf = (id: number) => db.select().from(quoteRequestItems).where(eq(quoteRequestItems.requestId, id))
const sendsOf = (id: number) => db.select().from(quoteOfferSends).where(eq(quoteOfferSends.requestId, id)).orderBy(quoteOfferSends.id)
const lastAudit = async (id: number) =>
  (
    await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'quote_request'), eq(auditLog.entityId, String(id))))
      .orderBy(desc(auditLog.id))
      .limit(1)
  )[0]!

beforeAll(async () => {
  db = testDb()
  await setSiteSettings(db, { email: 'depozit@example.com', phones: [{ number: '0700 000 001' }], ...COMPANY })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  vede = await createTestUser(db, { role: 'vede' })
  fara = await createTestUser(db, { role: 'altfel' })
  // Prețurile din catalog sunt și ele aici: niciunul nu are voie să devină preț standard.
  dulap = await insertProduct(db, { kind: 'lumber', thicknessCm: 5, widthCm: 15, lengthsM: [3, 4, 6], priceBani: 170_000, priceUnit: 'm3', saleMode: 'quote' })
  cuie = await insertProduct(db, { kind: 'product', title: 'Cuie test', priceBani: 5_000, priceUnit: 'sac' })
})

afterAll(async () => {
  await db.delete(siteSettings)
  await db.$client.end()
})

describe('prețul standard pe rânduri', () => {
  it('pornește gol (nici din catalog), se pune și se scoate pe rând, cu istoric', async () => {
    const ctx = contextFor(db, vanzari)
    const { id } = okData(
      await createPhoneRequest(ctx, { name: 'Test local', phone: newPhone().written, email: '', delivery: 'pickup', address: '', message: '', projectNote: '', needsHelp: false }),
    )
    const added = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'product', productId: dulap.id, lengthM: 4, quantity: 10 } }))
    const detail = okData(await getRequest(ctx, id))
    expect(detail.items[0]).toMatchObject({ listUnitPriceBani: null, unitPriceBani: null, suggestedPriceBani: 170_000 })

    // „Folosește prețul din catalog” pune doar prețul, nu și standardul.
    const catalog = okData(await updateOffer(ctx, { requestId: id, version: added.version, prices: [{ itemId: added.itemId, unitPrice: '1.700', priceBasis: 'm3' }] }))
    expect((await itemsOf(id))[0]).toMatchObject({ unitPriceBani: 170_000, listUnitPriceBani: null })

    const listed = okData(await updateRequestLine(ctx, { requestId: id, version: catalog.version, itemId: added.itemId, listUnitPrice: '1.900' }))
    expect((await itemsOf(id))[0]).toMatchObject({ listUnitPriceBani: 190_000 })
    expect(await lastAudit(id)).toMatchObject({
      summary: expect.stringContaining('prețul standard'),
      changes: { listUnitPriceBani: { from: null, to: 190_000 } },
    })

    okData(await updateRequestLine(ctx, { requestId: id, version: listed.version, itemId: added.itemId, listUnitPrice: '' }))
    expect((await itemsOf(id))[0]).toMatchObject({ listUnitPriceBani: null })
    expect((await lastAudit(id)).changes).toMatchObject({ listUnitPriceBani: { from: 190_000, to: null } })
  })

  it('alt fel de preț (m³ / bucată) golește prețul standard, cu istoric, dacă nu vine unul nou odată cu el', async () => {
    const ready = await discountedRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const lumberRow = async () => (await itemsOf(ready.id)).find((item) => item.id === ready.lumberItemId)!

    // Pe rând: felul prețului se schimbă, standardul se golește.
    const piece = okData(await updateRequestLine(ctx, { requestId: ready.id, version: ready.version, itemId: ready.lumberItemId, priceBasis: 'piece' }))
    expect(await lumberRow()).toMatchObject({ priceBasis: 'piece', unitPriceBani: 145_000, listUnitPriceBani: null })
    expect(await lastAudit(ready.id)).toMatchObject({
      summary: expect.stringContaining('prețul standard'),
      changes: { priceBasis: { from: 'm3', to: 'piece' }, listUnitPriceBani: { from: 160_000, to: null } },
    })

    // Cu un standard nou în aceeași schimbare: rămâne cel nou.
    const both = okData(
      await updateRequestLine(ctx, { requestId: ready.id, version: piece.version, itemId: ready.lumberItemId, priceBasis: 'm3', listUnitPrice: '1.700' }),
    )
    expect(await lumberRow()).toMatchObject({ priceBasis: 'm3', listUnitPriceBani: 170_000 })

    // Același fel ca înainte: standardul rămâne.
    const same = okData(await updateRequestLine(ctx, { requestId: ready.id, version: both.version, itemId: ready.lumberItemId, priceBasis: 'm3', unitPrice: '1.500' }))
    expect(await lumberRow()).toMatchObject({ listUnitPriceBani: 170_000 })

    // Prin oferta în lucru (de exemplu prețurile din catalog, cu felul lor): la fel, cu istoric.
    okData(await updateOffer(ctx, { requestId: ready.id, version: same.version, prices: [{ itemId: ready.lumberItemId, unitPrice: '40', priceBasis: 'piece' }] }))
    expect(await lumberRow()).toMatchObject({ priceBasis: 'piece', unitPriceBani: 4_000, listUnitPriceBani: null })
    expect((await lastAudit(ready.id)).changes).toMatchObject({
      prices: { to: [{ itemId: ready.lumberItemId, basisFrom: 'm3', basisTo: 'piece', listFrom: 170_000, listTo: null }] },
    })
  })

  it('reducerea în procente pune prețul din standard, doar pe rândurile cu standard', async () => {
    const ready = await discountedRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const discounted = okData(await updateOffer(ctx, { requestId: ready.id, version: ready.version, discountPercent: '10' }))
    const items = await itemsOf(ready.id)
    expect(items.find((item) => item.id === ready.lumberItemId)).toMatchObject({ unitPriceBani: 144_000, listUnitPriceBani: 160_000 })
    expect(items.find((item) => item.id === ready.productItemId)).toMatchObject({ unitPriceBani: 4_500, listUnitPriceBani: null })
    const audit = await lastAudit(ready.id)
    expect(audit.summary).toContain('reducere de 10% din prețul standard')
    expect(audit.changes).toMatchObject({
      prices: { to: [{ itemId: ready.lumberItemId, from: 145_000, to: 144_000, listFrom: 160_000, listTo: 160_000 }] },
    })

    // „Scoate reducerea”: standardul se golește, prețul rămâne.
    okData(await updateOffer(ctx, { requestId: ready.id, version: discounted.version, prices: [{ itemId: ready.lumberItemId, listUnitPrice: null }] }))
    expect((await itemsOf(ready.id)).find((item) => item.id === ready.lumberItemId)).toMatchObject({ unitPriceBani: 144_000, listUnitPriceBani: null })
    expect(await lastAudit(ready.id)).toMatchObject({ summary: expect.stringContaining('prețurile standard') })

    // Fără niciun standard: spune ce e de făcut.
    const { id } = okData(
      await createPhoneRequest(ctx, { name: 'Test local', phone: newPhone().written, email: '', delivery: 'pickup', address: '', message: '', projectNote: '', needsHelp: false }),
    )
    expect(await updateOffer(ctx, { requestId: id, version: 1, discountPercent: 10 })).toMatchObject({
      ok: false,
      error: { code: 'invalid', message: expect.stringContaining('Niciun rând nu are preț standard') },
    })
  })

  it('un standard care nu e mai mare decât prețul oprește oferta', async () => {
    const ready = await discountedRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const { version } = okData(await updateRequestLine(ctx, { requestId: ready.id, version: ready.version, itemId: ready.lumberItemId, listUnitPrice: '1.450' }))
    const preview = okData(await previewOffer(contextFor(db, vede, ready.now), ready.id))
    expect(preview.offer).toBeNull()
    expect(preview.problems.join(' ')).toContain(LIST_PRICE_NOT_HIGHER.toLowerCase().slice(1))
    const { sent, send } = sender()
    expect(await sendOfferEmail(ctx, { id: ready.id, version }, { send })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(sent).toHaveLength(0)
    expect((okData(await getRequest(ctx, ready.id))).offer.problems).toEqual([
      expect.stringContaining('prețul standard trebuie să fie mai mare decât prețul din ofertă'),
    ])
  })
})

describe('trimiterea cu reducere', () => {
  it('instantaneul are prețurile standard și firma; emailul are standardul tăiat și PDF-ul atașat', async () => {
    const ready = await discountedRequest()
    const { sent, send } = sender()
    const result = okData(await sendOfferEmail(contextFor(db, vanzari, ready.now), { id: ready.id, version: ready.version }, { send }))
    expect(result.sent).toBe(true)

    const [record] = await sendsOf(ready.id)
    const content = record!.content as OfferSendContent
    expect(record!.totalBani).toBe(111_000)
    expect(content.items).toEqual([
      expect.objectContaining({ unitPriceBani: 145_000, lineTotalBani: 87_000, listUnitPriceBani: 160_000, listLineTotalBani: 96_000 }),
      expect.objectContaining({ unitPriceBani: 4_500, lineTotalBani: 9_000, listUnitPriceBani: null, listLineTotalBani: null }),
    ])
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, ready.id))
    expect(content.client).toEqual({ name: 'Test local', phone: request!.phone, email: request!.email })
    expect(content.company).toEqual({
      name: 'Firmă de test SRL',
      cif: 'RO00000000',
      regCom: 'J00/000/2000',
      registeredAddress: 'Str. Test 9, Tulcea',
      shareCapital: '200 lei',
      depotAddress: 'Str. Test 1, Tulcea',
      phones: ['0700 000 001'],
      email: 'depozit@example.com',
    })

    const message = sent[0]!
    expect(message.html).toContain('<s style="color:#6B645B">1.600,00 lei/m³</s>')
    expect(message.text).toContain('Economisești 90,00 lei.')
    expect(message.attachments).toHaveLength(1)
    const attachment = message.attachments![0]!
    expect(attachment).toMatchObject({ filename: `oferta-mateka-${ready.id}-1.pdf`, contentType: 'application/pdf' })
    expect(attachment.content.subarray(0, 5).toString('latin1')).toBe('%PDF-')

    // PDF-ul trimiterii, descărcat mai târziu (și după ce s-a schimbat numele pe cerere): exact atașamentul.
    await rename(ready.id, result.sent ? result.version : 0, 'Test local redenumit')
    const later = contextFor(db, vede, new Date(ready.now.getTime() + 40 * 24 * 60 * 60 * 1000))
    const pdf = okData(await sentOfferPdf(later, { requestId: ready.id, sendId: record!.id }))
    expect(pdf.fileName).toBe(`oferta-mateka-${ready.id}-1.pdf`)
    expect(pdf.bytes.equals(attachment.content)).toBe(true)
  })

  it('reîncercarea în aceeași zi, la altă oră: aceeași cheie, același HTML, text și PDF', async () => {
    const ready = await discountedRequest(new Date('2005-06-10T06:00:00Z'))
    const timedOut = failing(null, 'Resend a refuzat emailul: Unable to fetch data.')
    expect(
      await sendOfferEmail(contextFor(db, vanzari, new Date('2005-06-10T06:05:00Z')), { id: ready.id, version: ready.version }, { send: timedOut.send }),
    ).toMatchObject({ ok: false, error: { message: EMAIL_MAYBE_SENT } })
    const retry = sender()
    okData(await sendOfferEmail(contextFor(db, vanzari, new Date('2005-06-10T15:47:31Z')), { id: ready.id, version: ready.version }, { send: retry.send }))
    const [first, second] = [timedOut.sent[0]!, retry.sent[0]!]
    expect(second.idempotencyKey).toBe(first.idempotencyKey)
    expect(second.html).toBe(first.html)
    expect(second.text).toBe(first.text)
    expect(second.attachments![0]!.content.equals(first.attachments![0]!.content)).toBe(true)
  })

  it('cheia: alt preț standard = altă cheie; firma schimbată între încercări = aceeași cheie', async () => {
    const ready = await discountedRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const first = failing(500)
    await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: first.send })

    await setSiteSettings(db, { email: 'depozit@example.com', phones: [{ number: '0700 000 001' }], ...COMPANY, companyName: 'Alt nume de test SRL' })
    try {
      const second = failing(500)
      await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: second.send })
      expect(second.sent[0]!.idempotencyKey).toBe(first.sent[0]!.idempotencyKey)
      // PDF-ul are însă alt antet: Resend ar răspunde 409, adică „poate a plecat”.
      expect(second.sent[0]!.attachments![0]!.content.equals(first.sent[0]!.attachments![0]!.content)).toBe(false)
    } finally {
      await setSiteSettings(db, { email: 'depozit@example.com', phones: [{ number: '0700 000 001' }], ...COMPANY })
    }

    const { version } = okData(await updateRequestLine(ctx, { requestId: ready.id, version: ready.version, itemId: ready.lumberItemId, listUnitPrice: '1.650' }))
    const third = failing(500)
    await sendOfferEmail(ctx, { id: ready.id, version }, { send: third.send })
    expect(third.sent[0]!.idempotencyKey).not.toBe(first.sent[0]!.idempotencyKey)

    // Alt nume al clientului (același destinatar) = aceeași cheie.
    const renamed = await rename(ready.id, version, 'Test local cu alt nume')
    const fourth = failing(500)
    await sendOfferEmail(ctx, { id: ready.id, version: renamed.version }, { send: fourth.send })
    expect(fourth.sent[0]!.idempotencyKey).toBe(third.sent[0]!.idempotencyKey)
  })

  it('Resend răspunde 409: cheia folosită cu alt conținut = ce e de făcut; chiar acum = „poate a plecat”; nimic notat', async () => {
    const ready = await discountedRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const answers = { invalid_idempotent_request: EMAIL_SENT_EARLIER, concurrent_idempotent_requests: EMAIL_MAYBE_SENT }
    for (const [name, message] of Object.entries(answers)) {
      const conflictSender = sender(async () => {
        throw Object.assign(new Error(`Resend a refuzat emailul: ${name}`), { statusCode: 409, resendName: name })
      })
      expect(await sendOfferEmail(ctx, { id: ready.id, version: ready.version }, { send: conflictSender.send })).toEqual({
        ok: false,
        error: { code: 'invalid', message },
      })
    }
    expect(EMAIL_SENT_EARLIER).toContain('Întreabă clientul')
    expect(EMAIL_SENT_EARLIER).toContain('WhatsApp')
    expect(await sendsOf(ready.id)).toHaveLength(0)
  })
})

describe('PDF-ul ofertei', () => {
  it('previzualizarea: din ce e salvat, doar când oferta e gata, cu „Vede” la Cereri', async () => {
    const ready = await discountedRequest()
    const pdf = okData(await offerPdfPreview(contextFor(db, vede, ready.now), ready.id))
    expect(pdf.fileName).toBe(`oferta-mateka-${ready.id}.pdf`)
    expect(pdf.bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    expect(await offerPdfPreview(contextFor(db, fara), ready.id)).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect(await offerPdfPreview(contextFor(db, vede), 'nu-e-id')).toMatchObject({ ok: false, error: { code: 'not_found' } })

    const { id } = okData(
      await createPhoneRequest(contextFor(db, vanzari), { name: 'Test local', phone: newPhone().written, email: '', delivery: 'pickup', address: '', message: '', projectNote: '', needsHelp: false }),
    )
    expect(await offerPdfPreview(contextFor(db, vede), id)).toMatchObject({
      ok: false,
      error: { code: 'invalid', message: expect.stringContaining('niciun rând') },
    })
  })

  it('fiecare trimitere are PDF-ul ei, numerotat după ordinea trimiterilor; alta cerere = nu există', async () => {
    const ready = await discountedRequest()
    const ctx = contextFor(db, vanzari, ready.now)
    const whatsapp = okData(await recordWhatsappOffer(ctx, { id: ready.id, version: ready.version }))
    const { send } = sender()
    okData(await sendOfferEmail(contextFor(db, vanzari, new Date(ready.now.getTime() + 60 * 60 * 1000)), { id: ready.id, version: whatsapp.version }, { send }))
    const [one, two] = await sendsOf(ready.id)
    expect((one!.content as OfferSendContent).client).toMatchObject({ name: 'Test local', phone: one!.recipient })
    expect(okData(await sentOfferPdf(contextFor(db, vede), { requestId: ready.id, sendId: one!.id })).fileName).toBe(`oferta-mateka-${ready.id}-1.pdf`)
    expect(okData(await sentOfferPdf(contextFor(db, vede), { requestId: ready.id, sendId: two!.id })).fileName).toBe(`oferta-mateka-${ready.id}-2.pdf`)
    expect(okData(await getRequest(contextFor(db, vede), ready.id)).sends.map((item) => item.number)).toEqual([2, 1])

    const other = await discountedRequest()
    expect(await sentOfferPdf(contextFor(db, vede), { requestId: other.id, sendId: one!.id })).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await sentOfferPdf(contextFor(db, fara), { requestId: ready.id, sendId: one!.id })).toMatchObject({ ok: false, error: { code: 'forbidden' } })
  })

  it('o trimitere veche (fără firmă, fără reducere) se face din instantaneul ei, nu din datele de azi', async () => {
    const ready = await discountedRequest()
    const oldContent: OfferSendContent = {
      items: [
        { kind: 'lumber', label: 'Dulap 5 × 15 cm · 4 m', quantity: 20, unit: null, lengthM: 4, volumeM3: 0.6, priceBasis: 'm3', unitPriceBani: 145_000, lineTotalBani: 87_000 },
      ],
      delivery: 'pickup',
      address: null,
      deliveryCostBani: 0,
      note: null,
      validDays: 7,
    }
    const sentAt = new Date('2005-02-02T10:00:00Z')
    const [old] = await db
      .insert(quoteOfferSends)
      .values({ requestId: ready.id, sentAt, sentVia: 'whatsapp', recipient: '0700 000 000', totalBani: 87_000, validUntil: null, content: oldContent })
      .returning({ id: quoteOfferSends.id })
    const pdf = okData(await sentOfferPdf(contextFor(db, vede), { requestId: ready.id, sendId: old!.id }))
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, ready.id))
    const expected = await renderOfferPdf({
      requestId: ready.id,
      sendNumber: 1,
      content: oldContent,
      totalBani: 87_000,
      issuedAt: sentAt,
      validUntil: null,
      client: { name: request!.name, phone: request!.phone, email: request!.email },
    })
    expect(pdf.bytes.equals(expected)).toBe(true)
    const plain = (await renderOfferPdf({ requestId: ready.id, sendNumber: 1, content: oldContent, totalBani: 87_000, issuedAt: sentAt, validUntil: null, client: { name: 'Test local', phone: null, email: null } }, { compress: false })).toString('latin1')
    expect(plain).not.toContain('Firm')
  })
})

describe('lungimile scoase de la produs', () => {
  it('nu se mai pun pe un rând nou (din admin sau de pe site); o lungime scrisă de mână rămâne permisă', async () => {
    const lumber = await insertProduct(db, { kind: 'lumber', thicknessCm: 5, widthCm: 10, lengthsM: [3, 4] })
    await db
      .update(productLengths)
      .set({ archivedAt: new Date('2005-01-01T00:00:00Z') })
      .where(and(eq(productLengths.productId, lumber.id), eq(productLengths.lengthM, 3)))
    const ctx = contextFor(db, vanzari)
    const { id } = okData(
      await createPhoneRequest(ctx, { name: 'Test local', phone: newPhone().written, email: '', delivery: 'pickup', address: '', message: '', projectNote: '', needsHelp: false }),
    )
    expect(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'product', productId: lumber.id, lengthM: '3', quantity: 5 } })).toMatchObject({
      ok: false,
      error: { code: 'invalid', fields: { 'line.lengthM': 'Lungimea de 3 m nu se mai vinde la produsul ăsta. Alege altă lungime.' } },
    })
    const four = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'product', productId: lumber.id, lengthM: '4', quantity: 5 } }))
    const free = okData(await addRequestLine(ctx, { requestId: id, version: four.version, line: { source: 'product', productId: lumber.id, lengthM: '2,5', quantity: 5 } }))
    // Nici schimbată pe un rând din catalog.
    expect(await updateRequestLine(ctx, { requestId: id, version: free.version, itemId: four.itemId, lengthM: '3' })).toMatchObject({
      ok: false,
      error: { fields: { lengthM: expect.stringContaining('nu se mai vinde') } },
    })

    const storage = await tempStorage('mateka-discount-')
    try {
      const fromSite = await submitSiteQuote(db, siteInput({ lumber: [{ productId: lumber.id, lengthM: 3, quantity: 5 }] }), {
        now: privateNow(),
        siteUrl: 'https://exemplu.ro',
        adminUrl: null,
        storageRoot: storage.root,
      })
      expect(fromSite).toEqual({ ok: false, error: { code: 'conflict', message: LUMBER_GONE } })
      const fine = await submitSiteQuote(db, siteInput({ lumber: [{ productId: lumber.id, lengthM: 4, quantity: 5 }] }), {
        now: privateNow(),
        siteUrl: 'https://exemplu.ro',
        adminUrl: null,
        storageRoot: storage.root,
      })
      expect(fine.ok).toBe(true)
    } finally {
      await storage.remove()
    }
  })
})
