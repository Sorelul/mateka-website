/**
 * Păstrarea datelor: clienții fără nicio activitate de 3 ani pleacă cu tot ce au (cereri, telefoane,
 * emailuri, note, fișierele cererilor, istoric); orice activitate (schimbare, ofertă, pas, notă, fișier) îi
 * ține; cei cu fișiere (contracte, facturi) rămân și se numără; cererile fără client pleacă la 3 ani după
 * activitatea lor; istoricul lucrurilor șterse de mână pleacă la 30 de zile; amprenta IP se golește la
 * 30 de zile (fără versiune nouă), coada își pierde lucrările terminate, mișcările de stoc rămân. Folderul
 * fișierelor trebuie să existe; un fișier rămas pe disc se numără. Proba (`dryRun`) numără exact cât
 * șterge rularea adevărată.
 *
 * Baza de test e comună tuturor fișierelor: verificăm rândurile scrise aici, nu totalurile.
 */
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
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
  outbox,
  productImages,
  quoteOfferSends,
  quoteRequestFiles,
  quoteRequestItems,
  quoteRequestNotes,
  quoteRequests,
  stockMovements,
} from '@mateka/db/schema'
import type { AuditEntity } from '@mateka/db/values'
import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { OUTBOX_MAX_ATTEMPTS } from '../src/outbox'
import { retentionCutoffs, runRetention, type RetentionReport } from '../src/retention'
import { saveFile, storagePath } from '../src/storage'
import { createTestUser, testDb, unique } from './helpers'
import { insertProduct, PNG, tempStorage } from './requests-fixtures'

const NOW = new Date('2026-11-30T03:00:00Z')
const DAY = 24 * 60 * 60_000
const daysAgo = (days: number) => new Date(NOW.getTime() - days * DAY)
/** Mai vechi de 3 ani. */
const OLD = new Date('2021-06-01T08:00:00Z')
/** În ultimii 3 ani. */
const RECENT = daysAgo(100)

let db: Db
let storage: Awaited<ReturnType<typeof tempStorage>>
let staffId: string
let productId: number

// ——— Ce scriem în bază ———

const insertCustomer = async (createdAt: Date, updatedAt: Date = createdAt) => {
  const [row] = await db
    .insert(customers)
    .values({ name: unique('Client păstrare'), createdAt, updatedAt })
    .returning({ id: customers.id })
  return row!.id
}

let phoneCounter = 0
const addContacts = async (customerId: number) => {
  phoneCounter += 1
  const tail = String(900000 + phoneCounter)
  await db.insert(customerPhones).values({ customerId, number: `0700 ${tail.slice(0, 3)} ${tail.slice(3)}`, normalized: `40700${tail}` })
  await db.insert(customerEmails).values({ customerId, email: `pastrare${tail}@example.com`, normalized: `pastrare${tail}@example.com` })
}

const addCustomerNote = (customerId: number, createdAt: Date) =>
  db.insert(customerNotes).values({ customerId, authorId: staffId, text: 'Livrare doar dimineața.', createdAt })

const insertRequest = async (customerId: number | null, createdAt: Date, extra: Partial<typeof quoteRequests.$inferInsert> = {}) => {
  const [row] = await db
    .insert(quoteRequests)
    .values({
      name: 'Client păstrare',
      phone: '0700 999 999',
      customerId,
      createdAt,
      updatedAt: createdAt,
      stageChangedAt: createdAt,
      ...extra,
    })
    .returning({ id: quoteRequests.id })
  return row!.id
}

const addRequestNote = (requestId: number, createdAt: Date) =>
  db.insert(quoteRequestNotes).values({ requestId, authorId: staffId, text: 'A sunat de două ori.', createdAt })

/** Un fișier privat, pe disc (în folderul testului) și în `files`. */
const storeFile = async (createdAt: Date = OLD) => {
  const saved = await saveFile({ visibility: 'private', bytes: PNG, mimeType: 'image/png' }, storage.root)
  if (!saved.ok) throw new Error(saved.error.message)
  const [row] = await db
    .insert(files)
    .values({
      visibility: 'private',
      storageKey: saved.data.storageKey,
      originalName: 'lista.png',
      mimeType: 'image/png',
      sizeBytes: PNG.byteLength,
      createdAt,
    })
    .returning({ id: files.id, storageKey: files.storageKey })
  return row!
}

const onDisk = (storageKey: string) => existsSync(storagePath(storageKey, storage.root))

const audit = async (entity: AuditEntity, entityId: number, at: Date = NOW) => {
  await db.insert(auditLog).values({ entity, entityId: String(entityId), action: 'update', summary: 'Probă.', at })
}

const auditCount = async (entity: AuditEntity, entityId: number) =>
  (await db.select().from(auditLog).where(and(eq(auditLog.entity, entity), eq(auditLog.entityId, String(entityId))))).length

const exists = async (table: typeof customers | typeof quoteRequests | typeof files, id: number) =>
  (await db.select({ id: table.id }).from(table).where(eq(table.id, id))).length === 1

// ——— Datele de probă ———

const seed = {} as {
  oldCustomer: number
  oldRequest: number
  oldOfferRequest: number
  requestFile: { id: number; storageKey: string }
  sharedFile: { id: number; storageKey: string }
  stockMovement: number
  activeCustomer: number
  activeOldRequest: number
  activeNewRequest: number
  /** Clienți vechi pe care îi ține câte o singură activitate recentă (cheia = sursa). */
  keptBy: Record<string, number>
  oldFilesCustomer: number
  oldFilesCustomerFile: { id: number; storageKey: string }
  oldFilesCustomerRequest: number
  newCustomer: number
  justInsideCustomer: number
  justOutsideCustomer: number
  oldUnlinked: number
  unlinkedFile: { id: number; storageKey: string }
  newUnlinked: number
  unlinkedKeptBy: Record<string, number>
  oldIpRequest: number
  newIpRequest: number
  outboxSentOld: number
  outboxSentNew: number
  outboxGaveUpOld: number
  outboxPendingOld: number
  /** Istoricul lucrurilor șterse de mână. */
  goneCustomerOld: number
  goneRequestOld: number
  goneCustomerRecent: number
  liveCustomerOldHistory: number
}

const cutoff = retentionCutoffs(NOW).customers

/** Un client care nu mai există (șters „de mână”), cu rândurile lui din istoric la momentele date. */
const goneCustomerWithHistory = async (moments: Date[]) => {
  const id = await insertCustomer(NOW)
  await db.delete(customers).where(eq(customers.id, id))
  for (const at of moments) await audit('customer', id, at)
  return id
}

beforeAll(async () => {
  db = testDb()
  storage = await tempStorage('mateka-pastrare-')
  staffId = (await createTestUser(db, { role: 'admin' })).id
  productId = (await insertProduct(db)).id

  // Un client care n-a mai făcut nimic din 2023: pleacă, cu tot ce are.
  seed.oldCustomer = await insertCustomer(new Date('2022-03-01T10:00:00Z'))
  await addContacts(seed.oldCustomer)
  await addCustomerNote(seed.oldCustomer, new Date('2022-03-02T10:00:00Z'))
  // Cu amprentă IP: pleacă oricum cu cererea, deci nu intră și la „amprente golite”.
  seed.oldRequest = await insertRequest(seed.oldCustomer, new Date('2022-06-01T08:00:00Z'), { ipHash: 'amprenta-2022' })
  seed.oldOfferRequest = await insertRequest(seed.oldCustomer, new Date('2023-02-10T08:00:00Z'), {
    offerSentAt: new Date('2023-02-11T08:00:00Z'),
  })
  await db.insert(quoteRequestItems).values({ requestId: seed.oldRequest, kind: 'product', productId, label: 'Produs', quantity: 2 })
  await addRequestNote(seed.oldRequest, new Date('2022-06-02T08:00:00Z'))
  await db.insert(quoteOfferSends).values({
    requestId: seed.oldOfferRequest,
    sentAt: new Date('2023-02-11T08:00:00Z'),
    sentVia: 'email',
    recipient: 'client@example.com',
    totalBani: 1000,
    content: {} as typeof quoteOfferSends.$inferInsert.content,
  })
  seed.requestFile = await storeFile()
  await db.insert(quoteRequestFiles).values({ requestId: seed.oldRequest, fileId: seed.requestFile.id })
  // Un fișier legat și de un produs: legătura cu cererea pleacă, fișierul rămâne.
  seed.sharedFile = await storeFile()
  await db.insert(quoteRequestFiles).values({ requestId: seed.oldRequest, fileId: seed.sharedFile.id })
  await db.insert(productImages).values({ productId, fileId: seed.sharedFile.id, placement: 'gallery', position: 0 })
  const [movement] = await db
    .insert(stockMovements)
    .values({ productId, kind: 'iesire', quantity: -2, requestId: seed.oldRequest, createdById: staffId })
    .returning({ id: stockMovements.id })
  seed.stockMovement = movement!.id
  await audit('customer', seed.oldCustomer)
  await audit('quote_request', seed.oldRequest)

  // Un client vechi care a revenit luna trecută: rămâne, cu tot cu cererea din 2021.
  seed.activeCustomer = await insertCustomer(new Date('2021-01-05T10:00:00Z'))
  await addContacts(seed.activeCustomer)
  seed.activeOldRequest = await insertRequest(seed.activeCustomer, new Date('2021-05-01T08:00:00Z'))
  seed.activeNewRequest = await insertRequest(seed.activeCustomer, daysAgo(40))
  await audit('customer', seed.activeCustomer)
  await audit('quote_request', seed.activeOldRequest)

  // Clienți din 2021 ținuți de câte o singură activitate recentă.
  seed.keptBy = {}
  seed.keptBy.updatedAt = await insertCustomer(OLD, RECENT)
  seed.keptBy.customerNote = await insertCustomer(OLD)
  await addCustomerNote(seed.keptBy.customerNote, RECENT)
  seed.keptBy.customerFile = await insertCustomer(OLD)
  await db.insert(customerFiles).values({ customerId: seed.keptBy.customerFile, fileId: (await storeFile(RECENT)).id })
  for (const [source, extra] of [
    ['requestUpdatedAt', { updatedAt: RECENT }],
    ['requestOfferSentAt', { offerSentAt: RECENT }],
    ['requestStageChangedAt', { stageChangedAt: RECENT }],
  ] as const) {
    seed.keptBy[source] = await insertCustomer(OLD)
    await insertRequest(seed.keptBy[source]!, OLD, extra)
  }
  seed.keptBy.requestNote = await insertCustomer(OLD)
  await addRequestNote(await insertRequest(seed.keptBy.requestNote, OLD), RECENT)
  seed.keptBy.requestFile = await insertCustomer(OLD)
  const requestWithNewFile = await insertRequest(seed.keptBy.requestFile, OLD)
  await db.insert(quoteRequestFiles).values({ requestId: requestWithNewFile, fileId: (await storeFile(RECENT)).id })

  // Un client fără activitate din 2021, dar cu un contract: rămâne, cu cererea lui, și se numără.
  seed.oldFilesCustomer = await insertCustomer(OLD)
  seed.oldFilesCustomerFile = await storeFile(OLD)
  await db.insert(customerFiles).values({ customerId: seed.oldFilesCustomer, fileId: seed.oldFilesCustomerFile.id, title: 'Contract 2021' })
  seed.oldFilesCustomerRequest = await insertRequest(seed.oldFilesCustomer, OLD)

  // Clienți fără cereri: unul nou, unul la o zi după termen (rămâne), unul la o zi înainte (pleacă).
  seed.newCustomer = await insertCustomer(new Date('2025-09-01T10:00:00Z'))
  seed.justInsideCustomer = await insertCustomer(new Date(cutoff.getTime() + DAY))
  seed.justOutsideCustomer = await insertCustomer(new Date(cutoff.getTime() - DAY))

  // Cereri fără client: cea din 2023 pleacă (cu fișierul ei), cea din 2025 rămâne, la fel cele vechi cu activitate.
  seed.oldUnlinked = await insertRequest(null, new Date('2023-01-15T08:00:00Z'), { customerReview: 'Fără telefon valid' })
  seed.unlinkedFile = await storeFile()
  await db.insert(quoteRequestFiles).values({ requestId: seed.oldUnlinked, fileId: seed.unlinkedFile.id })
  await audit('quote_request', seed.oldUnlinked)
  seed.newUnlinked = await insertRequest(null, new Date('2025-01-15T08:00:00Z'))
  seed.unlinkedKeptBy = {
    updatedAt: await insertRequest(null, OLD, { updatedAt: RECENT }),
    offerSentAt: await insertRequest(null, OLD, { offerSentAt: RECENT }),
    stageChangedAt: await insertRequest(null, OLD, { stageChangedAt: RECENT }),
    note: await insertRequest(null, OLD),
    file: await insertRequest(null, OLD),
  }
  await addRequestNote(seed.unlinkedKeptBy.note!, RECENT)
  await db.insert(quoteRequestFiles).values({ requestId: seed.unlinkedKeptBy.file!, fileId: (await storeFile(RECENT)).id })

  // Amprenta IP: la 40 de zile se golește, la 10 rămâne.
  seed.oldIpRequest = await insertRequest(seed.activeCustomer, daysAgo(40), { ipHash: 'amprenta-veche', version: 3 })
  seed.newIpRequest = await insertRequest(seed.activeCustomer, daysAgo(10), { ipHash: 'amprenta-noua' })

  // Coada: terminate de 40 de zile pleacă; trimisă acum 10 zile și încă de făcut rămân.
  const job = (values: Partial<typeof outbox.$inferInsert>) =>
    db
      .insert(outbox)
      .values({ kind: 'revalidate', payload: { paths: ['/'], tags: [] }, ...values })
      .returning({ id: outbox.id })
      .then((rows) => rows[0]!.id)
  seed.outboxSentOld = await job({ createdAt: daysAgo(41), doneAt: daysAgo(40) })
  seed.outboxSentNew = await job({ createdAt: daysAgo(11), doneAt: daysAgo(10) })
  seed.outboxGaveUpOld = await job({ createdAt: daysAgo(40), attempts: OUTBOX_MAX_ATTEMPTS, lastError: 'Renunțat.' })
  seed.outboxPendingOld = await job({ createdAt: daysAgo(40), attempts: 2 })

  // Istoricul lucrurilor șterse de mână: pleacă tot doar când și ultimul rând are peste 30 de zile.
  seed.goneCustomerOld = await goneCustomerWithHistory([daysAgo(200), daysAgo(40)])
  seed.goneCustomerRecent = await goneCustomerWithHistory([daysAgo(200), daysAgo(10)])
  const goneRequest = await insertRequest(null, NOW)
  await db.delete(quoteRequests).where(eq(quoteRequests.id, goneRequest))
  await audit('quote_request', goneRequest, daysAgo(31))
  seed.goneRequestOld = goneRequest
  // Un client care există, cu istoric vechi: istoricul rămâne.
  seed.liveCustomerOldHistory = await insertCustomer(NOW)
  await audit('customer', seed.liveCustomerOldHistory, daysAgo(400))
})

afterAll(async () => {
  await db.$client.end()
  await storage.remove()
})

describe('termenele', () => {
  it('3 ani calendaristici pentru clienți; 30 de zile pentru amprenta IP, coadă și istoricul celor șterși', () => {
    expect(retentionCutoffs(NOW)).toEqual({
      customers: new Date('2023-11-30T03:00:00Z'),
      ipHash: new Date('2026-10-31T03:00:00Z'),
      outbox: new Date('2026-10-31T03:00:00Z'),
      deletedHistory: new Date('2026-10-31T03:00:00Z'),
    })
  })
})

describe('folderul fișierelor', () => {
  it('lipsă sau fișier în loc de folder: nu pornește, nici proba', async () => {
    const missing = path.join(storage.root, 'nu-exista')
    const notADir = path.join(storage.root, 'un-fisier.txt')
    await writeFile(notADir, 'x')
    for (const root of [missing, notADir]) {
      for (const dryRun of [true, false]) {
        await expect(runRetention(db, { now: NOW, storageRoot: root, dryRun })).rejects.toThrow(/STORAGE_DIR nu există sau nu e un folder/)
      }
    }
    // Nimic șters.
    expect(await exists(customers, seed.oldCustomer)).toBe(true)
  })
})

describe('proba și rularea', () => {
  let dry: RetentionReport
  let real: RetentionReport

  it('proba nu schimbă nimic, rularea șterge exact cât a numărat proba', async () => {
    dry = await runRetention(db, { now: NOW, storageRoot: storage.root, dryRun: true })
    // Nimic șters, nimic golit.
    expect(await exists(customers, seed.oldCustomer)).toBe(true)
    expect(await exists(quoteRequests, seed.oldUnlinked)).toBe(true)
    expect(onDisk(seed.requestFile.storageKey)).toBe(true)
    expect((await db.select().from(quoteRequests).where(eq(quoteRequests.id, seed.oldIpRequest)))[0]!.ipHash).toBe('amprenta-veche')
    expect(await db.select().from(outbox).where(eq(outbox.id, seed.outboxSentOld))).toHaveLength(1)
    expect(await auditCount('customer', seed.goneCustomerOld)).toBe(2)

    // Tranșe mici, ca să treacă prin mai multe tranzacții.
    real = await runRetention(db, { now: NOW, storageRoot: storage.root, batchSize: 2 })
    expect(real).toEqual({ ...dry, filesLeftOnDisk: 0 })
    expect(real.customers).toBeGreaterThanOrEqual(2)
    expect(real.customersKeptForFiles).toBeGreaterThanOrEqual(1)
    expect(real.customerRequests).toBeGreaterThanOrEqual(2)
    expect(real.unlinkedRequests).toBeGreaterThanOrEqual(1)
    expect(real.files).toBeGreaterThanOrEqual(2)
    expect(real.auditRows).toBeGreaterThanOrEqual(3)
    expect(real.deletedHistoryRows).toBeGreaterThanOrEqual(3)
    expect(real.outboxRows).toBeGreaterThanOrEqual(2)
    expect(real.ipHashesCleared).toBeGreaterThanOrEqual(1)
  })

  it('clientul fără activitate de 3 ani pleacă cu cererile, contactele, notele, fișierele și istoricul lui', async () => {
    expect(await exists(customers, seed.oldCustomer)).toBe(false)
    for (const id of [seed.oldRequest, seed.oldOfferRequest]) expect(await exists(quoteRequests, id)).toBe(false)
    expect(await db.select().from(customerPhones).where(eq(customerPhones.customerId, seed.oldCustomer))).toHaveLength(0)
    expect(await db.select().from(customerEmails).where(eq(customerEmails.customerId, seed.oldCustomer))).toHaveLength(0)
    expect(await db.select().from(customerNotes).where(eq(customerNotes.customerId, seed.oldCustomer))).toHaveLength(0)
    expect(await db.select().from(quoteRequestItems).where(eq(quoteRequestItems.requestId, seed.oldRequest))).toHaveLength(0)
    expect(await db.select().from(quoteRequestNotes).where(eq(quoteRequestNotes.requestId, seed.oldRequest))).toHaveLength(0)
    expect(await db.select().from(quoteOfferSends).where(eq(quoteOfferSends.requestId, seed.oldOfferRequest))).toHaveLength(0)
    expect(await auditCount('customer', seed.oldCustomer)).toBe(0)
    expect(await auditCount('quote_request', seed.oldRequest)).toBe(0)

    // Fișierul cererii: din bază și de pe disc. Cel legat și de un produs rămâne.
    expect(await exists(files, seed.requestFile.id)).toBe(false)
    expect(onDisk(seed.requestFile.storageKey)).toBe(false)
    expect(await exists(files, seed.sharedFile.id)).toBe(true)
    expect(onDisk(seed.sharedFile.storageKey)).toBe(true)
    expect(await db.select().from(quoteRequestFiles).where(eq(quoteRequestFiles.fileId, seed.sharedFile.id))).toHaveLength(0)
  })

  it('mișcarea de stoc rămâne, fără cerere', async () => {
    const [movement] = await db.select().from(stockMovements).where(eq(stockMovements.id, seed.stockMovement))
    expect(movement).toMatchObject({ requestId: null, quantity: -2, productId })
  })

  it('clientul care a revenit rămâne cu toate cererile, și cu cea din 2021', async () => {
    expect(await exists(customers, seed.activeCustomer)).toBe(true)
    for (const id of [seed.activeOldRequest, seed.activeNewRequest]) expect(await exists(quoteRequests, id)).toBe(true)
    expect(await db.select().from(customerPhones).where(eq(customerPhones.customerId, seed.activeCustomer))).toHaveLength(1)
    expect(await auditCount('customer', seed.activeCustomer)).toBe(1)
    expect(await auditCount('quote_request', seed.activeOldRequest)).toBe(1)
  })

  it('orice activitate din ultimii 3 ani ține clientul: schimbare, notă, fișier, cerere schimbată, ofertă, pas, notiță, fișier la cerere', async () => {
    expect(Object.keys(seed.keptBy).sort()).toEqual(
      [
        'customerFile',
        'customerNote',
        'requestFile',
        'requestNote',
        'requestOfferSentAt',
        'requestStageChangedAt',
        'requestUpdatedAt',
        'updatedAt',
      ].sort(),
    )
    for (const [source, id] of Object.entries(seed.keptBy)) expect(await exists(customers, id), source).toBe(true)
    // Cererile lor rămân și ele.
    const requests = await db
      .select({ customerId: quoteRequests.customerId })
      .from(quoteRequests)
      .where(inArray(quoteRequests.customerId, Object.values(seed.keptBy)))
    expect(requests).toHaveLength(5)
  })

  it('clientul fără activitate, dar cu fișiere (contracte, facturi), rămâne cu tot ce are și se numără', async () => {
    expect(await exists(customers, seed.oldFilesCustomer)).toBe(true)
    expect(await exists(quoteRequests, seed.oldFilesCustomerRequest)).toBe(true)
    expect(await exists(files, seed.oldFilesCustomerFile.id)).toBe(true)
    expect(onDisk(seed.oldFilesCustomerFile.storageKey)).toBe(true)
  })

  it('clienții fără cereri: rămân cei mai noi de 3 ani, chiar la o zi după termen', async () => {
    expect(await exists(customers, seed.newCustomer)).toBe(true)
    expect(await exists(customers, seed.justInsideCustomer)).toBe(true)
    expect(await exists(customers, seed.justOutsideCustomer)).toBe(false)
  })

  it('cererile fără client: pleacă cele fără activitate de 3 ani, cu fișierul și istoricul lor; activitatea le ține', async () => {
    expect(await exists(quoteRequests, seed.oldUnlinked)).toBe(false)
    expect(await exists(files, seed.unlinkedFile.id)).toBe(false)
    expect(onDisk(seed.unlinkedFile.storageKey)).toBe(false)
    expect(await auditCount('quote_request', seed.oldUnlinked)).toBe(0)
    expect(await exists(quoteRequests, seed.newUnlinked)).toBe(true)
    for (const [source, id] of Object.entries(seed.unlinkedKeptBy)) expect(await exists(quoteRequests, id), source).toBe(true)
  })

  it('istoricul celor șterși de mână: pleacă tot când ultimul rând are peste 30 de zile; altfel rămâne întreg', async () => {
    expect(await auditCount('customer', seed.goneCustomerOld)).toBe(0)
    expect(await auditCount('quote_request', seed.goneRequestOld)).toBe(0)
    expect(await auditCount('customer', seed.goneCustomerRecent)).toBe(2)
    expect(await auditCount('customer', seed.liveCustomerOldHistory)).toBe(1)
  })

  it('amprenta IP se golește după 30 de zile, fără versiune nouă și fără să schimbe data modificării', async () => {
    const rows = await db
      .select({ id: quoteRequests.id, ipHash: quoteRequests.ipHash, version: quoteRequests.version, updatedAt: quoteRequests.updatedAt })
      .from(quoteRequests)
      .where(inArray(quoteRequests.id, [seed.oldIpRequest, seed.newIpRequest]))
    const byId = new Map(rows.map((row) => [row.id, row]))
    expect(byId.get(seed.oldIpRequest)).toEqual({ id: seed.oldIpRequest, ipHash: null, version: 3, updatedAt: daysAgo(40) })
    expect(byId.get(seed.newIpRequest)?.ipHash).toBe('amprenta-noua')
  })

  it('coada: pleacă doar lucrările terminate de peste 30 de zile', async () => {
    const left = new Set(
      (
        await db
          .select({ id: outbox.id })
          .from(outbox)
          .where(inArray(outbox.id, [seed.outboxSentOld, seed.outboxSentNew, seed.outboxGaveUpOld, seed.outboxPendingOld]))
      ).map((row) => row.id),
    )
    expect(left).toEqual(new Set([seed.outboxSentNew, seed.outboxPendingOld]))
  })

  it('a doua rulare nu mai găsește nimic de șters; clienții cu fișiere se numără din nou', async () => {
    const again = await runRetention(db, { now: NOW, storageRoot: storage.root })
    expect(again).toEqual({
      customers: 0,
      customersKeptForFiles: real.customersKeptForFiles,
      customerRequests: 0,
      unlinkedRequests: 0,
      files: 0,
      filesLeftOnDisk: 0,
      auditRows: 0,
      deletedHistoryRows: 0,
      outboxRows: 0,
      ipHashesCleared: 0,
    })
  })
})

describe('un fișier care nu se poate șterge de pe disc', () => {
  it('rândul pleacă, fișierul se numără, iar calea lui nu se scrie nicăieri', async () => {
    const requestId = await insertRequest(null, OLD)
    const file = await storeFile()
    await db.insert(quoteRequestFiles).values({ requestId, fileId: file.id })
    // În locul fișierului, un folder cu ceva în el: `rm` fără `recursive` nu-l poate șterge.
    const full = storagePath(file.storageKey, storage.root)
    const { rm } = await import('node:fs/promises')
    await rm(full)
    await mkdir(full)
    await writeFile(path.join(full, 'ceva'), 'x')

    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const report = await runRetention(db, { now: NOW, storageRoot: storage.root })
      expect(report).toMatchObject({ unlinkedRequests: 1, files: 1, filesLeftOnDisk: 1 })
      expect(await exists(files, file.id)).toBe(false)
      const printed = [...errors.mock.calls, ...log.mock.calls].flat().map(String).join('\n')
      expect(printed).not.toContain(file.storageKey)
    } finally {
      errors.mockRestore()
      log.mockRestore()
    }
  })
})

describe('o cerere care vine în timpul rulării', () => {
  it('clientul blocat de o cerere în curs de scriere se sare și rămâne', async () => {
    const customerId = await insertCustomer(new Date('2020-01-01T00:00:00Z'))
    // Altă tranzacție leagă chiar acum o cerere nouă de client (blocaj pe rândul lui, ca la linkCustomer).
    let release!: () => void
    const held = new Promise<void>((resolve) => (release = resolve))
    let locked!: () => void
    const isLocked = new Promise<void>((resolve) => (locked = resolve))
    const writer = db.transaction(async (tx) => {
      await tx.select({ id: customers.id }).from(customers).where(eq(customers.id, customerId)).for('update')
      locked()
      await held
      await tx.insert(quoteRequests).values({ name: 'Client păstrare', phone: '0700 999 998', customerId })
    })
    await isLocked
    const report = await runRetention(db, { now: NOW, storageRoot: storage.root })
    release()
    await writer
    expect(report.customers).toBe(0)
    expect(await exists(customers, customerId)).toBe(true)

    // La rularea următoare are o cerere nouă: rămâne.
    await runRetention(db, { now: NOW, storageRoot: storage.root })
    expect(await exists(customers, customerId)).toBe(true)
  })
})
