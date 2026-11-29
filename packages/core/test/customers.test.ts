/**
 * Clienții: drepturi pe fiecare acțiune, căutarea (fără diacritice, telefon după cifre), pagina clientului
 * (ce se vede fără drept la cereri), schimbare cu versiune, ștergere, note și unirea dublurilor.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Db } from '@mateka/db'
import {
  auditLog,
  customerEmails,
  customerFiles,
  customerNotes,
  customerPhones,
  customers,
  files,
  quoteOfferSends,
  quoteRequestFiles,
  quoteRequestItems,
  quoteRequests,
} from '@mateka/db/schema'
import { and, asc, eq, inArray, isNull } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import {
  addCustomerNote,
  createCustomer,
  CUSTOMER_CONFLICT,
  CUSTOMER_HAS_REQUESTS,
  customerMergeCandidates,
  customersWithPhones,
  deleteCustomer,
  getCustomer,
  listCustomers,
  MERGE_NEEDS_RIGHTS,
  mergeCustomers,
  REVIEW_NEEDS_REQUESTS,
  updateCustomer,
} from '../src/services/customers'
import { addCustomerFile } from '../src/services/customers-files'
import { saveFile, storagePath } from '../src/storage'
import { contextFor, createTestUser, testDb, unique } from './helpers'

let db: Db
let root: string
let admin: Actor
let vanzari: Actor
let vede: Actor
let depozit: Actor
/** Vede, adaugă și schimbă clienți, dar nu vede cererile. */
let clientsOnly: Actor
/** Poate tot la clienți (inclusiv unirea) și vede cererile. */
let merger: Actor

const PDF = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n')

/** Un număr de telefon unic pentru fiecare test: 07xx xxx xxx. */
let phoneCounter = 0
const newPhone = () => {
  phoneCounter += 1
  const digits = `7${String(Date.now() % 1_000_000).padStart(6, '0')}${String(phoneCounter).padStart(2, '0')}`
  return `0${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6, 9)}`
}

const form = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Client test'),
  kind: 'person',
  company: '',
  cui: '',
  address: '',
  phones: [{ number: newPhone() }],
  emails: [{ email: `${randomUUID().slice(0, 8)}@example.com` }],
  tags: '',
  ...overrides,
})

const created = async (overrides: Record<string, unknown> = {}, actor: Actor = admin) => {
  const result = await createCustomer(contextFor(db, actor), form(overrides))
  if (!result.ok) throw new Error(`n-a mers adăugarea: ${JSON.stringify(result.error)}`)
  return result.data.id
}

const addRequest = async (customerId: number | null, values: Partial<typeof quoteRequests.$inferInsert> = {}) => {
  const [row] = await db
    .insert(quoteRequests)
    .values({ name: 'Cerere test', phone: '0700 000 000', customerId, ...values })
    .returning({ id: quoteRequests.id })
  return row!.id
}

const auditRows = (entity: 'customer' | 'quote_request', entityId: number) =>
  db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, entity), eq(auditLog.entityId, String(entityId))))
    .orderBy(auditLog.id)

const versionOf = async (id: number) => {
  const [row] = await db.select({ version: customers.version }).from(customers).where(eq(customers.id, id))
  return row?.version
}

const expectCode = (result: { ok: boolean; error?: { code: string } }, code: string) => {
  expect(result.ok).toBe(false)
  if (!result.ok) expect(result.error?.code).toBe(code)
}

beforeAll(async () => {
  db = testDb()
  root = await mkdtemp(path.join(tmpdir(), 'mateka-clienti-test-'))
  process.env.STORAGE_DIR = root
  admin = await createTestUser(db, { role: 'admin' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  vede = await createTestUser(db, { role: 'vede' })
  depozit = await createTestUser(db, { role: 'depozit' })
  clientsOnly = await createTestUser(db, { permissions: { clienti: { read: true, create: true, update: true } } })
  merger = await createTestUser(db, {
    permissions: { clienti: { read: true, create: true, update: true, delete: true }, cereri: { read: true } },
  })
})

afterAll(async () => {
  await db.$client.end()
  await rm(root, { recursive: true, force: true })
})

describe('drepturi', () => {
  it('fără cont sau fără drept la clienți: forbidden la orice', async () => {
    for (const actor of [null, depozit]) {
      const ctx = contextFor(db, actor)
      for (const result of [
        await listCustomers(ctx),
        await getCustomer(ctx, 1),
        await createCustomer(ctx, form()),
        await updateCustomer(ctx, { ...form(), id: 1, version: 1 }),
        await deleteCustomer(ctx, { id: 1, version: 1 }),
        await addCustomerNote(ctx, { customerId: 1, text: 'x' }),
        await customerMergeCandidates(ctx, { customerId: 1 }),
        await mergeCustomers(ctx, { keepId: 1, keepVersion: 1, duplicateId: 2, duplicateVersion: 1 }),
      ]) {
        expectCode(result, 'forbidden')
      }
    }
  })

  it('„Doar se uită” vede, dar nu adaugă, nu schimbă, nu scrie note și nu se scrie nimic', async () => {
    const ctx = contextFor(db, vede)
    const id = await created()
    expect((await listCustomers(ctx)).ok).toBe(true)
    expect((await getCustomer(ctx, id)).ok).toBe(true)
    const name = unique('Nu se scrie')
    const result = await createCustomer(ctx, form({ name }))
    expect(result).toEqual({
      ok: false,
      error: { code: 'forbidden', message: 'Îți lipsește dreptul „Adaugă” la Clienți. Cere-i unui administrator să ți-l dea.' },
    })
    expect(await db.select().from(customers).where(eq(customers.name, name))).toHaveLength(0)
    expectCode(await updateCustomer(ctx, { ...form(), id, version: 1 }), 'forbidden')
    expectCode(await addCustomerNote(ctx, { customerId: id, text: 'Notă' }), 'forbidden')
    expectCode(await deleteCustomer(ctx, { id, version: 1 }), 'forbidden')
  })

  it('Vânzări nu poate șterge și nu poate uni (cere și „Șterge”)', async () => {
    const ctx = contextFor(db, vanzari)
    const a = await created()
    const b = await created()
    expectCode(await deleteCustomer(ctx, { id: a, version: 1 }), 'forbidden')
    const merge = await mergeCustomers(ctx, { keepId: a, keepVersion: 1, duplicateId: b, duplicateVersion: 1 })
    expect(merge).toEqual({ ok: false, error: { code: 'forbidden', message: MERGE_NEEDS_RIGHTS } })
    expect(await versionOf(b)).toBe(1)
  })

  it('un cont oprit nu poate nimic, chiar dacă are bifele', async () => {
    expectCode(await listCustomers(contextFor(db, { ...admin, active: false })), 'forbidden')
    expectCode(
      await mergeCustomers(contextFor(db, { ...merger, active: false }), { keepId: 1, keepVersion: 1, duplicateId: 2, duplicateVersion: 1 }),
      'forbidden',
    )
  })
})

describe('adăugare și formular', () => {
  it('telefoane și emailuri normalizate ca în schema.md, fără dubluri și fără rânduri goale', async () => {
    const ctx = contextFor(db, vanzari)
    const local = newPhone()
    const digits = local.replace(/\D/g, '')
    const name = `Ion Țăranu ${randomUUID().slice(0, 4)}`
    const result = await createCustomer(
      ctx,
      form({
        name,
        kind: 'tradesman',
        company: 'Lemn Șerban SRL',
        cui: 'RO 123456',
        phones: [{ number: ` ${local} ` }, { number: `+40 ${digits.slice(1)}` }, { number: '' }, { number: 'int. 12' }],
        emails: [{ email: ' Ion.Taranu@Example.com ' }, { email: 'ion.taranu@example.com' }, { email: '' }],
        tags: 'client fidel, livrare dimineața, Client fidel',
      }),
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const id = result.data.id

    const [row] = await db.select().from(customers).where(eq(customers.id, id))
    expect(row).toMatchObject({
      name,
      kind: 'tradesman',
      company: 'Lemn Șerban SRL',
      cui: 'RO 123456',
      source: 'manual',
      primaryPhone: local,
      tags: ['client fidel', 'livrare dimineața'],
      version: 1,
    })
    expect(row!.searchText).toContain('ion taranu')
    expect(row!.searchText).toContain('lemn serban srl')
    expect(row!.searchText).toContain(`40${digits.slice(1)}`)

    const phones = await db.select().from(customerPhones).where(eq(customerPhones.customerId, id)).orderBy(asc(customerPhones.position))
    expect(phones.map((p) => [p.number, p.normalized, p.position])).toEqual([
      [local, `40${digits.slice(1)}`, 0],
      ['int. 12', null, 1],
    ])
    const emails = await db.select().from(customerEmails).where(eq(customerEmails.customerId, id))
    expect(emails.map((e) => [e.email, e.normalized])).toEqual([['Ion.Taranu@Example.com', 'ion.taranu@example.com']])

    const audit = await auditRows('customer', id)
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorId: vanzari.id, action: 'create', summary: `A adăugat clientul „${name}”.` })
  })

  it('mesaje în română, pe câmp', async () => {
    const result = await createCustomer(contextFor(db, vanzari), {
      name: '  ',
      kind: 'extraterestru',
      company: 5,
      cui: '',
      address: 'x'.repeat(501),
      phones: [{ number: 'fără cifre' }],
      emails: [{ email: 'nu-e-email' }],
      tags: 'x'.repeat(41),
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('invalid')
    expect(result.error.message).toBe('Verifică ce e marcat cu roșu și încearcă din nou.')
    expect(result.error.fields).toEqual({
      name: 'Scrie numele clientului.',
      kind: 'Alege ce fel de client e.',
      company: 'Numele firmei trebuie scris ca text.',
      address: 'Adresa e prea lungă: cel mult 500 de caractere.',
      'phones.0.number': 'Numărul trebuie să aibă cifre.',
      'emails.0.email': 'Emailul nu arată bine. Scrie-l ca nume@exemplu.ro.',
      tags: 'O etichetă are cel mult 40 de caractere. Desparte-le prin virgulă.',
    })
  })

  it('un nume doar din semne nu trece', async () => {
    const result = await createCustomer(contextFor(db, vanzari), form({ name: '***' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.fields?.name).toBe('Numele trebuie să aibă și litere sau cifre.')
  })
})

describe('căutare', () => {
  it('telefonul se găsește oricum e scris; emailul, firma, CUI-ul și numele fără diacritice', async () => {
    const ctx = contextFor(db, vanzari)
    const local = newPhone()
    const digits = local.replace(/\D/g, '')
    const tag = randomUUID().slice(0, 6)
    const id = await created({
      name: `Mărioara Ștefănescu ${tag}`,
      company: `Construcții Bârlad ${tag}`,
      cui: `RO 98${tag.replace(/\D/g, '1')}`,
      phones: [{ number: local }],
      emails: [{ email: `marioara.${tag}@example.com` }],
    })
    const [row] = await db.select({ cui: customers.cui }).from(customers).where(eq(customers.id, id))
    const cui = row!.cui!

    const queries = [
      local,
      digits,
      `+40${digits.slice(1)}`,
      `0040${digits.slice(1)}`,
      `${digits.slice(0, 4)}.${digits.slice(4, 7)}.${digits.slice(7)}`,
      `+40 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`,
      `MARIOARA.${tag.toUpperCase()}@EXAMPLE.COM`,
      `stefanescu ${tag}`,
      `ștefănescu ${tag}`,
      `barlad ${tag}`,
      cui.replace(/\s+/g, ''),
      cui,
    ]
    for (const search of queries) {
      const found = await listCustomers(ctx, { search })
      expect(found.ok && found.data.items.map((c) => c.id), search).toContain(id)
    }
    const none = await listCustomers(ctx, { search: `${tag} lipsa` })
    expect(none.ok && none.data.total).toBe(0)
  })
})

describe('lista', () => {
  it('numără cererile și arată ultima; „de verificat” doar cu drept la cereri', async () => {
    const tag = randomUUID().slice(0, 6)
    const id = await created({ name: `Lista ${tag}` })
    await addRequest(id, { createdAt: new Date('2026-01-10T10:00:00Z') })
    await addRequest(id, { createdAt: new Date('2026-03-05T10:00:00Z'), customerReview: 'Legată doar după email.' })

    const withRequests = await listCustomers(contextFor(db, vanzari), { search: tag })
    expect(withRequests.ok).toBe(true)
    if (!withRequests.ok) return
    expect(withRequests.data.items[0]).toMatchObject({
      id,
      requestCount: 2,
      lastRequestAt: new Date('2026-03-05T10:00:00Z'),
      reviewCount: 1,
    })
    expect(withRequests.data.reviewTotal).toBeGreaterThanOrEqual(1)

    const review = await listCustomers(contextFor(db, vanzari), { review: true })
    expect(review.ok && review.data.items.map((c) => c.id)).toContain(id)
    expect(review.ok && review.data.items.every((c) => (c.reviewCount ?? 0) > 0)).toBe(true)

    // Fără „Vede” la Cereri: nici câte cereri, nici ultima, nici „de verificat”.
    const blind = await listCustomers(contextFor(db, clientsOnly), { search: tag })
    expect(blind.ok && blind.data.items[0]).toMatchObject({ id, requestCount: null, lastRequestAt: null, reviewCount: null })
    expect(blind.ok && blind.data.reviewTotal).toBeNull()
    expect(await listCustomers(contextFor(db, clientsOnly), { review: true })).toEqual({
      ok: false,
      error: { code: 'forbidden', message: REVIEW_NEEDS_REQUESTS },
    })
  })
})

describe('pagina clientului', () => {
  it('fără drept la cereri: doar note și fișiere, fără cereri, oferte sau rezumat', async () => {
    const id = await created()
    const requestId = await addRequest(id, { createdAt: new Date('2026-02-01T10:00:00Z') })
    await db.insert(quoteOfferSends).values({
      requestId,
      sentVia: 'email',
      recipient: 'x@example.com',
      totalBani: 1000,
      content: { items: [], delivery: 'pickup', address: null, deliveryCostBani: 0, note: null, validDays: 7 },
    })
    expect((await addCustomerNote(contextFor(db, clientsOnly), { customerId: id, text: 'Sună după ora 16.' })).ok).toBe(true)

    const result = await getCustomer(contextFor(db, clientsOnly), id)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.sales).toBeNull()
    expect(result.data.requestCount).toBeNull()
    expect(result.data.hasRequests).toBe(true)
    expect(result.data.timeline.map((entry) => entry.kind)).toEqual(['note'])
    expect(result.data.notes[0]).toMatchObject({ text: 'Sună după ora 16.', authorName: 'Test local' })
  })

  it('cu drept la cereri: rezumatul de azi, cererile cu primul rând și istoricul în ordine', async () => {
    const id = await created()
    const first = await addRequest(id, { createdAt: new Date('2026-01-10T10:00:00Z'), stage: 'pierduta' })
    const won = await addRequest(id, {
      createdAt: new Date('2026-02-10T10:00:00Z'),
      stage: 'castigata',
      offerTotalBani: 145_000,
      offerSentAt: new Date('2026-02-11T10:00:00Z'),
    })
    await addRequest(id, {
      createdAt: new Date('2026-03-10T10:00:00Z'),
      stage: 'castigata',
      offerTotalBani: 5_000,
      offerSentAt: new Date('2026-03-11T10:00:00Z'),
      customerReview: 'De verificat',
    })
    await db.insert(quoteRequestItems).values([
      { requestId: won, position: 1, kind: 'product', label: 'Cuie 100 mm', quantity: 2 },
      { requestId: won, position: 0, kind: 'lumber', label: 'Dulap 5 × 15 cm', quantity: 20 },
    ])
    await db.insert(quoteOfferSends).values({
      requestId: won,
      sentAt: new Date('2026-02-11T10:00:00Z'),
      sentVia: 'whatsapp',
      sentById: vanzari.id,
      recipient: '40722000000',
      totalBani: 145_000,
      content: { items: [], delivery: 'pickup', address: null, deliveryCostBani: 0, note: null, validDays: 7 },
    })

    const result = await getCustomer(contextFor(db, vede), id)
    expect(result.ok).toBe(true)
    if (!result.ok || !result.data.sales) throw new Error('lipsește rezumatul')
    expect(result.data.sales.summary).toEqual({
      requestCount: 3,
      firstRequestAt: new Date('2026-01-10T10:00:00Z'),
      lastRequestAt: new Date('2026-03-10T10:00:00Z'),
      offersSent: 2,
      wonCount: 2,
      wonValueBani: 150_000,
      reviewCount: 1,
    })
    const wonEntry = result.data.sales.requests.find((r) => r.id === won)
    expect(wonEntry).toMatchObject({ itemCount: 2, firstItem: 'Dulap 5 × 15 cm', stage: 'castigata' })
    expect(result.data.sales.offers[0]).toMatchObject({ requestId: won, sentVia: 'whatsapp', sentByName: 'Test local' })
    const kinds = result.data.timeline.map((entry) => entry.kind)
    expect(kinds).toEqual(['request', 'offer', 'request', 'request'])
    expect(result.data.timeline.at(-1)).toMatchObject({ kind: 'request', request: { id: first } })
  })

  it('un id care nu există sau ciudat: not_found', async () => {
    const ctx = contextFor(db, vanzari)
    for (const id of [999_999, 'abc', '99999999999', -1, null]) expectCode(await getCustomer(ctx, id), 'not_found')
  })
})

describe('schimbare', () => {
  it('schimbă cu versiunea văzută; versiunea veche dă conflict; telefoanele se scriu din nou', async () => {
    const ctx = contextFor(db, vanzari)
    const values = form()
    const id = await created(values)
    const other = newPhone()
    const first = await updateCustomer(ctx, {
      ...values,
      company: 'Firma Nouă',
      phones: [{ number: other }, ...(values.phones as { number: string }[])],
      id,
      version: 1,
    })
    expect(first).toEqual({ ok: true, data: { id, version: 2 } })
    const [row] = await db.select().from(customers).where(eq(customers.id, id))
    expect(row).toMatchObject({ company: 'Firma Nouă', primaryPhone: other })
    const phones = await db.select().from(customerPhones).where(eq(customerPhones.customerId, id)).orderBy(asc(customerPhones.position))
    expect(phones.map((p) => p.number)).toEqual([other, (values.phones as { number: string }[])[0]!.number])

    const stale = await updateCustomer(ctx, { ...values, address: 'Altă adresă', id, version: 1 })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: CUSTOMER_CONFLICT } })

    const audit = await auditRows('customer', id)
    expect(audit.map((r) => r.action)).toEqual(['create', 'update'])
    expect(audit[1]!.summary).toMatch(/: firma, telefoanele\.$/)
  })

  it('fără nicio schimbare: aceeași versiune, fără rând în istoric', async () => {
    const values = form()
    const id = await created(values)
    const same = await updateCustomer(contextFor(db, vanzari), { ...values, id, version: 1 })
    expect(same).toEqual({ ok: true, data: { id, version: 1 } })
    expect(await auditRows('customer', id)).toHaveLength(1)
  })

  it('fără id sau versiune: invalid; client inexistent: not_found', async () => {
    const ctx = contextFor(db, vanzari)
    expectCode(await updateCustomer(ctx, form()), 'invalid')
    expectCode(await updateCustomer(ctx, { ...form(), id: 999_999, version: 1 }), 'not_found')
  })
})

describe('note', () => {
  it('nota are autor și moment; o notă goală e refuzată', async () => {
    const id = await created()
    const ctx = contextFor(db, vanzari)
    expectCode(await addCustomerNote(ctx, { customerId: id, text: '   ' }), 'invalid')
    const result = await addCustomerNote(ctx, { customerId: id, text: ' Vine cu remorca. ' })
    expect(result.ok).toBe(true)
    const [note] = await db.select().from(customerNotes).where(eq(customerNotes.customerId, id))
    expect(note).toMatchObject({ text: 'Vine cu remorca.', authorId: vanzari.id, createdAt: ctx.now })
    // Nota nu crește versiunea: formularul deschis al altui coleg rămâne bun.
    expect(await versionOf(id)).toBe(1)
    expectCode(await addCustomerNote(ctx, { customerId: 999_999, text: 'x' }), 'not_found')
  })
})

describe('ștergere', () => {
  it('refuză clientul cu cereri și nu schimbă nimic', async () => {
    const id = await created()
    const requestId = await addRequest(id)
    const result = await deleteCustomer(contextFor(db, admin), { id, version: 1 })
    expect(result).toEqual({ ok: false, error: { code: 'conflict', message: CUSTOMER_HAS_REQUESTS } })
    expect(await versionOf(id)).toBe(1)
    const [request] = await db.select({ customerId: quoteRequests.customerId }).from(quoteRequests).where(eq(quoteRequests.id, requestId))
    expect(request!.customerId).toBe(id)
  })

  it('șterge clientul, telefoanele, notele și fișierele lui (din bază și de pe disc); păstrează un fișier folosit și de o cerere', async () => {
    const id = await created()
    const ctx = contextFor(db, admin)
    await addCustomerNote(ctx, { customerId: id, text: 'Notă' })
    const own = await addCustomerFile(ctx, {
      customerId: id,
      title: 'Contract',
      file: { bytes: PDF, mimeType: 'application/pdf', originalName: 'contract.pdf' },
    })
    if (!own.ok) throw new Error('n-a mers încărcarea')
    const [ownFile] = await db.select().from(files).where(eq(files.id, own.data.fileId))
    // Un fișier legat și de o cerere (de exemplu poza listei): rămâne.
    const shared = await saveFile({ visibility: 'private', bytes: PDF, mimeType: 'application/pdf' })
    if (!shared.ok) throw new Error('n-a mers salvarea')
    const [sharedFile] = await db
      .insert(files)
      .values({ visibility: 'private', storageKey: shared.data.storageKey, originalName: 'lista.pdf', mimeType: 'application/pdf', sizeBytes: PDF.byteLength })
      .returning()
    await db.insert(customerFiles).values({ customerId: id, fileId: sharedFile!.id })
    const requestId = await addRequest(null)
    await db.insert(quoteRequestFiles).values({ requestId, fileId: sharedFile!.id })

    expectCode(await deleteCustomer(ctx, { id, version: 7 }), 'conflict')
    expectCode(await deleteCustomer(ctx, { id }), 'invalid')

    const deleted = await deleteCustomer(ctx, { id, version: 1 })
    expect(deleted).toEqual({ ok: true, data: { id, name: expect.any(String), deletedFiles: 1 } })
    expect(await db.select().from(customers).where(eq(customers.id, id))).toHaveLength(0)
    expect(await db.select().from(customerPhones).where(eq(customerPhones.customerId, id))).toHaveLength(0)
    expect(await db.select().from(customerNotes).where(eq(customerNotes.customerId, id))).toHaveLength(0)
    expect(await db.select().from(files).where(eq(files.id, ownFile!.id))).toHaveLength(0)
    expect(existsSync(storagePath(ownFile!.storageKey, root))).toBe(false)
    expect(await db.select().from(files).where(eq(files.id, sharedFile!.id))).toHaveLength(1)
    expect(existsSync(storagePath(shared.data.storageKey, root))).toBe(true)

    const audit = await auditRows('customer', id)
    expect(audit.at(-1)).toMatchObject({ action: 'delete', actorId: admin.id })
    expect(audit.at(-1)!.summary).toMatch(/Un fișier s-a șters odată cu el\.$/)
    expect(audit.at(-1)!.changes).toMatchObject({ fileIds: { from: expect.arrayContaining([ownFile!.id, sharedFile!.id]), to: [] } })
  })
})

describe('Client dublat?', () => {
  it('propune clienții cu același nume sau cu un telefon comun; caută după text', async () => {
    const tag = randomUUID().slice(0, 6)
    const phone = newPhone()
    const self = await created({ name: `Gheorghe Pop ${tag}`, phones: [{ number: phone }] })
    const sameName = await created({ name: `gheorghe pop ${tag}` })
    const samePhone = await created({ name: `Alt nume ${tag}`, phones: [{ number: phone.replace(/\s/g, '') }] })
    const unrelated = await created({ name: `Vasile ${randomUUID().slice(0, 6)}` })

    const suggestions = await customerMergeCandidates(contextFor(db, vanzari), { customerId: self })
    expect(suggestions.ok).toBe(true)
    if (!suggestions.ok) return
    const ids = suggestions.data.items.map((c) => c.id)
    expect(ids).toEqual(expect.arrayContaining([sameName, samePhone]))
    expect(ids).not.toContain(self)
    expect(ids).not.toContain(unrelated)
    expect(suggestions.data.items.find((c) => c.id === sameName)).toMatchObject({ version: 1, requestCount: 0 })

    const searched = await customerMergeCandidates(contextFor(db, vanzari), { customerId: self, search: `alt nume ${tag}` })
    expect(searched.ok && searched.data.items.map((c) => c.id)).toEqual([samePhone])
  })

  it('unește: cereri (fără „de verificat”), telefoane, emailuri, etichete, note, fișiere, câmpuri goale; o notă; dublura ștearsă; istoric', async () => {
    const ctx = contextFor(db, merger)
    const shared = newPhone()
    const extra = newPhone()
    const tag = randomUUID().slice(0, 6)
    const keep = await created({
      name: `Păstrat ${tag}`,
      kind: 'person',
      phones: [{ number: shared }],
      emails: [{ email: `comun.${tag}@example.com` }],
      tags: 'client fidel',
    })
    const duplicate = await created({
      name: `Dublura ${tag}`,
      kind: 'company',
      company: 'Firma Dublurii SRL',
      cui: 'RO777',
      address: 'Str. Lemnului 3, Tulcea',
      phones: [{ number: shared.replace(/\s/g, '') }, { number: extra }],
      emails: [{ email: `COMUN.${tag}@example.com` }, { email: `doar.${tag}@example.com` }],
      tags: 'Client fidel, plătește cash',
    })
    const r1 = await addRequest(duplicate, { customerReview: 'Legată doar după email.' })
    const r2 = await addRequest(duplicate)
    const note = await addCustomerNote(ctx, { customerId: duplicate, text: 'Notă de la dublură' })
    if (!note.ok) throw new Error('n-a mers nota')
    const file = await addCustomerFile(ctx, {
      customerId: duplicate,
      file: { bytes: PDF, mimeType: 'application/pdf', originalName: 'factura.pdf' },
    })
    if (!file.ok) throw new Error('n-a mers încărcarea')

    const result = await mergeCustomers(ctx, { keepId: keep, keepVersion: 1, duplicateId: duplicate, duplicateVersion: 1 })
    expect(result).toEqual({
      ok: true,
      data: { keepId: keep, version: 2, duplicateName: `Dublura ${tag}`, movedRequests: 2 },
    })

    const requests = await db.select().from(quoteRequests).where(inArray(quoteRequests.id, [r1, r2])).orderBy(asc(quoteRequests.id))
    expect(requests.map((r) => [r.customerId, r.customerReview, r.version])).toEqual([
      [keep, null, 2],
      [keep, null, 2],
    ])
    expect(await db.select().from(quoteRequests).where(and(isNull(quoteRequests.customerId), inArray(quoteRequests.id, [r1, r2])))).toHaveLength(0)

    const phones = await db.select().from(customerPhones).where(eq(customerPhones.customerId, keep)).orderBy(asc(customerPhones.position))
    expect(phones.map((p) => p.number)).toEqual([shared, extra])
    const emails = await db.select().from(customerEmails).where(eq(customerEmails.customerId, keep)).orderBy(asc(customerEmails.position))
    expect(emails.map((e) => e.normalized)).toEqual([`comun.${tag}@example.com`, `doar.${tag}@example.com`])

    const [kept] = await db.select().from(customers).where(eq(customers.id, keep))
    expect(kept).toMatchObject({
      kind: 'company',
      company: 'Firma Dublurii SRL',
      cui: 'RO777',
      address: 'Str. Lemnului 3, Tulcea',
      tags: ['client fidel', 'plătește cash'],
      primaryPhone: shared,
      version: 2,
    })
    expect(kept!.searchText).toContain(`doar.${tag}`)

    const notes = await db.select().from(customerNotes).where(eq(customerNotes.customerId, keep)).orderBy(asc(customerNotes.id))
    expect(notes.map((n) => n.text)).toEqual([
      'Notă de la dublură',
      `Unit cu clientul „Dublura ${tag}” (#${duplicate}): 2 cereri mutate aici.`,
    ])
    expect(await db.select().from(customerFiles).where(eq(customerFiles.customerId, keep))).toHaveLength(1)
    expect(await db.select().from(customers).where(eq(customers.id, duplicate))).toHaveLength(0)

    const keepAudit = await auditRows('customer', keep)
    expect(keepAudit.at(-1)).toMatchObject({ action: 'merge', summary: `A unit aici clientul „Dublura ${tag}”: 2 cereri mutate.` })
    expect(keepAudit.at(-1)!.changes).toMatchObject({
      requestIds: { from: [], to: [r1, r2] },
      company: { from: null, to: 'Firma Dublurii SRL' },
      mergedCustomer: { from: { noteIds: [note.data.id], fileIds: [file.data.fileId] }, to: null },
    })
    const duplicateAudit = await auditRows('customer', duplicate)
    expect(duplicateAudit.at(-1)).toMatchObject({ action: 'delete' })
    expect(duplicateAudit.at(-1)!.changes).toMatchObject({ mergedInto: { from: null, to: keep }, requestIds: { from: [r1, r2], to: [] } })
    expect((await auditRows('quote_request', r1)).at(-1)).toMatchObject({ changes: { customerId: { from: duplicate, to: keep } } })
  })

  it('refuză același client, o versiune veche și un client care nu mai există', async () => {
    const ctx = contextFor(db, merger)
    const a = await created()
    const b = await created()
    expectCode(await mergeCustomers(ctx, { keepId: a, keepVersion: 1, duplicateId: a, duplicateVersion: 1 }), 'invalid')
    expectCode(await mergeCustomers(ctx, { keepId: a, keepVersion: 1, duplicateId: b, duplicateVersion: 3 }), 'conflict')
    expectCode(await mergeCustomers(ctx, { keepId: a, keepVersion: 1, duplicateId: 999_999, duplicateVersion: 1 }), 'not_found')
    expectCode(await mergeCustomers(ctx, { keepId: a, keepVersion: 1, duplicateId: b }), 'invalid')
    expect(await db.select().from(customers).where(inArray(customers.id, [a, b]))).toHaveLength(2)
  })

  it('totul sau nimic: dacă istoricul nu se poate scrie, nu se mută nimic', async () => {
    const a = await created()
    const b = await created()
    const requestId = await addRequest(b, { customerReview: 'De verificat' })
    await addCustomerNote(contextFor(db, merger), { customerId: b, text: 'Rămâne aici' })
    // Un coleg care nu există în `users`: cheia din customer_notes / audit_log oprește scrierea.
    const ghost: Actor = { ...merger, id: `nu-exista-${randomUUID()}` }
    await expect(
      mergeCustomers(contextFor(db, ghost), { keepId: a, keepVersion: 1, duplicateId: b, duplicateVersion: 1 }),
    ).rejects.toThrow()
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, requestId))
    expect(request).toMatchObject({ customerId: b, customerReview: 'De verificat', version: 1 })
    expect(await db.select().from(customers).where(inArray(customers.id, [a, b]))).toHaveLength(2)
    expect(await db.select().from(customerNotes).where(eq(customerNotes.customerId, b))).toHaveLength(1)
    expect(await versionOf(a)).toBe(1)
  })
})

describe('fără „Vede” la Cereri nu se vede nimic din cereri', () => {
  it('nici în listă, nici la „Client dublat?”, nici pe pagina clientului; doar că are cereri', async () => {
    const tag = randomUUID().slice(0, 6)
    const self = await created({ name: `Fără cereri ${tag}` })
    const other = await created({ name: `fara cereri ${tag}` })
    await addRequest(other, { createdAt: new Date('2026-05-01T10:00:00Z') })

    const candidates = await customerMergeCandidates(contextFor(db, clientsOnly), { customerId: self })
    expect(candidates.ok && candidates.data.items.find((c) => c.id === other)).toMatchObject({ requestCount: null })
    const seen = await customerMergeCandidates(contextFor(db, merger), { customerId: self })
    expect(seen.ok && seen.data.items.find((c) => c.id === other)).toMatchObject({ requestCount: 1 })

    const detail = await getCustomer(contextFor(db, clientsOnly), other)
    expect(detail.ok && detail.data).toMatchObject({ requestCount: null, hasRequests: true, sales: null })
    const empty = await getCustomer(contextFor(db, clientsOnly), self)
    expect(empty.ok && empty.data).toMatchObject({ requestCount: null, hasRequests: false })
  })
})

describe('„Client dublat?”: ordinea și emailul comun', () => {
  it('cei cu email sau telefon comun vin înaintea celor doar cu nume asemănător', async () => {
    const tag = randomUUID().slice(0, 6)
    const email = `comun.${tag}@example.com`
    const self = await created({ name: `Ana Ionescu ${tag}`, emails: [{ email }] })
    const sameName = await created({ name: `Ana Ionescu ${tag}`, emails: [] })
    const sameEmail = await created({ name: `Altcineva ${tag}`, emails: [{ email: email.toUpperCase() }] })
    // Cel cu același nume e schimbat ultimul: ar fi primul doar după „recent”.
    await updateCustomer(contextFor(db, admin), { ...form({ name: `Ana Ionescu ${tag}`, emails: [] }), id: sameName, version: 1 })

    const result = await customerMergeCandidates(contextFor(db, merger), { customerId: self })
    expect(result.ok && result.data.items.map((c) => c.id)).toEqual([sameEmail, sameName])
  })
})

describe('unirea: dubluri fără număr, limite, sens opus', () => {
  it('telefoanele care nu arată a număr se sar după text („int. 12” = „Int.  12”)', async () => {
    const ctx = contextFor(db, merger)
    const keep = await created({ phones: [{ number: 'int. 12' }] })
    const duplicate = await created({ phones: [{ number: 'Int.  12' }, { number: 'int. 14' }] })
    const result = await mergeCustomers(ctx, { keepId: keep, keepVersion: 1, duplicateId: duplicate, duplicateVersion: 1 })
    expect(result.ok).toBe(true)
    const phones = await db.select().from(customerPhones).where(eq(customerPhones.customerId, keep)).orderBy(asc(customerPhones.position))
    expect(phones.map((p) => [p.number, p.normalized])).toEqual([
      ['int. 12', null],
      ['int. 14', null],
    ])
  })

  it('peste 10 telefoane sau emailuri: refuză înainte de orice schimbare; clientul se poate salva și după', async () => {
    const ctx = contextFor(db, merger)
    const nine = Array.from({ length: 9 }, () => ({ number: newPhone() }))
    const keepValues = form({ phones: nine })
    const keep = await created(keepValues)
    const duplicate = await created({ phones: [{ number: newPhone() }, { number: newPhone() }] })
    const requestId = await addRequest(duplicate)

    const refused = await mergeCustomers(ctx, { keepId: keep, keepVersion: 1, duplicateId: duplicate, duplicateVersion: 1 })
    expect(refused).toEqual({
      ok: false,
      error: { code: 'invalid', message: 'Clientul ar avea peste 10 telefoane. Șterge întâi ce nu mai e bun.' },
    })
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, requestId))
    expect(request!.customerId).toBe(duplicate)
    expect(await db.select().from(customerPhones).where(eq(customerPhones.customerId, keep))).toHaveLength(9)
    expect(await versionOf(duplicate)).toBe(1)

    const emails = Array.from({ length: 10 }, (_, index) => ({ email: `e${index}.${randomUUID().slice(0, 6)}@example.com` }))
    const fullEmails = await created({ emails })
    const extraEmail = await created({ emails: [{ email: `nou.${randomUUID().slice(0, 6)}@example.com` }] })
    const refusedEmails = await mergeCustomers(ctx, { keepId: fullEmails, keepVersion: 1, duplicateId: extraEmail, duplicateVersion: 1 })
    expect(refusedEmails.ok).toBe(false)
    if (!refusedEmails.ok) expect(refusedEmails.error.message).toBe('Clientul ar avea peste 10 emailuri. Șterge întâi ce nu mai e bun.')

    // Formularul clientului păstrat merge mai departe.
    expect((await updateCustomer(contextFor(db, vanzari), { ...keepValues, address: 'Str. Nouă', id: keep, version: 1 })).ok).toBe(true)
  })

  it('două uniri în sens opus în aceeași clipă: una trece, cealaltă află că celălalt nu mai există', async () => {
    const ctx = contextFor(db, merger)
    const a = await created()
    const b = await created()
    const results = await Promise.all([
      mergeCustomers(ctx, { keepId: a, keepVersion: 1, duplicateId: b, duplicateVersion: 1 }),
      mergeCustomers(ctx, { keepId: b, keepVersion: 1, duplicateId: a, duplicateVersion: 1 }),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const failed = results.find((r) => !r.ok)
    expect(failed && !failed.ok && failed.error.code).toBe('not_found')
    expect(await db.select().from(customers).where(inArray(customers.id, [a, b]))).toHaveLength(1)
  })
})

describe('telefon deja la alt client (semn în formular)', () => {
  it('arată cine mai are numărul, oricum e scris, fără clientul deschis', async () => {
    const phone = newPhone()
    const owner = await created({ name: unique('Are numărul'), phones: [{ number: phone }] })
    const self = await created({ phones: [{ number: phone }] })
    const digits = phone.replace(/\D/g, '')

    const result = await customersWithPhones(contextFor(db, vanzari), { phones: [`+40${digits.slice(1)}`, 'int. 3', ''], exceptId: self })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data).toEqual([{ normalized: `40${digits.slice(1)}`, customers: [{ id: owner, name: expect.any(String) }] }])
    expect((await customersWithPhones(contextFor(db, depozit), { phones: [phone] })).ok).toBe(false)
  })
})
