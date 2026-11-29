/**
 * Copierea cap-coadă pe o bază de test (`mateka_test_…`, creată și ștearsă aici), cu un Payload
 * prefăcut care întoarce documente scrise de mână: local nu există cereri, deci așa se verifică
 * cererile, clienții, rularea delta și regula „ce s-a schimbat în adminul nou nu se suprascrie”.
 */
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { createDb, type Db } from '@mateka/db'
import {
  auditLog,
  brands,
  customerEmails,
  customerFiles,
  customerNotes,
  customerPhones,
  customers,
  files,
  legacyCopyRows,
  legacyCopyRuns,
  productImages,
  productLengths,
  products,
  productSlugRedirects,
  quoteOfferSends,
  quoteRequestFiles,
  quoteRequestItems,
  quoteRequestNotes,
  quoteRequests,
  siteSettings,
  users,
} from '@mateka/db/schema'
import { createTestDatabase } from '@mateka/db/testing'
import { eq, sql } from 'drizzle-orm'
import type { Payload } from 'payload'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { sha256 } from './files'
import { parseCopyArgs } from './options'
import { guardFor } from './rows'
import { runCopy } from './run'
import { nextSequenceValue } from './sequences'
import { CUSTOMER_GONE_REVIEW } from './write-sales'

const T1 = '2026-01-01T10:00:00.000Z'
const T2 = '2026-02-01T10:00:00.000Z'
const T3 = '2026-03-01T10:00:00.000Z'
/** O schimbare în Payload făcută după rularea de acum (și după schimbările din admin de dinaintea ei). */
const later = () => new Date(Date.now() + 60_000).toISOString()
const stamps = (createdAt = T1, updatedAt = T2) => ({ createdAt, updatedAt })

/** Documentele Payload prefăcute, pe colecții, plus datele de pe site. */
type Docs = { [collection: string]: Record<string, unknown>[] } & { settings: Record<string, unknown>[] }

const fixtures = (): Docs => ({
  users: [
    { id: 1, email: 'Admin@Mateka.ro', name: 'Admin', isAdmin: true, ...stamps() },
    { id: 2, email: 'ana@mateka.ro', permissions: { cereri: { read: true } }, ...stamps() },
  ],
  media: [{ id: 1, filename: 'poza.png', mimeType: 'image/png', filesize: null, width: null, height: null, alt: 'Poza', ...stamps() }],
  'quote-attachments': [{ id: 1, filename: 'lista.png', mimeType: 'image/png', ...stamps() }],
  'customer-files': [{ id: 1, filename: 'contract.pdf', mimeType: 'application/pdf', title: 'Contract', note: 'semnat', ...stamps() }],
  // Copilul înaintea părintelui: copierea trebuie să scrie întâi părintele.
  categories: [
    { id: 2, title: 'Dulapi', slug: 'dulap', parent: 1, order: 2, ...stamps() },
    { id: 1, title: 'Cherestea', slug: 'cherestea', parent: null, image: 1, ...stamps() },
  ],
  brands: [{ id: 1, name: 'Marca', slug: 'marca', logo: 1, ...stamps() }],
  suppliers: [{ id: 1, name: 'Furnizor', slug: 'furnizor', ...stamps() }],
  products: [
    {
      id: 7,
      title: 'Dulap 5 × 15',
      slug: 'dulap-5-x-15',
      legacySlugs: ['dulap-vechi'],
      kind: 'lumber',
      category: 2,
      images: [1],
      lumber: { lumberType: 'dulap', thicknessCm: 5, widthCm: 15, lengthsM: [3, 4] },
      saleMode: 'quote',
      availability: 'in_stock',
      _status: 'published',
      ...stamps(),
    },
    {
      id: 8,
      title: 'Ciment',
      slug: 'ciment',
      kind: 'standard',
      category: 1,
      brand: 1,
      supplier: 1,
      supplierSku: 'C-1',
      saleMode: 'price',
      price: 45.5,
      priceUnit: 'sac',
      availability: 'on_order',
      leadTimeDays: 3,
      _status: 'published',
      ...stamps(),
    },
  ],
  customers: [
    {
      id: 3,
      name: 'Ion',
      kind: 'person',
      source: 'site',
      phones: [{ number: '0722 523 308' }, { number: '+40 722 523 308' }],
      emails: [{ email: 'Ion@Example.ro' }, { email: 'ion@example.ro' }],
      notes: [{ text: 'Vrea livrare dimineața', author: 2, writtenAt: T2 }],
      files: [1],
      ...stamps(),
    },
  ],
  'quote-requests': [
    {
      id: 12,
      status: 'quoted',
      customer: 3,
      name: 'Ion',
      phone: '0722 523 308',
      email: 'ion@example.ro',
      delivery: 'city',
      address: 'Str. 1',
      message: 'Vrea ajutor cu lista. Ce construiește: o terasă\n\nSunați seara.',
      items: [
        { kind: 'lumber', product: 7, label: 'Dulap 5 × 15 · 4 m', thicknessCm: 5, widthCm: 15, lengthM: 4, quantity: 10, volumeM3: 0.3, unitPrice: 1200, priceBasis: 'm3', lineTotal: 360 },
        { kind: 'product', product: 8, label: 'Ciment', quantity: 2, unitPrice: 45.5, lineTotal: 91 },
      ],
      totalPieces: 10,
      totalVolumeM3: 0.3,
      offer: { deliveryCost: 50, validDays: 7, total: 501, sentAt: T2, sentVia: 'whatsapp', validUntil: T3 },
      attachments: [1],
      internalNotes: 'A sunat',
      consentAt: T1,
      source: { page: '/oferta' },
      ...stamps(),
    },
    {
      id: 13,
      status: 'new',
      name: 'Maria',
      phone: '0733 000 111',
      delivery: 'pickup',
      message: 'A confirmat în formular că vrea doar atât.',
      items: [{ kind: 'lumber', product: 7, label: 'Dulap 5 × 15 · 3 m', thicknessCm: 5, widthCm: 15, lengthM: 3, quantity: 2, volumeM3: 0.045 }],
      consentAt: T1,
      ...stamps(),
    },
  ],
  settings: [
    {
      address: 'Tulcea',
      phones: [{ number: '0722 523 308', label: 'Depozit' }],
      openingHours: 'Luni–Vineri 08–17\n\nSâmbătă 08–13\n',
      quoteNotificationEmails: [{ email: 'cereri@mateka.ro' }],
      updatedAt: T2,
    },
  ],
})

let database: { url: string; drop: () => Promise<void> }
let db: Db
let work: string
let storage: string
let data: Docs

const fakePayload = (): Payload =>
  ({
    find: async ({ collection }: { collection: string }) => ({ docs: structuredClone(data[collection] ?? []) }),
    findGlobal: async () => structuredClone(data.settings[0]),
    findVersions: async () => ({ docs: [] }),
    collections: {
      media: { config: { upload: { staticDir: path.join(work, 'media') } } },
      'quote-attachments': { config: { upload: { staticDir: path.join(work, 'uploads', 'quote-attachments') } } },
      'customer-files': { config: { upload: { staticDir: path.join(work, 'uploads', 'customer-files') } } },
    },
  }) as unknown as Payload

const run = async (argv: string[]) => {
  const parsed = parseCopyArgs(argv)
  if (!parsed.ok) throw new Error(parsed.error)
  return runCopy({ payload: fakePayload(), db, options: parsed.options, storageRoot: storage })
}

const png = (width: number) =>
  sharp({ create: { width, height: 3, channels: 3, background: { r: 200, g: 100, b: 0 } } }).png().toBuffer()

const filesOnDisk = async (dir: string): Promise<number> => {
  if (!existsSync(dir)) return 0
  const entries = await readdir(dir, { recursive: true, withFileTypes: true })
  return entries.filter((entry) => entry.isFile()).length
}

beforeAll(async () => {
  database = await createTestDatabase()
  db = createDb(database.url, { max: 2 })
  work = await mkdtemp(path.join(os.tmpdir(), 'mateka-copy-src-'))
  storage = await mkdtemp(path.join(os.tmpdir(), 'mateka-copy-storage-'))
  await mkdir(path.join(work, 'media'), { recursive: true })
  await mkdir(path.join(work, 'uploads', 'quote-attachments'), { recursive: true })
  await mkdir(path.join(work, 'uploads', 'customer-files'), { recursive: true })
  await writeFile(path.join(work, 'media', 'poza.png'), await png(4))
  await writeFile(path.join(work, 'uploads', 'quote-attachments', 'lista.png'), await png(5))
  await writeFile(path.join(work, 'uploads', 'quote-attachments', 'lista-2.png'), await png(6))
  await writeFile(path.join(work, 'uploads', 'customer-files', 'contract.pdf'), '%PDF-1.4\n% test\n')
  data = fixtures()
})

afterAll(async () => {
  await db?.$client.end()
  await database?.drop()
  if (work) await rm(work, { recursive: true, force: true })
  if (storage) await rm(storage, { recursive: true, force: true })
})

const errorsAndConflicts = (result: Awaited<ReturnType<typeof run>>) =>
  result.problems.list.filter((problem) => problem.level !== 'warning').map((problem) => [problem.level, problem.entity, problem.id])

describe('copierea din Payload, cap-coadă', () => {
  it('fără --write e o probă: nu scrie nimic, nici registrul, nici rularea', async () => {
    const result = await run([])
    expect(result.tallies.products).toMatchObject({ payload: 2, insert: 2 })
    for (const table of ['products', 'files', 'legacy_copy_rows', 'legacy_copy_runs']) {
      const { rows } = await db.execute<{ total: number }>(sql`select count(*)::int as total from ${sql.identifier(table)}`)
      expect(rows[0]!.total).toBe(0)
    }
    expect(await filesOnDisk(storage)).toBe(0)
  })

  it('copierea completă scrie tot, cu legăturile, banii, registrul și secvențele mutate', async () => {
    const result = await run(['--write'])
    // Dublurile de la clientul 3 (același telefon scris altfel, același email cu litere mari) se sar, cu avertisment.
    expect(result.problems.list.map((problem) => [problem.level, problem.entity, problem.id])).toEqual([
      ['warning', 'customers', 3],
      ['warning', 'customers', 3],
    ])
    expect(result.checks.filter((check) => !check.ok)).toEqual([])
    expect(result.tallies.requests).toMatchObject({ payload: 2, insert: 2 })

    expect(await db.select({ id: users.id, role: users.role }).from(users).orderBy(users.id)).toEqual([
      { id: 'payload-1', role: 'admin' },
      { id: 'payload-2', role: 'altfel' },
    ])
    const stored = await db.select().from(files).orderBy(files.id)
    expect(stored.map((file) => [file.legacySource, file.visibility, file.width])).toEqual([
      ['media', 'public', 4],
      ['quote-attachments', 'private', 5],
      ['customer-files', 'private', null],
    ])
    expect(await filesOnDisk(storage)).toBe(3)

    const [ciment] = await db.select().from(products).where(eq(products.id, 8))
    expect(ciment).toMatchObject({ priceBani: 4550, supplierCode: 'C-1', supplierId: 1, brandId: 1, kind: 'product', leadTimeDays: 3 })
    expect(await db.select({ lengthM: productLengths.lengthM }).from(productLengths).orderBy(productLengths.position)).toEqual([
      { lengthM: 3 },
      { lengthM: 4 },
    ])
    expect(await db.select({ oldSlug: productSlugRedirects.oldSlug }).from(productSlugRedirects)).toEqual([{ oldSlug: 'dulap-vechi' }])
    expect(await db.select().from(productImages)).toHaveLength(1)

    expect(await db.select().from(customerPhones)).toHaveLength(1)
    expect(await db.select({ normalized: customerEmails.normalized }).from(customerEmails)).toEqual([{ normalized: 'ion@example.ro' }])
    expect(await db.select({ authorId: customerNotes.authorId }).from(customerNotes)).toEqual([{ authorId: 'payload-2' }])
    expect(await db.select({ title: customerFiles.title, note: customerFiles.note }).from(customerFiles)).toEqual([
      { title: 'Contract', note: 'semnat' },
    ])

    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 12))
    expect(request).toMatchObject({
      stage: 'asteapta',
      needsHelp: true,
      projectNote: 'o terasă',
      message: 'Sunați seara.',
      offerTotalBani: 50100,
      offerSentVia: 'whatsapp',
      customerId: 3,
      origin: 'site',
      phoneNormalized: '40722523308',
    })
    const [small] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 13))
    expect(small).toMatchObject({ stage: 'sunat', smallOrderConfirmed: true, message: null })
    expect(await db.select().from(quoteRequestItems).where(eq(quoteRequestItems.requestId, 12))).toHaveLength(2)
    expect(await db.select({ recipient: quoteOfferSends.recipient, totalBani: quoteOfferSends.totalBani }).from(quoteOfferSends)).toEqual([
      { recipient: '0722 523 308', totalBani: 50100 },
    ])
    expect(await db.select({ text: quoteRequestNotes.text }).from(quoteRequestNotes)).toEqual([{ text: 'A sunat' }])
    expect(await db.select().from(quoteRequestFiles)).toHaveLength(1)

    const [settings] = await db.select().from(siteSettings)
    expect(settings).toMatchObject({
      id: 1,
      openingHours: ['Luni–Vineri 08–17', 'Sâmbătă 08–13'],
      phones: [{ number: '0722 523 308', label: 'Depozit' }],
      quoteNotificationEmails: ['cereri@mateka.ro'],
      updatedAt: new Date(T2),
    })

    // Registrul: un rând pentru fiecare document copiat, cu versiunea din Payload.
    const ledger = await db.select().from(legacyCopyRows)
    expect(ledger).toHaveLength(15)
    expect(ledger.find((row) => row.entity === 'quote-requests' && row.legacyId === '12')).toMatchObject({
      targetId: '12',
      sourceUpdatedAt: new Date(T2),
    })
    expect(ledger.find((row) => row.entity === 'users' && row.legacyId === '1')?.targetId).toBe('payload-1')

    // Prima copiere: rezerva de 1000 peste cel mai mare id din Payload (furnizorii fără rezervă).
    expect((await nextSequenceValue(db, 'products')).next).toBe(1008)
    expect((await nextSequenceValue(db, 'categories')).next).toBe(1002)
    expect((await nextSequenceValue(db, 'brands')).next).toBe(1001)
    expect((await nextSequenceValue(db, 'suppliers')).next).toBe(2)
    expect((await nextSequenceValue(db, 'customers')).next).toBe(1003)
    expect((await nextSequenceValue(db, 'quote_requests')).next).toBe(1013)
  })

  it('a doua rulare nu schimbă nimic: aceleași numere, fără fișiere în plus, lungimile cu aceleași id-uri', async () => {
    const lengthIds = (await db.select({ id: productLengths.id }).from(productLengths)).map((row) => row.id)
    const result = await run(['--write'])
    expect(errorsAndConflicts(result)).toEqual([])
    expect(result.checks.filter((check) => !check.ok)).toEqual([])
    for (const tally of Object.values(result.tallies)) {
      expect(tally).toMatchObject({ insert: 0, update: 0, kept: 0, deleted: 0, conflict: 0, skipped: 0 })
    }
    expect(result.tallies.products.same).toBe(2)
    expect(await filesOnDisk(storage)).toBe(3)
    expect((await db.select({ id: productLengths.id }).from(productLengths)).map((row) => row.id)).toEqual(lengthIds)
    expect((await nextSequenceValue(db, 'products')).next).toBe(1008)
  })

  it('delta: aduce ce e nou, iar ce s-a lucrat și în admin, și în Payload rămâne conflict la fiecare rulare', async () => {
    // În adminul nou: cererea 13 schimbată (versiunea 2), o notiță de coleg la cererea 12, o cerere primită la telefon.
    await db.update(quoteRequests).set({ version: 2, stage: 'oferta', updatedAt: new Date() }).where(eq(quoteRequests.id, 13))
    await db.insert(quoteRequestNotes).values({ requestId: 12, authorId: 'payload-1', text: 'Am sunat eu' })
    const [phoneRequest] = await db.insert(quoteRequests).values({ name: 'Telefon', phone: '0744 000 000', origin: 'telefon' }).returning()
    expect(phoneRequest!.id).toBe(1013)

    // În Payload, după aceea: cererile 12 și 13 schimbate, clientul 3 cu un telefon nou, o cerere nouă cu client nou și poză.
    const now = later()
    const requests = data['quote-requests'] as { id: number; status: string; updatedAt: string }[]
    requests[0]!.status = 'won'
    requests[0]!.updatedAt = now
    requests[1]!.updatedAt = now
    const customer = (data.customers as { phones: { number: string }[]; updatedAt: string }[])[0]!
    customer.phones.push({ number: '0755 111 222' })
    customer.updatedAt = now
    data.customers.push({ id: 4, name: 'Vasile', kind: 'company', source: 'site', phones: [{ number: '0766 123 456' }], ...stamps(now, now) })
    data['quote-attachments'].push({ id: 2, filename: 'lista-2.png', mimeType: 'image/png', ...stamps(now, now) })
    data['quote-requests'].push({
      id: 14,
      status: 'new',
      customer: 4,
      name: 'Vasile',
      phone: '0766 123 456',
      delivery: 'county',
      address: 'Babadag',
      items: [{ kind: 'product', product: 8, label: 'Ciment', quantity: 5 }],
      attachments: [2],
      consentAt: now,
      ...stamps(now, now),
    })

    const result = await run(['--write', '--delta'])
    expect(result.tallies.requests).toMatchObject({ payload: 3, insert: 1, conflict: 2 })
    expect(result.tallies.customers).toMatchObject({ payload: 2, insert: 1, update: 1 })
    expect(result.tallies.files).toMatchObject({ insert: 1, same: 2 })
    expect(result.tallies.users).toMatchObject({ same: 2, insert: 0 })
    expect(errorsAndConflicts(result)).toEqual([
      ['conflict', 'requests', 12],
      ['conflict', 'requests', 13],
    ])
    const [kept] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 13))
    expect(kept).toMatchObject({ version: 2, stage: 'oferta' })
    const [notTouched] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 12))
    expect(notTouched!.stage).toBe('asteapta')
    expect(await db.select().from(quoteRequestNotes).where(eq(quoteRequestNotes.requestId, 12))).toHaveLength(2)
    const [fresh] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 14))
    expect(fresh).toMatchObject({ customerId: 4, delivery: 'county', stage: 'sunat' })
    expect(await db.select().from(quoteRequestFiles).where(eq(quoteRequestFiles.requestId, 14))).toHaveLength(1)
    expect(await db.select().from(customerPhones).where(eq(customerPhones.customerId, 3))).toHaveLength(2)
    expect(await filesOnDisk(storage)).toBe(4)
    // Rezerva s-a pus o dată, la prima copiere: acum doar peste cererea de la telefon (1013).
    expect((await nextSequenceValue(db, 'quote_requests')).next).toBe(1014)

    // A doua rulare: registrul nu a înaintat, deci aceleași conflicte.
    const again = await run(['--write', '--delta'])
    expect(errorsAndConflicts(again)).toEqual([
      ['conflict', 'requests', 12],
      ['conflict', 'requests', 13],
    ])
  })

  it('--keep-admin rezolvă un conflict în favoarea adminului nou, fără copiere', async () => {
    const resolved = await run(['--write', '--delta', '--keep-admin=requests:13'])
    expect(resolved.tallies.requests).toMatchObject({ kept: 1, conflict: 1 })
    expect(errorsAndConflicts(resolved)).toEqual([['conflict', 'requests', 12]])
    const [kept] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 13))
    expect(kept).toMatchObject({ version: 2, stage: 'oferta' })
    // De acum, cererea 13 e „păstrată”, nu conflict.
    const next = await run(['--write', '--delta'])
    expect(next.tallies.requests).toMatchObject({ kept: 1, conflict: 1 })
    // Un id care nu e în Payload e o greșeală de scriere: eroare.
    const typo = await run(['--write', '--delta', '--keep-admin=requests:999'])
    expect(errorsAndConflicts(typo)).toContainEqual(['error', 'requests', '999'])
  })

  it('ce s-a șters în adminul nou nu se adaugă la loc; cererile lui nu se leagă singure', async () => {
    // Clientul 4 șters în admin (cererea 14 rămâne fără client); în Payload, cererea 14 se schimbă și apare cererea 16.
    await db.delete(customers).where(eq(customers.id, 4))
    const now = later()
    ;(data['quote-requests'] as { id: number; updatedAt: string }[]).find((request) => request.id === 14)!.updatedAt = now
    data['quote-requests'].push({ id: 16, status: 'new', customer: 4, name: 'Vasile', phone: '0766 123 456', delivery: 'pickup', consentAt: now, ...stamps(now, now) })

    const result = await run(['--write', '--delta'])
    expect(result.tallies.customers).toMatchObject({ deleted: 1, insert: 0 })
    expect(await db.select().from(customers).where(eq(customers.id, 4))).toHaveLength(0)
    const [updated] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 14))
    expect(updated).toMatchObject({ customerId: null, customerReview: null })
    const [inserted] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, 16))
    expect(inserted).toMatchObject({ customerId: null, customerReview: CUSTOMER_GONE_REVIEW })
    expect(errorsAndConflicts(result).filter(([level]) => level === 'error')).toEqual([])
  })

  it('o cerere al cărei client nu s-a copiat e eroare și se reîncearcă (fără rând în registru)', async () => {
    const now = later()
    data['quote-requests'].push({ id: 17, status: 'new', customer: 99, name: 'X', phone: '0700 000 001', delivery: 'pickup', consentAt: now, ...stamps(now, now) })
    const result = await run(['--write', '--delta'])
    expect(errorsAndConflicts(result)).toContainEqual(['error', 'requests', 17])
    expect(await db.select().from(quoteRequests).where(eq(quoteRequests.id, 17))).toHaveLength(0)
    expect(await db.select().from(legacyCopyRows).where(sql`${legacyCopyRows.entity} = 'quote-requests' and ${legacyCopyRows.legacyId} = '17'`)).toHaveLength(0)
    // Rularea cu erori nu se notează ca încheiată.
    const [lastRun] = await db.select().from(legacyCopyRuns).orderBy(sql`${legacyCopyRuns.id} desc`).limit(1)
    expect(lastRun!.finishedAt).toBeNull()
    data['quote-requests'] = data['quote-requests'].filter((request) => request.id !== 17)
  })

  it('o rulare completă păstrează ce s-a lucrat doar în admin și raportează ce s-a lucrat în ambele locuri', async () => {
    // Produsul 8 și categoria 1: schimbate doar în admin. Produsul 7 și categoria 2: și în admin, și apoi în Payload.
    await db.update(products).set({ title: 'Ciment (schimbat în admin)', version: 2 }).where(eq(products.id, 8))
    await db.update(products).set({ title: 'Dulap (schimbat în admin)', version: 2 }).where(eq(products.id, 7))
    await db.insert(auditLog).values([
      { entity: 'category', entityId: '1', action: 'update', summary: 'A schimbat descrierea.' },
      { entity: 'category', entityId: '2', action: 'update', summary: 'A schimbat descrierea.' },
    ])
    ;(data.products[0] as { updatedAt: string }).updatedAt = later()
    ;(data.categories[0] as { updatedAt: string }).updatedAt = later()
    // Textul alternativ al pozei, schimbat în admin (poza nu s-a schimbat în Payload).
    await db.update(files).set({ alt: 'Alt din admin' }).where(eq(files.legacySource, 'media'))

    const result = await run(['--write', '--only=files,categories,products'])
    expect(result.tallies.files).toMatchObject({ kept: 1, update: 0 })
    expect(result.tallies.products).toMatchObject({ kept: 1, conflict: 1, update: 0 })
    expect(result.tallies.categories).toMatchObject({ kept: 1, conflict: 1, update: 0 })
    expect(errorsAndConflicts(result)).toEqual([
      ['conflict', 'categories', 2],
      ['conflict', 'products', 7],
    ])
    const [media] = await db.select({ alt: files.alt }).from(files).where(eq(files.legacySource, 'media'))
    expect(media!.alt).toBe('Alt din admin')
    const titles = await db.select({ id: products.id, title: products.title }).from(products).orderBy(products.id)
    expect(titles).toEqual([
      { id: 7, title: 'Dulap (schimbat în admin)' },
      { id: 8, title: 'Ciment (schimbat în admin)' },
    ])
  })

  it('o schimbare din Payload de după copiere, făcută înaintea celei din admin, e tot conflict', async () => {
    ;(data.brands[0] as { updatedAt: string }).updatedAt = new Date().toISOString()
    await db.update(brands).set({ name: 'Marca (admin)', version: 2, updatedAt: new Date(Date.now() + 1000) }).where(eq(brands.id, 1))
    const result = await run(['--write', '--only=brands'])
    expect(result.tallies.brands).toMatchObject({ conflict: 1, kept: 0 })
    const [brand] = await db.select({ name: brands.name }).from(brands)
    expect(brand!.name).toBe('Marca (admin)')
  })

  it('scrierea merge doar peste versiunea citită: un rând schimbat între timp în admin nu se suprascrie', async () => {
    const [current] = await db.select().from(products).where(eq(products.id, 8))
    const stale = { createdAt: current!.createdAt, updatedAt: new Date(current!.updatedAt.getTime() - 1000), version: current!.version }
    const { id: _id, ...set } = current!
    const saved = await db
      .insert(products)
      .overridingSystemValue()
      .values(current!)
      .onConflictDoUpdate({ target: products.id, set: { ...set, title: 'Suprascris' }, setWhere: guardFor(products, stale) })
      .returning({ id: products.id })
    expect(saved).toEqual([])
    const [after] = await db.select({ title: products.title }).from(products).where(eq(products.id, 8))
    expect(after!.title).toBe('Ciment (schimbat în admin)')
  })

  it('fișierele: unul înlocuit în Payload merge sub o cheie nouă; unul șters în admin nu se mai copiază', async () => {
    const [before] = await db.select().from(files).where(sql`${files.legacySource} = 'quote-attachments' and ${files.legacyId} = 1`)
    await writeFile(path.join(work, 'uploads', 'quote-attachments', 'lista.png'), await png(7))
    ;(data['quote-attachments'] as { id: number; updatedAt: string }[]).find((doc) => doc.id === 1)!.updatedAt = later()
    // Fișierul clientului, șters în admin.
    await db.delete(files).where(eq(files.legacySource, 'customer-files'))

    const result = await run(['--write', '--delta', '--only=files'])
    expect(result.tallies.files).toMatchObject({ update: 1, deleted: 1, insert: 0 })
    const [after] = await db.select().from(files).where(eq(files.id, before!.id))
    expect(after!.storageKey).not.toBe(before!.storageKey)
    expect(after!.width).toBe(7)
    expect(existsSync(path.join(storage, ...before!.storageKey.split('/')))).toBe(false)
    expect(sha256(await readFile(path.join(storage, ...after!.storageKey.split('/'))))).toBe(
      sha256(await readFile(path.join(work, 'uploads', 'quote-attachments', 'lista.png'))),
    )
    expect(await db.select().from(files).where(eq(files.legacySource, 'customer-files'))).toHaveLength(0)
    expect(result.checks.filter((check) => !check.ok)).toEqual([])
  })

  it('produsele pe care adminul le-ar refuza la următoarea salvare apar ca avertismente', async () => {
    data.products.push({
      id: 9,
      title: 'Vopsea',
      slug: 'vopsea',
      kind: 'standard',
      category: 1,
      saleMode: 'price',
      availability: 'on_order',
      _status: 'draft',
      ...stamps(T1, T2),
    })
    const result = await run(['--only=products'])
    const reasons = result.problems.list.filter((problem) => problem.level === 'warning' && problem.id === null).map((problem) => problem.reason)
    expect(reasons).toEqual([
      expect.stringContaining('1 produse au „Preț afișat” fără preț'),
      expect.stringContaining('1 produse au „Preț afișat” fără unitate'),
      expect.stringContaining('1 produse sunt „La comandă” fără numărul de zile'),
    ])
  })

  it('fiecare rulare care scrie se notează; „încheiată” doar fără erori', async () => {
    const runs = await db.select().from(legacyCopyRuns).orderBy(legacyCopyRuns.id)
    expect(runs.length).toBe(12)
    expect(runs.filter((row) => row.finishedAt === null).length).toBe(2)
  })
})
