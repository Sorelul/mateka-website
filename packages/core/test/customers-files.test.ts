/**
 * Fișierele clienților și servirea fișierelor private: încărcare (disc întâi, apoi bază; fără fișiere
 * rămase pe disc când baza cade), scoatere și cine poate deschide ce (client → Clienți, cerere → Cereri).
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Db } from '@mateka/db'
import { customerFiles, files, quoteRequestFiles, quoteRequests } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import { createCustomer } from '../src/services/customers'
import { addCustomerFile, cleanFileName, openPrivateFile, removeCustomerFile } from '../src/services/customers-files'
import { saveFile, storagePath } from '../src/storage'
import { contextFor, createTestUser, testDb, unique } from './helpers'

let db: Db
let root: string
let admin: Actor
let vanzari: Actor
let vede: Actor
let depozit: Actor
let clientsOnly: Actor

const PDF = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n')
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
const EXE = Uint8Array.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00])

const pdf = (originalName = 'contract.pdf') => ({ bytes: PDF, mimeType: 'application/pdf', originalName })

/** Toate fișierele de pe disc din folderul de test. */
const filesOnDisk = async (): Promise<string[]> => {
  const found: string[] = []
  const walk = async (dir: string) => {
    if (!existsSync(dir)) return
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) await walk(full)
      else found.push(full)
    }
  }
  await walk(root)
  return found
}

const newCustomer = async () => {
  const result = await createCustomer(contextFor(db, admin), {
    name: unique('Client cu fișiere'),
    kind: 'person',
    company: '',
    cui: '',
    address: '',
    phones: [],
    emails: [],
    tags: '',
  })
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data.id
}

beforeAll(async () => {
  db = testDb()
  root = await mkdtemp(path.join(tmpdir(), 'mateka-clienti-fisiere-'))
  process.env.STORAGE_DIR = root
  admin = await createTestUser(db, { role: 'admin' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  vede = await createTestUser(db, { role: 'vede' })
  depozit = await createTestUser(db, { role: 'depozit' })
  clientsOnly = await createTestUser(db, { permissions: { clienti: { read: true, update: true } } })
})

afterAll(async () => {
  await db.$client.end()
  await rm(root, { recursive: true, force: true })
})

describe('încărcare', () => {
  it('scrie fișierul privat, rândul din `files`, legătura cu titlul și nota, și istoricul', async () => {
    const id = await newCustomer()
    const ctx = contextFor(db, vanzari)
    const result = await addCustomerFile(ctx, {
      customerId: id,
      title: ' Contract 2026 ',
      note: 'Semnat la depozit',
      file: pdf('C:\\Users\\ion\\Desktop\\contract.pdf'),
    })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const [file] = await db.select().from(files).where(eq(files.id, result.data.fileId))
    expect(file).toMatchObject({
      visibility: 'private',
      originalName: 'contract.pdf',
      mimeType: 'application/pdf',
      sizeBytes: PDF.byteLength,
      uploadedById: vanzari.id,
      createdAt: ctx.now,
    })
    expect(file!.storageKey).toMatch(/^private\/[0-9a-f]{2}\/[0-9a-f]{32}\.pdf$/)
    expect(existsSync(storagePath(file!.storageKey, root))).toBe(true)
    const [linkRow] = await db.select().from(customerFiles).where(eq(customerFiles.fileId, file!.id))
    expect(linkRow).toMatchObject({ customerId: id, title: 'Contract 2026', note: 'Semnat la depozit' })
  })

  it('fără drept „Modifică”, tip nepermis, client inexistent: nimic pe disc, nimic în bază', async () => {
    const id = await newCustomer()
    const before = (await filesOnDisk()).length
    const count = await db.$count(files)

    const forbidden = await addCustomerFile(contextFor(db, vede), { customerId: id, file: pdf() })
    expect(forbidden.ok).toBe(false)
    if (!forbidden.ok) expect(forbidden.error.code).toBe('forbidden')

    const badType = await addCustomerFile(contextFor(db, vanzari), {
      customerId: id,
      file: { bytes: EXE, mimeType: 'application/pdf', originalName: 'virus.pdf' },
    })
    expect(badType.ok).toBe(false)
    if (!badType.ok) expect(badType.error.fields?.file).toMatch(/^Se pot încărca/)

    const tooLongTitle = await addCustomerFile(contextFor(db, vanzari), { customerId: id, title: 'x'.repeat(121), file: pdf() })
    expect(tooLongTitle.ok).toBe(false)
    if (!tooLongTitle.ok) expect(tooLongTitle.error.fields?.title).toMatch(/Titlul e prea lung/)

    for (const customerId of [999_999, 'abc']) {
      const missing = await addCustomerFile(contextFor(db, vanzari), { customerId, file: pdf() })
      expect(missing.ok).toBe(false)
      if (!missing.ok) expect(missing.error.code).toBe('not_found')
    }

    expect((await filesOnDisk()).length).toBe(before)
    expect(await db.$count(files)).toBe(count)
  })

  it('dacă tranzacția cade, fișierul de pe disc se șterge', async () => {
    const id = await newCustomer()
    const before = (await filesOnDisk()).length
    // Un coleg care nu există în `users`: cheia `uploaded_by_id` oprește scrierea rândului.
    const ghost: Actor = { ...vanzari, id: `nu-exista-${randomUUID()}` }
    await expect(addCustomerFile(contextFor(db, ghost), { customerId: id, file: pdf() })).rejects.toThrow()
    expect((await filesOnDisk()).length).toBe(before)
  })

  it('numele fișierului: fără foldere și caractere de control', () => {
    expect(cleanFileName('../../etc/passwd')).toBe('passwd')
    expect(cleanFileName('C:\\poze\\listă.jpg')).toBe('listă.jpg')
    expect(cleanFileName('a\u0000b\nc.pdf')).toBe('abc.pdf')
    expect(cleanFileName('')).toBe('fisier')
  })
})

describe('scoatere', () => {
  it('cere „Șterge”; scoate legătura, rândul și fișierul de pe disc', async () => {
    const id = await newCustomer()
    const added = await addCustomerFile(contextFor(db, admin), { customerId: id, file: pdf() })
    if (!added.ok) throw new Error('n-a mers încărcarea')
    const [file] = await db.select().from(files).where(eq(files.id, added.data.fileId))

    const denied = await removeCustomerFile(contextFor(db, vanzari), { customerId: id, fileId: file!.id })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.error.code).toBe('forbidden')

    expect(await removeCustomerFile(contextFor(db, admin), { customerId: id, fileId: file!.id })).toEqual({
      ok: true,
      data: { fileId: file!.id },
    })
    expect(await db.select().from(files).where(eq(files.id, file!.id))).toHaveLength(0)
    expect(existsSync(storagePath(file!.storageKey, root))).toBe(false)

    const again = await removeCustomerFile(contextFor(db, admin), { customerId: id, fileId: file!.id })
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.error.code).toBe('not_found')
  })
})

describe('scoatere: fișier folosit și de o cerere', () => {
  it('scoate doar legătura cu clientul; rândul și fișierul de pe disc rămân pentru cerere', async () => {
    const id = await newCustomer()
    const added = await addCustomerFile(contextFor(db, admin), { customerId: id, file: pdf('lista.pdf') })
    if (!added.ok) throw new Error('n-a mers încărcarea')
    const [file] = await db.select().from(files).where(eq(files.id, added.data.fileId))
    const [request] = await db.insert(quoteRequests).values({ name: 'Cerere', phone: '0700000000' }).returning({ id: quoteRequests.id })
    await db.insert(quoteRequestFiles).values({ requestId: request!.id, fileId: file!.id })

    expect(await removeCustomerFile(contextFor(db, admin), { customerId: id, fileId: file!.id })).toEqual({
      ok: true,
      data: { fileId: file!.id },
    })
    expect(await db.select().from(customerFiles).where(eq(customerFiles.fileId, file!.id))).toHaveLength(0)
    expect(await db.select().from(files).where(eq(files.id, file!.id))).toHaveLength(1)
    expect(existsSync(storagePath(file!.storageKey, root))).toBe(true)
    // Acum e doar al cererii: îl deschide cine vede cererile, nu cine vede doar clienții.
    expect((await openPrivateFile(contextFor(db, depozit), file!.id)).ok).toBe(true)
    expect((await openPrivateFile(contextFor(db, clientsOnly), file!.id)).ok).toBe(false)
  })
})

describe('cine poate deschide un fișier privat', () => {
  it('al clientului: cu „Vede” la Clienți; al cererii: cu „Vede” la Cereri', async () => {
    const id = await newCustomer()
    const added = await addCustomerFile(contextFor(db, admin), { customerId: id, file: pdf() })
    if (!added.ok) throw new Error('n-a mers încărcarea')
    const customerFile = added.data.fileId

    const stored = await saveFile({ visibility: 'private', bytes: PNG, mimeType: 'image/png' })
    if (!stored.ok) throw new Error('n-a mers salvarea')
    const [requestFile] = await db
      .insert(files)
      .values({ visibility: 'private', storageKey: stored.data.storageKey, originalName: 'lista.png', mimeType: 'image/png', sizeBytes: PNG.byteLength })
      .returning({ id: files.id })
    const [request] = await db.insert(quoteRequests).values({ name: 'Cerere', phone: '0700000000' }).returning({ id: quoteRequests.id })
    await db.insert(quoteRequestFiles).values({ requestId: request!.id, fileId: requestFile!.id })

    const opens = async (actor: Actor | null, fileId: unknown) => (await openPrivateFile(contextFor(db, actor), fileId)).ok

    // Clientul: Vânzări, „Doar se uită”, doar-clienți da; Depozit (fără Clienți) nu.
    for (const actor of [vanzari, vede, clientsOnly, admin]) expect(await opens(actor, customerFile)).toBe(true)
    for (const actor of [depozit, null]) expect(await opens(actor, customerFile)).toBe(false)
    // Cererea: Depozit (vede cererile) da; doar-clienți nu.
    for (const actor of [vanzari, vede, depozit]) expect(await opens(actor, requestFile!.id)).toBe(true)
    for (const actor of [clientsOnly, null]) expect(await opens(actor, requestFile!.id)).toBe(false)

    const served = await openPrivateFile(contextFor(db, vede), customerFile)
    expect(served.ok && served.data).toMatchObject({ id: customerFile, originalName: 'contract.pdf', mimeType: 'application/pdf' })
    expect(served.ok && 'visibility' in served.data).toBe(false)
  })

  it('public, nelegat de nimic, inexistent sau id ciudat: not_found, chiar și pentru administrator', async () => {
    const [publicFile] = await db
      .insert(files)
      .values({ visibility: 'public', storageKey: `public/ab/${'a'.repeat(32)}.png`, originalName: 'poza.png', mimeType: 'image/png', sizeBytes: 10 })
      .returning({ id: files.id })
    const [loose] = await db
      .insert(files)
      .values({ visibility: 'private', storageKey: `private/ab/${'b'.repeat(32)}.pdf`, originalName: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 10 })
      .returning({ id: files.id })
    for (const id of [publicFile!.id, loose!.id, 999_999, 'abc', '../1', '99999999999', -5]) {
      const result = await openPrivateFile(contextFor(db, admin), id)
      expect(result.ok, String(id)).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('not_found')
    }
  })
})
