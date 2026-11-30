/**
 * Cererile în admin: drepturile pe fiecare acțiune, versiunile („altcineva a schimbat”), cererea primită la
 * telefon (cu legarea de client), contactul, rândurile și oferta în lucru (calculele), „Unde am rămas”,
 * clientul, notițele, fișierele, listele de lucru și ștergerea.
 */
import type { Db } from '@mateka/db'
import { auditLog, customers, quoteRequestItems, quoteRequestNotes, quoteRequests, siteSettings } from '@mateka/db/schema'
import { and, asc, desc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor, Result } from '../src/services/context'
import { createCustomer } from '../src/services/customers'
import { REVIEW_NO_CONTACT } from '../src/services/customers-link'
import { homeTodo, menuBadges } from '../src/services/home'
import {
  addRequestNote,
  changeRequestStage,
  confirmRequestCustomer,
  createPhoneRequest,
  deleteRequest,
  deleteRequestNote,
  getRequest,
  listRequests,
  NOTE_NOT_YOURS,
  setRequestCustomer,
  updateRequestContact,
} from '../src/services/requests'
import { addRequestFile, FILE_NOT_YOURS, removeRequestFile, REQUEST_FILES_LIMIT, TOO_MANY_FILES } from '../src/services/requests-files'
import { addRequestLine, PRODUCT_UNAVAILABLE, removeRequestLine, updateOffer, updateRequestLine } from '../src/services/requests-lines'
import { previewOffer, recordWhatsappOffer, sendOfferEmail } from '../src/services/requests-offer'
import { REQUEST_CONFLICT } from '../src/services/requests-shared'
import { submitSiteQuote } from '../src/services/requests-site'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import {
  DOC,
  insertProduct,
  newEmail,
  newPhone,
  PNG,
  privateNow,
  setSiteSettings,
  siteInput,
  tempStorage,
  usePhonePrefix,
  type TestProduct,
} from './requests-fixtures'

usePhonePrefix('103')

let db: Db
let storage: Awaited<ReturnType<typeof tempStorage>>
let admin: Actor
let vanzari: Actor
let vede: Actor
let depozit: Actor
let nobody: Actor
/** Vânzări, plus „Șterge” la Cereri. */
let deleter: Actor
let dulap: TestProduct
let cuie: TestProduct
let archived: TestProduct

const okData = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

const contact = (overrides: Record<string, unknown> = {}) => ({
  name: 'Test local',
  phone: newPhone().written,
  email: '',
  delivery: 'pickup',
  address: '',
  message: '',
  projectNote: '',
  needsHelp: false,
  ...overrides,
})

const phoneRequest = async (actor: Actor = vanzari, overrides: Record<string, unknown> = {}, now?: Date) =>
  okData(await createPhoneRequest(contextFor(db, actor, now), contact(overrides)))

const requestRow = async (id: number) => (await db.select().from(quoteRequests).where(eq(quoteRequests.id, id)))[0]!
const itemsOf = (id: number) =>
  db.select().from(quoteRequestItems).where(eq(quoteRequestItems.requestId, id)).orderBy(asc(quoteRequestItems.position))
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
  storage = await tempStorage('mateka-cereri-admin-')
  process.env.STORAGE_DIR = storage.root
  await setSiteSettings(db)
  admin = await createTestUser(db, { role: 'admin' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  vede = await createTestUser(db, { role: 'vede' })
  depozit = await createTestUser(db, { role: 'depozit' })
  nobody = await createTestUser(db)
  deleter = await createTestUser(db, { permissions: { cereri: { read: true, create: true, update: true, delete: true } } })
  dulap = await insertProduct(db, { kind: 'lumber', lumberType: 'dulap', thicknessCm: 5, widthCm: 15, lengthsM: [3, 4], priceBani: 145_000, priceUnit: 'm3' })
  cuie = await insertProduct(db, { title: 'Cuie test', priceBani: 1200, priceUnit: 'kg', published: false })
  archived = await insertProduct(db, { archived: true, published: false })
})

afterAll(async () => {
  await db.delete(siteSettings)
  await db.$client.end()
  await storage.remove()
})

describe('drepturile', () => {
  it('fără „Vede” la Cereri (sau fără cont): nimic; „Doar se uită” și Depozit doar văd', async () => {
    const ctxVanzari = contextFor(db, vanzari)
    const { id } = await phoneRequest()
    const { itemId } = okData(await addRequestLine(ctxVanzari, { requestId: id, version: 1, line: { source: 'product', productId: cuie.id, quantity: 1 } }))
    const note = okData(await addRequestNote(ctxVanzari, { requestId: id, text: 'Notiță' }))
    const file = okData(await addRequestFile(ctxVanzari, { requestId: id, file: { bytes: PNG, mimeType: 'image/png', originalName: 'a.png' } }))
    const customerId = okData(
      await createCustomer(contextFor(db, admin), { name: 'Test local drepturi', kind: 'person', company: '', cui: '', address: '', phones: [], emails: [], tags: '' }),
    ).id
    const { version } = await requestRow(id)

    for (const actor of [null, nobody]) {
      const ctx = contextFor(db, actor)
      for (const result of [await listRequests(ctx), await getRequest(ctx, id), await previewOffer(ctx, id)]) {
        expect(result).toMatchObject({ ok: false, error: { code: 'forbidden' } })
      }
    }
    for (const actor of [null, nobody, vede, depozit]) {
      const ctx = contextFor(db, actor)
      if (actor === vede || actor === depozit) {
        expect((await listRequests(ctx)).ok).toBe(true)
        expect((await getRequest(ctx, id)).ok).toBe(true)
        expect((await previewOffer(ctx, id)).ok).toBe(true)
      }
      const attempts = [
        await createPhoneRequest(ctx, contact()),
        await updateRequestContact(ctx, { ...contact(), id, version }),
        await addRequestLine(ctx, { requestId: id, version, line: { source: 'product', productId: cuie.id, quantity: 1 } }),
        await updateRequestLine(ctx, { requestId: id, version, itemId, quantity: 3 }),
        await removeRequestLine(ctx, { requestId: id, version, itemId }),
        await updateOffer(ctx, { requestId: id, version, validDays: 3 }),
        await changeRequestStage(ctx, { id, version, stage: 'asteapta' }),
        await setRequestCustomer(ctx, { id, version, customerId }),
        await confirmRequestCustomer(ctx, { id, version }),
        await addRequestNote(ctx, { requestId: id, text: 'Nu' }),
        await deleteRequestNote(ctx, { requestId: id, noteId: note.id }),
        await addRequestFile(ctx, { requestId: id, file: { bytes: PNG, mimeType: 'image/png', originalName: 'b.png' } }),
        await removeRequestFile(ctx, { requestId: id, fileId: file.fileId }),
        await sendOfferEmail(ctx, { id, version }, { send: async () => ({ sent: true, id: 'nu' }) }),
        await recordWhatsappOffer(ctx, { id, version }),
        await deleteRequest(ctx, { id, version }),
      ]
      for (const result of attempts) expect(result).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    }
    expect((await requestRow(id)).version).toBe(version)
  })

  it('Vânzări: scrie și schimbă, dar nu șterge cereri', async () => {
    const { id, version } = await phoneRequest(vanzari)
    expect(await deleteRequest(contextFor(db, vanzari), { id, version })).toEqual({
      ok: false,
      error: { code: 'forbidden', message: 'Îți lipsește dreptul „Șterge” la Cereri. Cere-i unui administrator să ți-l dea.' },
    })
  })
})

describe('cererea primită la telefon', () => {
  it('cu telefon nou: client nou (de la telefon), pornește de la „Am vorbit”, rândurile cu „adăugat de”', async () => {
    const phone = newPhone()
    const now = privateNow()
    const created = okData(
      await createPhoneRequest(contextFor(db, vanzari, now), {
        ...contact({ name: 'Test local telefon', phone: phone.written }),
        lines: [
          { source: 'product', productId: dulap.id, lengthM: '4', quantity: '20' },
          { source: 'manual', kind: 'product', label: 'Cuie 100 mm', quantity: '2', unit: 'kg', unitPrice: '12' },
        ],
        note: 'Vine joi cu remorca.',
      }),
    )
    expect(created.version).toBe(1)
    const row = await requestRow(created.id)
    expect(row).toMatchObject({
      origin: 'telefon',
      stage: 'oferta',
      createdById: vanzari.id,
      consentAt: null,
      customerReview: null,
      totalPieces: 20,
      totalVolumeM3: 0.6,
      // Rândul din catalog pornește fără preț (îl pune un coleg), deci oferta n-are încă total.
      offerTotalBani: null,
      phoneNormalized: phone.normalized,
      createdAt: now,
    })
    const [customer] = await db.select().from(customers).where(eq(customers.id, row.customerId!))
    expect(customer).toMatchObject({ name: 'Test local telefon', source: 'telefon' })
    const items = await itemsOf(created.id)
    expect(items.map((item) => [item.label, item.addedById, item.unitPriceBani, item.lineTotalBani])).toEqual([
      ['Dulap 5 × 15 cm · 4 m', vanzari.id, null, null],
      ['Cuie 100 mm', vanzari.id, 1200, 2400],
    ])
    const notes = await db.select().from(quoteRequestNotes).where(eq(quoteRequestNotes.requestId, created.id))
    expect(notes).toMatchObject([{ text: 'Vine joi cu remorca.', authorId: vanzari.id }])
    expect(await lastAudit(created.id)).toMatchObject({
      actorId: vanzari.id,
      action: 'create',
      summary: 'A scris cererea primită la telefon de la „Test local telefon”, cu 2 rânduri.',
    })
  })

  it('fără telefon și fără email: fără client, la „De verificat”', async () => {
    const token = unique('Fara contact').split(' ')[2]!
    const { id } = await phoneRequest(vanzari, { name: `Test local ${token}`, phone: '' })
    expect(await requestRow(id)).toMatchObject({ customerId: null, customerReview: REVIEW_NO_CONTACT, phoneNormalized: null })
    const list = okData(await listRequests(contextFor(db, vede), { list: 'verificat', search: token }))
    expect(list.items.map((item) => item.id)).toEqual([id])
    expect(list.counts).toMatchObject({ verificat: 1, oferta: 1, toate: 1 })
  })

  it('un client care există deja (după telefon) primește cererea', async () => {
    const phone = newPhone()
    const customerId = okData(
      await createCustomer(contextFor(db, admin), {
        name: 'Test local client',
        kind: 'company',
        company: '',
        cui: '',
        address: '',
        phones: [{ number: phone.written }],
        emails: [],
        tags: '',
      }),
    ).id
    const { id } = await phoneRequest(vanzari, { phone: phone.normalized })
    expect(await requestRow(id)).toMatchObject({ customerId, customerReview: null })
  })

  it('un produs scos din vânzare, bucăți cu zecimale: refuzat, fără nimic scris', async () => {
    const name = unique('Test local refuz')
    const archivedLine = await createPhoneRequest(contextFor(db, vanzari), {
      ...contact({ name }),
      lines: [{ source: 'product', productId: archived.id, quantity: 1 }],
    })
    expect(archivedLine).toEqual({ ok: false, error: { code: 'conflict', message: PRODUCT_UNAVAILABLE } })
    const fractional = await createPhoneRequest(contextFor(db, vanzari), {
      ...contact({ name }),
      lines: [{ source: 'product', productId: dulap.id, lengthM: 4, quantity: '2,5' }],
    })
    expect(fractional).toMatchObject({ ok: false, error: { code: 'invalid', fields: { 'lines.0.quantity': expect.stringContaining('întreg') } } })
    expect(await db.select().from(quoteRequests).where(eq(quoteRequests.name, name))).toHaveLength(0)
  })
})

describe('versiunile', () => {
  it('fără versiune: invalid; versiune veche: conflict; cerere care nu există: not_found', async () => {
    const { id } = await phoneRequest()
    const ctx = contextFor(db, vanzari)
    expect(await updateRequestContact(ctx, { ...contact(), id })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(await updateRequestContact(ctx, { ...contact(), id, version: 7 })).toEqual({ ok: false, error: { code: 'conflict', message: REQUEST_CONFLICT } })
    expect(await changeRequestStage(ctx, { id: 2_000_000_000, version: 1, stage: 'asteapta' })).toMatchObject({ ok: false, error: { code: 'not_found' } })
    expect(await getRequest(ctx, 'abc')).toMatchObject({ ok: false, error: { code: 'not_found' } })
    // Fiecare schimbare dă versiunea nouă; cea veche nu mai merge.
    const first = okData(await changeRequestStage(ctx, { id, version: 1, stage: 'asteapta' }))
    expect(first.version).toBe(2)
    expect(await changeRequestStage(ctx, { id, version: 1, stage: 'castigata' })).toMatchObject({ ok: false, error: { code: 'conflict' } })
  })
})

describe('contactul și livrarea', () => {
  it('schimbă câmpurile, cu istoric; livrarea pune transportul în total', async () => {
    const { id } = await phoneRequest(vanzari, {}, privateNow())
    const ctx = contextFor(db, vanzari)
    const added = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'product', productId: dulap.id, lengthM: 4, quantity: 20 } }))
    let version = okData(await updateOffer(ctx, { requestId: id, version: added.version, deliveryCost: '150', prices: [{ itemId: added.itemId, unitPrice: '1.450' }] })).version
    // La ridicare din depozit transportul nu intră.
    expect((await requestRow(id)).offerTotalBani).toBe(87_000)

    const changed = okData(
      await updateRequestContact(ctx, { ...contact({ name: 'Test local mutat', delivery: 'city', address: 'Str. Test 3', email: 'TEST@Example.com' }), id, version }),
    )
    const row = await requestRow(id)
    expect(row).toMatchObject({ name: 'Test local mutat', delivery: 'city', address: 'Str. Test 3', email: 'test@example.com', offerTotalBani: 102_000 })
    expect(row.searchText).toContain('test local mutat')
    expect(changed.version).toBe(version + 1)
    expect((await lastAudit(id)).summary).toBe('A schimbat cererea lui „Test local mutat”: numele, telefonul, emailul, livrarea și adresa.')

    // Nimic schimbat: aceeași versiune, fără istoric nou.
    const same = okData(await updateRequestContact(ctx, { ...contact({ name: 'Test local mutat', phone: row.phone, delivery: 'city', address: 'Str. Test 3', email: 'test@example.com' }), id, version: changed.version }))
    expect(same.version).toBe(changed.version)
  })

  it('o cerere fără client se leagă singură când primește telefon', async () => {
    const { id, version } = await phoneRequest(vanzari, { phone: '' })
    const phone = newPhone()
    const result = okData(await updateRequestContact(contextFor(db, vanzari), { ...contact({ phone: phone.written }), id, version }))
    expect(result.customerId).not.toBeNull()
    expect(await requestRow(id)).toMatchObject({ customerId: result.customerId, customerReview: null, phoneNormalized: phone.normalized })
  })
})

describe('rândurile și oferta', () => {
  it('adaugă, schimbă și scoate rânduri; totalurile se refac și versiunea crește la fiecare pas', async () => {
    const ctx = contextFor(db, vanzari)
    const { id } = await phoneRequest()
    const lumber = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'product', productId: dulap.id, lengthM: '4', quantity: 20 } }))
    expect(lumber.version).toBe(2)
    // Produs ascuns de pe site: se poate pune în cerere; pornește fără preț (prețul din catalog e doar sugestie).
    const product = okData(await addRequestLine(ctx, { requestId: id, version: 2, line: { source: 'product', productId: cuie.id, quantity: '2,5' } }))
    expect(await requestRow(id)).toMatchObject({ offerTotalBani: null, totalPieces: 20, totalVolumeM3: 0.6, version: 3 })
    const suggested = okData(await getRequest(contextFor(db, vede), id)).items
    expect(suggested.map((item) => [item.unitPriceBani, item.suggestedPriceBani, item.suggestedBasis])).toEqual([
      [null, 145_000, 'm3'],
      [null, 1200, 'm3'],
    ])
    // „Folosește prețul din catalog”: prețul pus de om, cu prețul din catalog.
    const priced = okData(await updateRequestLine(ctx, { requestId: id, version: product.version, itemId: product.itemId, unitPrice: 12 }))
    expect(await requestRow(id)).toMatchObject({ offerTotalBani: null, version: priced.version })

    // Prețul pe bucată la cherestea; lungimea schimbă și eticheta.
    let version = okData(await updateRequestLine(ctx, { requestId: id, version: priced.version, itemId: lumber.itemId, priceBasis: 'piece', unitPrice: '45', lengthM: 3 })).version
    let [lumberRow] = await itemsOf(id)
    expect(lumberRow).toMatchObject({ label: 'Dulap 5 × 15 cm · 3 m', lengthM: 3, volumeM3: 0.45, priceBasis: 'piece', unitPriceBani: 4500, lineTotalBani: 90_000 })
    expect((await requestRow(id)).offerTotalBani).toBe(90_000 + 3000)
    expect((await lastAudit(id)).summary).toBe('A schimbat rândul „Dulap 5 × 15 cm · 3 m”: prețul, felul prețului, lungimea și descrierea.')

    // Fără preț pe un rând: oferta n-are total.
    version = okData(await updateRequestLine(ctx, { requestId: id, version, itemId: product.itemId, unitPrice: '' })).version
    expect((await requestRow(id)).offerTotalBani).toBeNull()

    // Bucăți cu zecimale la cherestea: refuzat, pe câmp.
    expect(await updateRequestLine(ctx, { requestId: id, version, itemId: lumber.itemId, quantity: '2,5' })).toMatchObject({
      ok: false,
      error: { code: 'invalid', fields: { quantity: expect.stringContaining('întreg') } },
    })

    version = okData(await removeRequestLine(ctx, { requestId: id, version, itemId: product.itemId })).version
    expect(await itemsOf(id)).toHaveLength(1)
    expect(await requestRow(id)).toMatchObject({ offerTotalBani: 90_000, version })
    expect(await removeRequestLine(ctx, { requestId: id, version, itemId: product.itemId })).toMatchObject({ ok: false, error: { code: 'not_found' } })
    ;[lumberRow] = await itemsOf(id)
    expect(lumberRow!.addedById).toBe(vanzari.id)
  })

  it('oferta în lucru: prețurile pe rânduri odată, transportul, zilele, mesajul', async () => {
    const ctx = contextFor(db, vanzari)
    const { id } = await phoneRequest(vanzari, { delivery: 'county', address: 'Sat Test' })
    const a = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'manual', kind: 'lumber', thicknessCm: '2,5', widthCm: 15, lengthM: 3, quantity: 40 } }))
    const b = okData(await addRequestLine(ctx, { requestId: id, version: a.version, line: { source: 'manual', kind: 'product', label: 'Cuie', quantity: 2, unit: 'kg' } }))
    const items = await itemsOf(id)
    expect(items[0]).toMatchObject({ label: 'Cherestea 2,5 × 15 cm · 3 m', unitPriceBani: null })
    const saved = okData(
      await updateOffer(ctx, {
        requestId: id,
        version: b.version,
        deliveryCost: '150',
        validDays: '10',
        note: 'Livrăm joi.',
        prices: [
          { itemId: a.itemId, unitPrice: '1.400' },
          { itemId: b.itemId, unitPrice: 12 },
        ],
      }),
    )
    expect(saved.offerTotalBani).toBe(63_000 + 2400 + 15_000)
    expect(await requestRow(id)).toMatchObject({ offerDeliveryCostBani: 15_000, offerValidDays: 10, offerNote: 'Livrăm joi.', version: saved.version })
    expect(await updateOffer(ctx, { requestId: id, version: saved.version, validDays: 0 })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(await updateOffer(ctx, { requestId: id, version: saved.version, prices: [{ itemId: 2_000_000_000, unitPrice: 1 }] })).toMatchObject({
      ok: false,
      error: { code: 'not_found' },
    })
  })
})

describe('Unde am rămas', () => {
  it('„N-a mai vrut” ține motivul și nota; la alt pas se golesc; `stageChangedAt` doar când se schimbă pasul', async () => {
    const created = privateNow()
    const { id } = await phoneRequest(vanzari, {}, created)
    const later = new Date(created.getTime() + 60_000)
    const ctx = contextFor(db, vanzari, later)
    let version = okData(await changeRequestStage(ctx, { id, version: 1, stage: 'pierduta', lostReason: 'pret', lostNote: 'Prea scump' })).version
    expect(await requestRow(id)).toMatchObject({ stage: 'pierduta', lostReason: 'pret', lostNote: 'Prea scump', stageChangedAt: later })
    expect((await lastAudit(id)).summary).toBe('A mutat cererea lui „Test local” la „N-a mai vrut”.')

    const evenLater = contextFor(db, vanzari, new Date(later.getTime() + 60_000))
    version = okData(await changeRequestStage(evenLater, { id, version, stage: 'pierduta', lostReason: 'termen' })).version
    expect(await requestRow(id)).toMatchObject({ lostReason: 'termen', lostNote: null, stageChangedAt: later })

    version = okData(await changeRequestStage(evenLater, { id, version, stage: 'oferta', lostReason: 'pret', lostNote: 'Se ignoră', note: 'Și-a schimbat părerea.' })).version
    const row = await requestRow(id)
    expect(row).toMatchObject({ stage: 'oferta', lostReason: null, lostNote: null })
    expect(row.stageChangedAt.getTime()).toBe(later.getTime() + 60_000)
    const notes = await db.select().from(quoteRequestNotes).where(eq(quoteRequestNotes.requestId, id))
    expect(notes.map((note) => note.text)).toEqual(['Și-a schimbat părerea.'])

    // Același pas, fără notiță: nimic de scris.
    expect(okData(await changeRequestStage(evenLater, { id, version, stage: 'oferta' })).version).toBe(version)
    expect(await changeRequestStage(evenLater, { id, version, stage: 'altceva' })).toMatchObject({ ok: false, error: { code: 'invalid' } })
  })
})

describe('clientul cererii', () => {
  it('alege alt client (semnul „de verificat” dispare) sau confirmă-l pe cel găsit', async () => {
    const ctx = contextFor(db, vanzari)
    const { id } = await phoneRequest(vanzari, { phone: '' })
    expect(await confirmRequestCustomer(ctx, { id, version: 1 })).toMatchObject({ ok: false, error: { code: 'invalid' } })
    expect(await setRequestCustomer(ctx, { id, version: 1, customerId: 2_000_000_000 })).toMatchObject({ ok: false, error: { code: 'not_found' } })

    const customerId = okData(
      await createCustomer(contextFor(db, admin), { name: 'Test local ales', kind: 'person', company: '', cui: '', address: '', phones: [], emails: [], tags: '' }),
    ).id
    const linked = okData(await setRequestCustomer(ctx, { id, version: 1, customerId }))
    expect(await requestRow(id)).toMatchObject({ customerId, customerReview: null, version: linked.version })
    expect((await lastAudit(id)).summary).toBe('A legat cererea lui „Test local” de clientul „Test local ales”.')

    // Un client găsit nesigur (după email): confirmarea șterge semnul.
    const email = newEmail()
    okData(await createCustomer(contextFor(db, admin), { name: 'Test local email', kind: 'person', company: '', cui: '', address: '', phones: [], emails: [{ email }], tags: '' }))
    const unsure = await phoneRequest(vanzari, { email })
    expect((await requestRow(unsure.id)).customerReview).not.toBeNull()
    const confirmed = okData(await confirmRequestCustomer(ctx, { id: unsure.id, version: unsure.version }))
    expect(await requestRow(unsure.id)).toMatchObject({ customerReview: null, version: confirmed.version })
  })
})

describe('notițele', () => {
  it('fără versiune, dar o cresc; ștergi doar ale tale (ale altora cu „Șterge”)', async () => {
    const { id } = await phoneRequest()
    const mine = okData(await addRequestNote(contextFor(db, vanzari), { requestId: id, text: '  L-am sunat.  ' }))
    expect(mine.version).toBe(2)
    const theirs = okData(await addRequestNote(contextFor(db, deleter), { requestId: id, text: 'Revine mâine.' }))
    expect(theirs.version).toBe(3)
    expect(await addRequestNote(contextFor(db, vanzari), { requestId: id, text: '   ' })).toMatchObject({ ok: false, error: { code: 'invalid' } })

    expect(await deleteRequestNote(contextFor(db, vanzari), { requestId: id, noteId: theirs.id })).toEqual({
      ok: false,
      error: { code: 'forbidden', message: NOTE_NOT_YOURS },
    })
    expect(okData(await deleteRequestNote(contextFor(db, vanzari), { requestId: id, noteId: mine.id })).version).toBe(4)
    expect(okData(await deleteRequestNote(contextFor(db, deleter), { requestId: id, noteId: theirs.id })).version).toBe(5)
    expect(await deleteRequestNote(contextFor(db, deleter), { requestId: id, noteId: theirs.id })).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})

describe('fișierele', () => {
  it('poză sau PDF, cu versiune nouă; Word nu; scoți ce ai pus tu, poza clientului doar cu „Șterge”', async () => {
    const product = await insertProduct(db)
    const site = await submitSiteQuote(
      db,
      siteInput({ products: [{ productId: product.id, quantity: 1 }], attachment: { name: 'lista.png', type: 'image/png', bytes: PNG } }),
      { now: privateNow(), storageRoot: storage.root, adminUrl: null },
    )
    const requestId = okData(site).requestId
    const detail = okData(await getRequest(contextFor(db, vede), requestId))
    const clientFile = detail.files[0]!
    expect(clientFile).toMatchObject({ originalName: 'lista.png', uploadedById: null })

    const ctx = contextFor(db, vanzari)
    expect(await addRequestFile(ctx, { requestId, file: { bytes: DOC, mimeType: 'application/msword', originalName: 'a.doc' } })).toMatchObject({
      ok: false,
      error: { code: 'invalid', fields: { file: expect.stringContaining('PDF') } },
    })
    const added = okData(await addRequestFile(ctx, { requestId, file: { bytes: PNG, mimeType: 'image/png', originalName: 'poza de pe whatsapp.png' } }))
    expect(added.version).toBe(2)
    const before = (await storage.files()).length

    expect(await removeRequestFile(ctx, { requestId, fileId: clientFile.fileId })).toEqual({ ok: false, error: { code: 'forbidden', message: FILE_NOT_YOURS } })
    expect(okData(await removeRequestFile(ctx, { requestId, fileId: added.fileId })).version).toBe(3)
    expect(okData(await removeRequestFile(contextFor(db, deleter), { requestId, fileId: clientFile.fileId })).version).toBe(4)
    expect((await storage.files()).length).toBe(before - 2)
    expect(okData(await getRequest(contextFor(db, vede), requestId)).files).toEqual([])
  })
})

describe('listele de lucru', () => {
  it('„De sunat”: cele mai vechi primele; căutare după nume, telefon (și cifre) și număr; numărătorile', async () => {
    const token = unique('Lista').split(' ')[1]!
    const base = privateNow()
    const phone = newPhone()
    const older = await phoneRequest(vanzari, { name: `Test local ${token} vechi`, stage: 'sunat', phone: phone.written }, base)
    const newer = await phoneRequest(vanzari, { name: `Test local ${token} nou`, stage: 'sunat' }, new Date(base.getTime() + 60_000))
    const offer = await phoneRequest(vanzari, { name: `Test local ${token} oferta` }, new Date(base.getTime() + 120_000))
    okData(await addRequestLine(contextFor(db, vanzari), { requestId: newer.id, version: 1, line: { source: 'product', productId: dulap.id, lengthM: 3, quantity: 10 } }))
    okData(await addRequestNote(contextFor(db, vanzari), { requestId: offer.id, text: 'Am vorbit, vrea livrare joi.' }))

    const ctx = contextFor(db, vede)
    const toCall = okData(await listRequests(ctx, { list: 'sunat', search: token }))
    expect(toCall.items.map((item) => item.id)).toEqual([older.id, newer.id])
    expect(toCall.counts).toEqual({ sunat: 2, oferta: 1, asteapta: 0, incheiate: 0, verificat: 0, toate: 3 })
    expect(toCall.items[1]).toMatchObject({ itemCount: 1, lines: [{ label: 'Dulap 5 × 15 cm · 3 m', quantity: 10 }], customerRequestNumber: 1 })
    const offerList = okData(await listRequests(ctx, { list: 'oferta', search: token }))
    expect(offerList.items[0]!.lastNote).toMatchObject({ text: 'Am vorbit, vrea livrare joi.', authorName: 'Test local' })
    const all = okData(await listRequests(ctx, { list: 'toate', search: token }))
    expect(all.items.map((item) => item.id)).toEqual([offer.id, newer.id, older.id])

    // Telefonul, oricum e scris; numărul cererii.
    expect(okData(await listRequests(ctx, { list: 'toate', search: phone.normalized.slice(2) })).items.map((item) => item.id)).toEqual([older.id])
    expect(okData(await listRequests(ctx, { list: 'toate', search: `#${older.id}` })).items.map((item) => item.id)).toContain(older.id)
  })

  it('„Acasă”: numerele pe liste doar pentru cine vede cererile; meniul rămâne cum era', async () => {
    expect(await homeTodo(contextFor(db, nobody))).toEqual({ ok: true, data: { requests: null, unsentEmails: null, stock: null, fleet: null } })
    // Emailurile care n-au plecat: doar administratorul le vede.
    expect(okData(await homeTodo(contextFor(db, vede))).unsentEmails).toBeNull()
    expect(okData(await homeTodo(contextFor(db, admin))).unsentEmails).toMatchObject({ count: expect.any(Number), missingKey: expect.any(Boolean) })
    const todo = okData(await homeTodo(contextFor(db, vede)))
    expect(todo.requests).toMatchObject({ waitingTooLongDays: 3 })
    expect(todo.requests!.toCall).toBeGreaterThan(0)
    const badges = okData(await menuBadges(contextFor(db, vede)))
    expect(badges.cereri).toBe(todo.requests!.toCall)
    expect(await menuBadges(contextFor(db, nobody))).toEqual({ ok: true, data: {} })
  })
})

describe('pagina cererii', () => {
  it('rândurile cu „adăugat de”, notițele cu autorul, clientul cu celelalte cereri ale lui', async () => {
    const phone = newPhone()
    const first = await phoneRequest(vanzari, { phone: phone.written }, privateNow())
    okData(await addRequestLine(contextFor(db, vanzari), { requestId: first.id, version: 1, line: { source: 'product', productId: dulap.id, lengthM: 4, quantity: 1 } }))
    const second = await phoneRequest(vanzari, { phone: phone.written }, privateNow())
    okData(await addRequestNote(contextFor(db, vanzari), { requestId: second.id, text: 'Client vechi.' }))
    okData(await addRequestLine(contextFor(db, vanzari), { requestId: second.id, version: 2, line: { source: 'manual', kind: 'product', label: 'Cuie', quantity: 1 } }))

    const detail = okData(await getRequest(contextFor(db, vede), second.id))
    expect(detail).toMatchObject({ version: 3, origin: 'telefon', createdByName: 'Test local', customerRequestNumber: 2 })
    expect(detail.items).toMatchObject([{ label: 'Cuie', addedByName: 'Test local', productSlug: null }])
    expect(detail.notes).toMatchObject([{ text: 'Client vechi.', authorId: vanzari.id, authorName: 'Test local' }])
    expect(detail.customer).toMatchObject({ requestCount: 2, wonCount: 0, previousRequest: { id: first.id, firstItem: 'Dulap 5 × 15 cm · 4 m' } })
    expect(detail.offer.problems).toEqual(['Rândul 1 (Cuie) nu are preț.'])
  })
})

describe('ștergerea', () => {
  it('cere versiunea; șterge rândurile, notițele și fișierul rămas fără legătură; istoricul păstrează ce avea', async () => {
    const product = await insertProduct(db)
    const requestId = okData(
      await submitSiteQuote(
        db,
        siteInput({ name: 'Test local de șters', products: [{ productId: product.id, quantity: 3 }], attachment: { name: 'lista.png', type: 'image/png', bytes: PNG } }),
        { now: privateNow(), storageRoot: storage.root, adminUrl: null },
      ),
    ).requestId
    const before = (await storage.files()).length
    const ctx = contextFor(db, deleter)
    expect(await deleteRequest(ctx, { id: requestId, version: 9 })).toMatchObject({ ok: false, error: { code: 'conflict' } })
    expect(okData(await deleteRequest(ctx, { id: requestId, version: 1 }))).toEqual({ id: requestId, name: 'Test local de șters', deletedFiles: 1 })
    expect(await db.select().from(quoteRequests).where(eq(quoteRequests.id, requestId))).toHaveLength(0)
    expect(await itemsOf(requestId)).toHaveLength(0)
    expect((await storage.files()).length).toBe(before - 1)
    const audit = await lastAudit(requestId)
    expect(audit).toMatchObject({ action: 'delete', actorId: deleter.id, summary: 'A șters cererea lui „Test local de șters”. Un fișier s-a șters odată cu ea.' })
    expect(audit.changes).toMatchObject({ name: { from: 'Test local de șters', to: null }, items: { from: [{ quantity: 3 }], to: [] } })
    expect(await getRequest(ctx, requestId)).toMatchObject({ ok: false, error: { code: 'not_found' } })
  })
})

describe('prețurile pornesc goale (le pune un om)', () => {
  it('o cerere de pe site cu „Cere ofertă” nu poate pleca până nu pune cineva prețurile', async () => {
    const secret = await insertProduct(db, { title: unique('Pavele test'), saleMode: 'quote', priceBani: 98_765, priceUnit: 'm2' })
    const requestId = okData(
      await submitSiteQuote(db, siteInput({ email: newEmail(), products: [{ productId: secret.id, quantity: 40 }] }), {
        now: privateNow(),
        storageRoot: storage.root,
        adminUrl: null,
      }),
    ).requestId
    const ctx = contextFor(db, vanzari)
    const preview = okData(await previewOffer(ctx, requestId))
    expect(preview.offer).toBeNull()
    expect(preview.problems).toEqual([expect.stringContaining('nu are preț')])
    expect(await sendOfferEmail(ctx, { id: requestId, version: 1 }, { send: async () => ({ sent: true, id: 'nu' }) })).toMatchObject({
      ok: false,
      error: { code: 'invalid', message: expect.stringContaining('nu are preț') },
    })

    // Prețul din catalog (cel intern) apare doar ca sugestie; „Folosește prețul din catalog” îl pune.
    const [item] = okData(await getRequest(ctx, requestId)).items
    expect(item).toMatchObject({ unitPriceBani: null, suggestedPriceBani: 98_765 })
    const priced = okData(await updateOffer(ctx, { requestId, version: 1, prices: [{ itemId: item!.id, unitPrice: item!.suggestedPriceBani! / 100 }] }))
    expect(priced.offerTotalBani).toBe(98_765 * 40)
    expect(okData(await previewOffer(ctx, requestId)).problems).toEqual([])
  })
})

describe('rândurile copiate din Payload și cantitățile', () => {
  it('eticheta veche „· 4.5 m” își schimbă și ea lungimea; o cantitate 0 e refuzată pe câmp', async () => {
    const [request] = await db.insert(quoteRequests).values({ name: 'Test local', phone: '0700 000 098', origin: 'telefon' }).returning()
    const [item] = await db
      .insert(quoteRequestItems)
      .values({ requestId: request!.id, kind: 'lumber', label: 'Dulap 5 × 15 cm · 4.5 m', thicknessCm: 5, widthCm: 15, lengthM: 4.5, quantity: 2 })
      .returning()
    const ctx = contextFor(db, vanzari)
    const saved = okData(await updateRequestLine(ctx, { requestId: request!.id, version: 1, itemId: item!.id, lengthM: 3 }))
    expect((await itemsOf(request!.id))[0]!.label).toBe('Dulap 5 × 15 cm · 3 m')
    for (const quantity of ['0', 0.0004, '-2']) {
      expect(await updateRequestLine(ctx, { requestId: request!.id, version: saved.version, itemId: item!.id, quantity })).toMatchObject({
        ok: false,
        error: { code: 'invalid' },
      })
    }
  })
})

describe('ștergerea unei cereri cu oferte trimise', () => {
  it('istoricul păstrează trimiterile întregi: cui, cât, ce a primit, când, pe ce', async () => {
    const ctx = contextFor(db, deleter)
    const { id } = await phoneRequest(deleter)
    const added = okData(await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'manual', kind: 'product', label: 'Cuie', quantity: 2, unit: 'kg', unitPrice: '12' } }))
    const sent = okData(await recordWhatsappOffer(ctx, { id, version: added.version }))
    okData(await deleteRequest(ctx, { id, version: sent.version }))
    const audit = await lastAudit(id)
    const offerSends = (audit.changes as Record<string, { from: unknown }>).offerSends!.from as Record<string, unknown>[]
    expect(offerSends).toHaveLength(1)
    expect(offerSends[0]).toMatchObject({
      id: sent.sendId,
      sentVia: 'whatsapp',
      totalBani: 2400,
      sentById: deleter.id,
      content: { items: [{ label: 'Cuie', lineTotalBani: 2400 }] },
    })
    expect(offerSends[0]!.recipient).toMatch(/^0700/)
    expect(offerSends[0]!.sentAt).toBeTruthy()
  })
})

describe('clientul legat, după drepturi', () => {
  it('fără „Vede” la Clienți se vede doar că e legat, nu cine e', async () => {
    const { id } = await phoneRequest(vanzari, { phone: newPhone().written })
    const withRight = okData(await getRequest(contextFor(db, vede), id))
    expect(withRight).toMatchObject({ customerLinked: true, customer: { name: 'Test local' } })
    const withoutRight = okData(await getRequest(contextFor(db, depozit), id))
    expect(withoutRight).toMatchObject({ customerLinked: true, customer: null })
  })
})

describe('fișierele: tipul și câte', () => {
  // Începutul unui HEIC (ftyp heic): telefoanele îl trimit uneori fără tip declarat.
  const HEIC = Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31])

  it('un HEIC fără tip declarat se recunoaște după octeți', async () => {
    const { id } = await phoneRequest()
    const added = okData(await addRequestFile(contextFor(db, vanzari), { requestId: id, file: { bytes: HEIC, mimeType: '', originalName: 'IMG_0001' } }))
    const [file] = okData(await getRequest(contextFor(db, vede), id)).files
    expect(file).toMatchObject({ fileId: added.fileId, mimeType: 'image/heic', originalName: 'IMG_0001.heic' })
  })

  it(`cel mult ${REQUEST_FILES_LIMIT} de fișiere la o cerere, cu un mesaj clar`, async () => {
    const { id } = await phoneRequest()
    const ctx = contextFor(db, vanzari)
    for (let index = 0; index < REQUEST_FILES_LIMIT; index += 1) {
      okData(await addRequestFile(ctx, { requestId: id, file: { bytes: PNG, mimeType: 'image/png', originalName: `poza ${index}.png` } }))
    }
    const before = (await storage.files()).length
    expect(await addRequestFile(ctx, { requestId: id, file: { bytes: PNG, mimeType: 'image/png', originalName: 'încă una.png' } })).toEqual({
      ok: false,
      error: { code: 'invalid', message: TOO_MANY_FILES, fields: { file: TOO_MANY_FILES } },
    })
    expect((await storage.files()).length).toBe(before)
  })
})
