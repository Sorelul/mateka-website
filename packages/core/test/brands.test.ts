import type { Db } from '@mateka/db'
import { brands, files } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import {
  BRAND_CONFLICT,
  createBrand,
  deleteBrand,
  getBrand,
  listBrands,
  removeBrandLogo,
  setBrandLogo,
  updateBrand,
} from '../src/services/brands'
import { archiveProduct, createProduct, listProducts } from '../src/services/products'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { auditRows, pngImage, productForm, tempStorage } from './products-fixtures'

let db: Db
let depozit: Actor
let vede: Actor
let storage: Awaited<ReturnType<typeof tempStorage>>

const form = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Marcă'),
  slug: '',
  website: '',
  description: '',
  showOnHome: true,
  sortOrder: '0',
  ...overrides,
})

const create = async (overrides: Record<string, unknown> = {}) => {
  const result = await createBrand(contextFor(db, depozit), form(overrides))
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

const editForm = async (id: number, overrides: Record<string, unknown> = {}) => {
  const fetched = await getBrand(contextFor(db, depozit), id)
  if (!fetched.ok) throw new Error('lipsește')
  const b = fetched.data
  return {
    id,
    version: b.version,
    name: b.name,
    slug: b.slug,
    website: b.website ?? '',
    description: b.description ?? '',
    showOnHome: b.showOnHome,
    sortOrder: String(b.sortOrder),
    ...overrides,
  }
}

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  vede = await createTestUser(db, { role: 'vede' })
  storage = await tempStorage()
})

afterAll(async () => {
  await storage.remove()
  await db.$client.end()
})

describe('mărci', () => {
  it('un „-” singur la ordine e refuzat pe câmp (nu ajunge NaN în bază)', async () => {
    const result = await createBrand(contextFor(db, depozit), form({ sortOrder: '-' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.fields).toEqual({ sortOrder: 'Scrie un număr întreg, de exemplu 10.' })
  })

  it('„Doar se uită” vede lista, dar nu adaugă', async () => {
    const ctx = contextFor(db, vede)
    expect((await listBrands(ctx)).ok).toBe(true)
    const result = await createBrand(ctx, form())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.message).toMatch(/„Adaugă” la Categorii și mărci/)
  })

  it('adaugă cu site normalizat, schimbă cu versiunea văzută, istoric', async () => {
    const ctx = contextFor(db, depozit)
    const brand = await create({ website: 'www.bostik.ro', showOnHome: false })
    expect((await db.select().from(brands).where(eq(brands.id, brand.id)))[0]).toMatchObject({
      website: 'https://www.bostik.ro',
      showOnHome: false,
      version: 1,
    })
    const stale = await editForm(brand.id)
    expect(await updateBrand(ctx, { ...stale, sortOrder: '2' })).toEqual({ ok: true, data: { id: brand.id, version: 2 } })
    expect(await updateBrand(ctx, { ...stale, sortOrder: '3' })).toEqual({
      ok: false,
      error: { code: 'conflict', message: BRAND_CONFLICT },
    })
    expect((await auditRows(db, 'brand', brand.id)).map((row) => row.summary).at(-1)).toMatch(/: ordinea\.$/)
  })

  it('nu se șterge cât o folosește un produs (chiar scos din vânzare); redenumirea reface căutarea', async () => {
    const ctx = contextFor(db, depozit)
    const brand = await create()
    const product = await createProduct(ctx, productForm({ brandId: String(brand.id) }))
    if (!product.ok) throw new Error('n-a mers produsul')
    await archiveProduct(ctx, { id: product.data.id, version: 1 })

    const refused = await deleteBrand(ctx, { id: brand.id, version: 1 })
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(refused.error.code).toBe('conflict')
      expect(refused.error.message).toMatch(/Un produs are marca asta\. Schimbă-le întâi marca/)
    }

    const newName = unique('Ceresit')
    expect((await updateBrand(ctx, await editForm(brand.id, { name: newName }))).ok).toBe(true)
    const found = await listProducts(ctx, { search: newName, archived: true })
    expect(found.ok && found.data.items.map((item) => item.id)).toEqual([product.data.id])

    const unused = await create()
    expect((await deleteBrand(ctx, { id: unused.id, version: 1 })).ok).toBe(true)
    expect(await db.select().from(brands).where(eq(brands.id, unused.id))).toHaveLength(0)
  })

  it('sigla: pune, scoate; la ștergerea mărcii pleacă și sigla', async () => {
    const ctx = contextFor(db, depozit)
    const brand = await create()
    const logo = await setBrandLogo(
      ctx,
      { id: brand.id, version: 1, bytes: await pngImage(300, 100), originalName: 'logo.png' },
      { root: storage.root },
    )
    if (!logo.ok) throw new Error(JSON.stringify(logo.error))
    expect((await storage.files()).length).toBe(1)
    const deleted = await deleteBrand(ctx, { id: brand.id, version: logo.data.version }, { root: storage.root })
    expect(deleted.ok).toBe(true)
    expect(await db.select().from(files).where(eq(files.id, logo.data.fileId))).toHaveLength(0)
    expect(await storage.files()).toEqual([])

    const other = await create()
    const second = await setBrandLogo(
      ctx,
      { id: other.id, version: 1, bytes: await pngImage(30, 30), originalName: 'logo.png' },
      { root: storage.root },
    )
    if (!second.ok) throw new Error('n-a mers sigla')
    expect((await removeBrandLogo(ctx, { id: other.id, version: second.data.version }, { root: storage.root })).ok).toBe(true)
    expect(await storage.files()).toEqual([])
  })
})
