import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import path from 'node:path'

import type { Db } from '@mateka/db'
import { files, productImages, products } from '@mateka/db/schema'
import { and, asc, eq } from 'drizzle-orm'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import {
  addProductImage,
  convertImage,
  getPublicImage,
  IMAGE_TOO_BIG,
  moveProductImage,
  NOT_AN_IMAGE,
  removeProductImage,
  updateImageAlt,
  webpName,
} from '../src/services/images'
import { createProduct, deleteProduct, PRODUCT_CONFLICT } from '../src/services/products'
import { MAX_FILE_BYTES } from '../src/storage'
import { contextFor, createTestUser, testDb } from './helpers'
import { auditRows, jpegWithOrientation, pngImage, productForm, tempStorage } from './products-fixtures'

let db: Db
let depozit: Actor
let vanzari: Actor
let storage: Awaited<ReturnType<typeof tempStorage>>

const newProduct = async () => {
  const result = await createProduct(contextFor(db, depozit), productForm())
  if (!result.ok) throw new Error('n-a mers adăugarea')
  return result.data
}

const versionOf = async (id: number) =>
  (await db.select({ version: products.version }).from(products).where(eq(products.id, id)))[0]!.version

const gallery = async (productId: number) =>
  (
    await db
      .select({ fileId: productImages.fileId })
      .from(productImages)
      .where(and(eq(productImages.productId, productId), eq(productImages.placement, 'gallery')))
      .orderBy(asc(productImages.position))
  ).map((row) => row.fileId)

const upload = async (productId: number, bytes: Uint8Array, name = 'poza.jpg', placement = 'gallery') => {
  const result = await addProductImage(
    contextFor(db, depozit),
    { productId, version: await versionOf(productId), placement, bytes, originalName: name },
    { root: storage.root },
  )
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  storage = await tempStorage()
})

afterAll(async () => {
  await storage.remove()
  await db.$client.end()
})

describe('ce se poate încărca', () => {
  it('refuză fișierele goale, prea mari, PDF-urile și ce nu e poză', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.7 ceva')
    const text = new TextEncoder().encode('nu sunt o poză')
    const big = new Uint8Array(MAX_FILE_BYTES + 1)
    big.set(await pngImage(10, 10))
    for (const [bytes, message] of [
      [new Uint8Array(0), 'Fișierul e gol. Alege altă poză.'],
      [big, IMAGE_TOO_BIG],
      [pdf, NOT_AN_IMAGE],
      [text, NOT_AN_IMAGE],
    ] as const) {
      const result = await convertImage(bytes)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error).toEqual({ code: 'invalid', message, fields: { file: message } })
    }
  })

  it('o poză stricată (început de PNG, restul nimic) dă un mesaj, nu o eroare', async () => {
    const broken = (await pngImage(50, 50)).subarray(0, 40)
    const result = await convertImage(broken)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.message).toMatch(/N-am putut citi poza/)
  })

  it('micșorează la cel mult 2000 px, nu mărește pozele mici, face WebP', async () => {
    const big = await convertImage(await pngImage(3000, 1500))
    expect(big.ok && { width: big.data.width, height: big.data.height }).toEqual({ width: 2000, height: 1000 })
    if (big.ok) expect((await sharp(big.data.bytes).metadata()).format).toBe('webp')
    const small = await convertImage(await pngImage(400, 300))
    expect(small.ok && [small.data.width, small.data.height]).toEqual([400, 300])
  })

  it('primește și GIF, AVIF (din mesaj), le face tot WebP', async () => {
    const base = sharp({ create: { width: 120, height: 80, channels: 3, background: '#2b2824' } })
    for (const bytes of [await base.clone().gif().toBuffer(), await base.clone().avif().toBuffer()]) {
      const result = await convertImage(bytes)
      expect(result.ok && [result.data.width, result.data.height]).toEqual([120, 80])
      if (result.ok) expect((await sharp(result.data.bytes).metadata()).format).toBe('webp')
    }
  })

  it('întoarce poza după EXIF (telefon ținut vertical)', async () => {
    const result = await convertImage(await jpegWithOrientation(300, 200, 6))
    expect(result.ok && [result.data.width, result.data.height]).toEqual([200, 300])
  })

  it('numele primește extensia nouă', () => {
    expect(webpName('IMG_0001.JPG')).toBe('IMG_0001.webp')
    expect(webpName('../../etc/passwd')).toBe('passwd.webp')
    expect(webpName('C:\\poze\\gard.final.jpeg')).toBe('gard.final.webp')
    expect(webpName('')).toBe('poza.webp')
  })
})

describe('pozele unui produs', () => {
  it('adaugă: fișier public pe disc, rând în files cu mărimile, versiune nouă, istoric', async () => {
    const product = await newProduct()
    const before = await storage.files()
    const added = await upload(product.id, await pngImage(2400, 1200), 'gard.png')
    expect(added.version).toBe(2)

    const [file] = await db.select().from(files).where(eq(files.id, added.fileId))
    expect(file).toMatchObject({
      visibility: 'public',
      mimeType: 'image/webp',
      width: 2000,
      height: 1000,
      originalName: 'gard.webp',
      // Gol la încărcare: site-ul folosește numele produsului (și după o redenumire).
      alt: null,
      uploadedById: depozit.id,
    })
    expect(file!.storageKey).toMatch(/^public\/[0-9a-f]{2}\/[0-9a-f]{32}\.webp$/)
    expect(existsSync(path.join(storage.root, ...file!.storageKey.split('/')))).toBe(true)
    expect((await storage.files()).length).toBe(before.length + 1)
    expect((await auditRows(db, 'product', product.id)).at(-1)!.summary).toBe('A adăugat o poză.')

    const below = await upload(product.id, await pngImage(100, 100), 'culori.png', 'description')
    expect(below.version).toBe(3)
    expect((await auditRows(db, 'product', product.id)).at(-1)!.summary).toBe('A adăugat o poză sub descriere.')
  })

  it('versiunea veche: conflict, iar pe disc nu rămâne nimic', async () => {
    const product = await newProduct()
    const before = await storage.files()
    const result = await addProductImage(
      contextFor(db, depozit),
      { productId: product.id, version: 7, placement: 'gallery', bytes: await pngImage(10, 10), originalName: 'x.png' },
      { root: storage.root },
    )
    expect(result).toEqual({ ok: false, error: { code: 'conflict', message: PRODUCT_CONFLICT } })
    expect(await storage.files()).toEqual(before)
  })

  it('dacă tranzacția cade, fișierul scris pe disc se șterge', async () => {
    const product = await newProduct()
    const before = await storage.files()
    const ghost: Actor = { ...depozit, id: `nu-exista-${randomUUID()}` }
    await expect(
      addProductImage(
        contextFor(db, ghost),
        { productId: product.id, version: 1, placement: 'gallery', bytes: await pngImage(20, 20), originalName: 'x.png' },
        { root: storage.root },
      ),
    ).rejects.toThrow()
    expect(await storage.files()).toEqual(before)
    expect(await gallery(product.id)).toEqual([])
  })

  it('fără drept: forbidden, iar pe disc nu se scrie nimic', async () => {
    const product = await newProduct()
    const before = await storage.files()
    const ctx = contextFor(db, vanzari)
    const input = { productId: product.id, version: 1, placement: 'gallery', fileId: 1 }
    for (const result of [
      await addProductImage(ctx, { ...input, bytes: await pngImage(10, 10), originalName: 'x.png' }, { root: storage.root }),
      await moveProductImage(ctx, { ...input, to: 'up' }),
      await removeProductImage(ctx, input, { root: storage.root }),
      await updateImageAlt(ctx, { ...input, alt: 'x' }),
    ]) {
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
    expect(await storage.files()).toEqual(before)
  })

  it('ordinea: sus, jos, pe primul loc; la margine nu se schimbă nimic', async () => {
    const product = await newProduct()
    const a = await upload(product.id, await pngImage(10, 10))
    const b = await upload(product.id, await pngImage(11, 11))
    const c = await upload(product.id, await pngImage(12, 12))
    expect(await gallery(product.id)).toEqual([a.fileId, b.fileId, c.fileId])
    const ctx = contextFor(db, depozit)
    const move = async (fileId: number, to: string) =>
      moveProductImage(ctx, { productId: product.id, version: await versionOf(product.id), placement: 'gallery', fileId, to })

    expect((await move(c.fileId, 'first')).ok).toBe(true)
    expect(await gallery(product.id)).toEqual([c.fileId, a.fileId, b.fileId])
    expect((await auditRows(db, 'product', product.id)).at(-1)!.summary).toBe('A ales altă poză principală.')
    expect((await move(c.fileId, 'down')).ok).toBe(true)
    expect(await gallery(product.id)).toEqual([a.fileId, c.fileId, b.fileId])

    const version = await versionOf(product.id)
    const top = await move(a.fileId, 'up')
    expect(top).toEqual({ ok: true, data: { version } })

    const stale = await moveProductImage(ctx, { productId: product.id, version: 1, placement: 'gallery', fileId: a.fileId, to: 'down' })
    expect(stale.ok).toBe(false)
    if (!stale.ok) expect(stale.error.code).toBe('conflict')
  })

  it('scoate o poză: fișierul pleacă (și de pe disc) doar dacă nu-l mai folosește nimeni', async () => {
    const product = await newProduct()
    const other = await newProduct()
    const shared = await upload(product.id, await pngImage(30, 30))
    const own = await upload(product.id, await pngImage(31, 31))
    // Aceeași poză și la alt produs (așa vin 24 de poze din Payload).
    await db.insert(productImages).values({ productId: other.id, fileId: shared.fileId, placement: 'gallery', position: 0 })
    const keyOf = async (id: number) => (await db.select().from(files).where(eq(files.id, id)))[0]?.storageKey
    const ownKey = (await keyOf(own.fileId))!
    const sharedKey = (await keyOf(shared.fileId))!

    const ctx = contextFor(db, depozit)
    const removeOwn = await removeProductImage(
      ctx,
      { productId: product.id, version: await versionOf(product.id), placement: 'gallery', fileId: own.fileId },
      { root: storage.root },
    )
    expect(removeOwn).toMatchObject({ ok: true, data: { fileDeleted: true } })
    expect(await keyOf(own.fileId)).toBeUndefined()
    expect(existsSync(path.join(storage.root, ...ownKey.split('/')))).toBe(false)

    const removeShared = await removeProductImage(
      ctx,
      { productId: product.id, version: await versionOf(product.id), placement: 'gallery', fileId: shared.fileId },
      { root: storage.root },
    )
    expect(removeShared).toMatchObject({ ok: true, data: { fileDeleted: false } })
    expect(await keyOf(shared.fileId)).toBe(sharedKey)
    expect(existsSync(path.join(storage.root, ...sharedKey.split('/')))).toBe(true)
    expect(await gallery(product.id)).toEqual([])
    expect(await gallery(other.id)).toEqual([shared.fileId])

    const again = await removeProductImage(
      ctx,
      { productId: product.id, version: await versionOf(product.id), placement: 'gallery', fileId: shared.fileId },
      { root: storage.root },
    )
    expect(again.ok).toBe(false)
    if (!again.ok) expect(again.error.code).toBe('not_found')
  })

  it('ștergerea produsului șterge și pozele lui nefolosite în altă parte', async () => {
    const product = await newProduct()
    const added = await upload(product.id, await pngImage(40, 40))
    const [file] = await db.select().from(files).where(eq(files.id, added.fileId))
    const result = await deleteProduct(
      contextFor(db, depozit),
      { id: product.id, version: await versionOf(product.id) },
      { root: storage.root },
    )
    expect(result.ok).toBe(true)
    expect(await db.select().from(files).where(eq(files.id, added.fileId))).toHaveLength(0)
    expect(existsSync(path.join(storage.root, ...file!.storageKey.split('/')))).toBe(false)
  })

  it('textul pozei: se salvează, crește versiunea; prea lung e refuzat', async () => {
    const product = await newProduct()
    const added = await upload(product.id, await pngImage(10, 10))
    const ctx = contextFor(db, depozit)
    const result = await updateImageAlt(ctx, { productId: product.id, version: added.version, fileId: added.fileId, alt: '  Gard din lemn  ' })
    expect(result).toEqual({ ok: true, data: { version: added.version + 1 } })
    expect((await db.select().from(files).where(eq(files.id, added.fileId)))[0]!.alt).toBe('Gard din lemn')
    const tooLong = await updateImageAlt(ctx, { productId: product.id, version: added.version + 1, fileId: added.fileId, alt: 'x'.repeat(301) })
    expect(tooLong.ok).toBe(false)
    if (!tooLong.ok) expect(tooLong.error.fields?.alt).toMatch(/prea lung/)
  })
})

describe('servirea în admin', () => {
  it('orice coleg activ vede pozele publice; nimeni nu vede așa fișierele private', async () => {
    const product = await newProduct()
    const added = await upload(product.id, await pngImage(10, 10))
    const seen = await getPublicImage(contextFor(db, vanzari), added.fileId)
    expect(seen.ok && seen.data.mimeType).toBe('image/webp')
    expect((await getPublicImage(contextFor(db, null), added.fileId)).ok).toBe(false)
    expect((await getPublicImage(contextFor(db, { ...vanzari, active: false }), added.fileId)).ok).toBe(false)

    const [secret] = await db
      .insert(files)
      .values({
        visibility: 'private',
        storageKey: `private/aa/${randomUUID().replace(/-/g, '')}.pdf`,
        originalName: 'contract.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 10,
      })
      .returning({ id: files.id })
    const hidden = await getPublicImage(contextFor(db, depozit), secret!.id)
    expect(hidden.ok).toBe(false)
    if (!hidden.ok) expect(hidden.error.code).toBe('not_found')
    for (const id of ['abc', -1, '99999999999']) expect((await getPublicImage(contextFor(db, depozit), id)).ok).toBe(false)
  })
})
