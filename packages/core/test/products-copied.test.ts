/**
 * Produsele așa cum vin din copierea din Payload (scrise direct în bază, nu prin serviciu), adresele
 * vechi, furnizorul văzut doar de cine are dreptul și unitățile din căutarea pentru cereri.
 */
import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { productLengths, products, productSlugRedirects, suppliers } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { productToForm } from '../src/forms/products'
import type { Actor } from '../src/services/context'
import { listHistory } from '../src/services/history'
import { searchProductsForPicker } from '../src/services/products-picker'
import {
  createProduct,
  getProduct,
  PRODUCT_CONFLICT,
  productFormOptions,
  removeSlugRedirect,
  updateProduct,
} from '../src/services/products'
import { foreignKeyViolation, vanishedReference } from '../src/services/products-shared'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { auditRows, insertCategory, productForm } from './products-fixtures'

let db: Db
let depozit: Actor
let catalogOnly: Actor
let vanzari: Actor

/** Un produs scris direct, ca la copiere: fără să treacă prin verificările formularului. */
const insertCopied = async (values: Partial<typeof products.$inferInsert> = {}, lengths: number[] = []) => {
  const [row] = await db
    .insert(products)
    .values({ title: unique('Copiat'), slug: `copiat-${randomUUID()}`, ...values })
    .returning({ id: products.id })
  for (const [position, lengthM] of lengths.entries()) await db.insert(productLengths).values({ productId: row!.id, lengthM, position })
  return row!.id
}

const formOf = async (id: number, actor: Actor = depozit) => {
  const fetched = await getProduct(contextFor(db, actor), id)
  if (!fetched.ok) throw new Error('lipsește')
  return { ...productToForm(fetched.data), id, version: fetched.data.version }
}

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  // Produse și categorii, fără Furnizori.
  catalogOnly = await createTestUser(db, {
    permissions: {
      produse: { read: true, create: true, update: true, delete: true },
      categorii: { read: true },
    },
  })
})

afterAll(async () => {
  await db.$client.end()
})

describe('date copiate din Payload', () => {
  it('„Îl aducem” fără zile și lungimi în altă ordine: o schimbare fără legătură trece și nu atinge lungimile', async () => {
    const id = await insertCopied(
      { kind: 'lumber', lumberType: 'dulap', thicknessCm: 5, widthCm: 15, availability: 'on_order', leadTimeDays: null },
      [5, 3, 4],
    )
    const before = await db.select().from(productLengths).where(eq(productLengths.productId, id))
    const result = await updateProduct(contextFor(db, depozit), { ...(await formOf(id)), sku: 'COPIAT-1' })
    expect(result.ok).toBe(true)
    expect((await auditRows(db, 'product', id)).at(-1)!.summary).toBe('A schimbat codul intern.')
    const after = await db.select().from(productLengths).where(eq(productLengths.productId, id))
    expect(after).toEqual(before)
  })

  it('cu „Prețul” ales dar fără preț și unitate: spune exact ce lipsește', async () => {
    const id = await insertCopied({ saleMode: 'price', priceBani: null, priceUnit: null })
    const result = await updateProduct(contextFor(db, depozit), { ...(await formOf(id)), sku: 'X' })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.fields).toEqual({
        price: 'Scrie prețul sau alege „Cere ofertă”.',
        priceUnit: 'Alege la ce se vinde prețul: bucată, m³, sac…',
      })
    }
  })
})

describe('removeSlugRedirect', () => {
  it('cere „Modifică”, versiunea văzută, și scrie în istoric', async () => {
    const id = await insertCopied({ slug: `acum-${randomUUID().slice(0, 6)}` })
    const oldSlug = `vechi-${randomUUID().slice(0, 6)}`
    await db.insert(productSlugRedirects).values({ oldSlug, productId: id })

    const denied = await removeSlugRedirect(contextFor(db, vanzari), { id, version: 1, oldSlug })
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.error.code).toBe('forbidden')
    const stale = await removeSlugRedirect(contextFor(db, depozit), { id, version: 9, oldSlug })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: PRODUCT_CONFLICT } })
    const missing = await removeSlugRedirect(contextFor(db, depozit), { id, version: 1, oldSlug: 'nu-exista' })
    expect(missing.ok).toBe(false)
    if (!missing.ok) expect(missing.error.code).toBe('not_found')

    const removed = await removeSlugRedirect(contextFor(db, depozit), { id, version: 1, oldSlug })
    expect(removed).toEqual({ ok: true, data: { version: 2 } })
    expect(await db.select().from(productSlugRedirects).where(eq(productSlugRedirects.oldSlug, oldSlug))).toHaveLength(0)
    expect((await auditRows(db, 'product', id)).at(-1)).toMatchObject({
      action: 'update',
      actorId: depozit.id,
      summary: `A scos adresa veche /produs/${oldSlug}: nu mai trimite la produs.`,
    })
  })
})

describe('furnizorul îl vede doar cine are „Vede” la Furnizori', () => {
  it('fără dreptul la Furnizori: nu primește furnizorii, nu-i vede numele sau codul, iar salvarea nu-l schimbă', async () => {
    const [supplier] = await db
      .insert(suppliers)
      .values({ name: unique('Furnizor secret'), slug: `f-${randomUUID()}`, nameKey: `f ${randomUUID()}` })
      .returning({ id: suppliers.id, name: suppliers.name })
    const created = await createProduct(
      contextFor(db, depozit),
      productForm({ supplierId: String(supplier!.id), supplierCode: 'COD-77' }),
    )
    if (!created.ok) throw new Error(JSON.stringify(created.error))
    const id = created.data.id

    const options = await productFormOptions(contextFor(db, catalogOnly))
    expect(options.ok && [options.data.suppliers, options.data.canSeeSuppliers]).toEqual([[], false])
    const seen = await getProduct(contextFor(db, catalogOnly), id)
    expect(seen.ok && [seen.data.supplierName, seen.data.supplierCode]).toEqual([null, null])
    const full = await getProduct(contextFor(db, depozit), id)
    expect(full.ok && [full.data.supplierName, full.data.supplierCode]).toEqual([supplier!.name, 'COD-77'])

    // Formularul lui nu are furnizor: îl trimite gol, dar furnizorul rămâne.
    const saved = await updateProduct(contextFor(db, catalogOnly), {
      ...(await formOf(id, catalogOnly)),
      supplierId: '',
      supplierCode: '',
      sku: 'SKU-1',
    })
    expect(saved.ok).toBe(true)
    const [row] = await db.select().from(products).where(eq(products.id, id))
    expect(row).toMatchObject({ supplierId: supplier!.id, supplierCode: 'COD-77', sku: 'SKU-1' })

    // Nici un produs nou al lui nu primește furnizor.
    const own = await createProduct(contextFor(db, catalogOnly), productForm({ supplierId: String(supplier!.id) }))
    if (!own.ok) throw new Error('n-a mers adăugarea')
    expect((await db.select().from(products).where(eq(products.id, own.data.id)))[0]!.supplierId).toBeNull()

    // În istoric, schimbarea furnizorului apare fără nume și fără cod.
    await updateProduct(contextFor(db, depozit), { ...(await formOf(id)), supplierCode: 'COD-78' })
    const hidden = await listHistory(contextFor(db, catalogOnly), { entity: 'product', entityId: id })
    const shown = await listHistory(contextFor(db, depozit), { entity: 'product', entityId: id })
    expect(hidden.ok && hidden.data.items[0]!.details).toEqual([])
    expect(shown.ok && shown.data.items[0]!.details).toEqual(['Codul de la furnizor: COD-77 → COD-78'])
  })
})

describe('unitățile din căutarea pentru cereri', () => {
  it('niciodată fără unitate la un produs cu preț sau la un produs obișnuit', async () => {
    const word = `u${randomUUID().slice(0, 6)}`
    const category = await insertCategory(db)
    const plain = await insertCopied({ title: `Adeziv ${word}`, searchText: `adeziv ${word}`, saleMode: 'price', priceBani: 500, priceUnit: null, categoryId: category.id })
    const lumber = await insertCopied({ title: `Grindă ${word}`, searchText: `grinda ${word}`, kind: 'lumber', saleMode: 'price', priceBani: 9000, priceUnit: null })
    const quote = await insertCopied({ title: `Ofertă ${word}`, searchText: `oferta ${word}`, saleMode: 'quote', priceUnit: null })
    const result = await searchProductsForPicker(contextFor(db, depozit), word)
    if (!result.ok) throw new Error('fără rezultat')
    const byId = new Map(result.data.map((item) => [item.id, item]))
    expect(byId.get(plain)).toMatchObject({ unit: 'buc', priceUnit: 'buc' })
    expect(byId.get(lumber)).toMatchObject({ unit: null, priceUnit: 'm3' })
    expect(byId.get(quote)).toMatchObject({ unit: 'buc', priceUnit: null })
  })
})

describe('chei străine', () => {
  it('o categorie ștearsă între verificare și salvare dă mesaj pe câmp; cheile necunoscute merg mai departe', () => {
    const error = { cause: { code: '23503', constraint: 'products_category_id_categories_id_fk' } }
    expect(foreignKeyViolation(error)).toBe('products_category_id_categories_id_fk')
    expect(vanishedReference(foreignKeyViolation(error))).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        message: 'Ce ai ales tocmai a fost șters de altcineva.',
        fields: { categoryId: 'Categoria aleasă tocmai a fost ștearsă. Alege alta.' },
      },
    })
    expect(vanishedReference('audit_log_actor_id_users_id_fk')).toBeNull()
    expect(foreignKeyViolation(new Error('altceva'))).toBeNull()
  })
})
