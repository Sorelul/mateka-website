/**
 * Ce face serviciul de produse când produsul are stoc: nu se șterge (se scoate din vânzare), nu-și schimbă
 * felul și unitatea stocului, iar o lungime cu mișcări scoasă de la produs se păstrează (`archivedAt`) și
 * nu mai apare la produs, în căutarea pentru cereri, în căutarea din admin sau pe site.
 */
import type { Db } from '@mateka/db'
import { productLengths, products, stockMinimums } from '@mateka/db/schema'
import { asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { productToForm, type ProductFormValues } from '../src/forms/products'
import type { Actor, Result } from '../src/services/context'
import { createProduct, deleteProduct, getProduct, HAS_STOCK_MOVEMENTS, updateProduct } from '../src/services/products'
import { searchProductsForPicker } from '../src/services/products-picker'
import { refreshProductSearchText } from '../src/services/products-shared'
import { receiveStock, reverseStockMovement, setStockMinimum } from '../src/services/stock-write'
import { getSiteProduct } from '../src/site/catalog'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { insertCategory, lumberForm, productForm } from './products-fixtures'

let db: Db
let depozit: Actor

const data = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`n-a mers: ${JSON.stringify(result.error)}`)
  return result.data
}

const lengthRows = (productId: number) =>
  db.select().from(productLengths).where(eq(productLengths.productId, productId)).orderBy(asc(productLengths.lengthM))

const edit = async (id: number, overrides: Partial<ProductFormValues>) => {
  const product = data(await getProduct(contextFor(db, depozit), id))
  return updateProduct(contextFor(db, depozit), { ...productToForm(product), id, version: product.version, ...overrides })
}

const stockIn = async (productId: number, lengthId: number | null = null) =>
  data(await receiveStock(contextFor(db, depozit), { lines: [{ productId, lengthId, quantity: 3 }] }))

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
})

afterAll(async () => {
  await db.$client.end()
})

describe('ștergerea unui produs cu stoc', () => {
  it('cu mișcări: refuzată, cu mesajul despre stoc; fără mișcări (doar cu minim): se șterge', async () => {
    const ctx = contextFor(db, depozit)
    const moved = data(await createProduct(ctx, productForm()))
    await stockIn(moved.id)
    const refused = await deleteProduct(ctx, { id: moved.id, version: moved.version })
    expect(refused).toEqual({ ok: false, error: { code: 'conflict', message: HAS_STOCK_MOVEMENTS } })
    expect(await db.select().from(products).where(eq(products.id, moved.id))).toHaveLength(1)

    const idle = data(await createProduct(ctx, productForm()))
    data(await setStockMinimum(ctx, { productId: idle.id, minQuantity: 4 }))
    data(await deleteProduct(ctx, { id: idle.id, version: idle.version }))
    expect(await db.select().from(stockMinimums).where(eq(stockMinimums.productId, idle.id))).toHaveLength(0)
  })
})

describe('lungimile cu mișcări', () => {
  it('scoasă de la produs: rămâne (archivedAt) și dispare peste tot; adăugată din nou, revine același rând', async () => {
    const ctx = contextFor(db, depozit)
    const category = await insertCategory(db)
    const word = unique('Grinda').split(' ')[1]!
    const created = data(
      await createProduct(
        ctx,
        lumberForm({ title: `Grindă ${word}`, lengthsM: [3, 4, 5], categoryId: String(category.id), published: true }),
      ),
    )
    const [three, four, five] = await lengthRows(created.id)
    await stockIn(created.id, four!.id)

    data(await edit(created.id, { lengthsM: [3] }))
    const afterRemove = await lengthRows(created.id)
    // 4 m are mișcări: păstrată, scoasă de la produs. 5 m n-are: ștearsă.
    expect(afterRemove.map((row) => [row.id, row.lengthM, row.archivedAt !== null])).toEqual([
      [three!.id, 3, false],
      [four!.id, 4, true],
    ])
    expect(five).toBeDefined()
    expect(data(await getProduct(ctx, created.id)).lengthsM).toEqual([3])
    const [picked] = data(await searchProductsForPicker(ctx, `grinda ${word}`))
    expect(picked!.lengthsM).toEqual([3])
    expect((await getSiteProduct(db, created.slug))?.lumber?.lengthsM).toEqual([3])
    await refreshProductSearchText(db, { categoryIds: [category.id] })
    const [row] = await db.select({ searchText: products.searchText }).from(products).where(eq(products.id, created.id))
    expect(row!.searchText).not.toMatch(/\b4 m\b/)

    // O salvare fără lungimi schimbate nu atinge lungimea scoasă.
    data(await edit(created.id, { shortDescription: 'Text nou' }))
    expect((await lengthRows(created.id)).map((row) => row.archivedAt !== null)).toEqual([false, true])

    data(await edit(created.id, { lengthsM: [3, 4] }))
    const readded = await lengthRows(created.id)
    expect(readded.map((row) => [row.id, row.lengthM, row.archivedAt])).toEqual([
      [three!.id, 3, null],
      [four!.id, 4, null],
    ])
    expect(data(await getProduct(ctx, created.id)).lengthsM).toEqual([3, 4])
  })
})

describe('felul și unitatea unui produs cu stoc', () => {
  it('felul nu se mai schimbă; unitatea stocului nici; la cherestea unitatea prețului da', async () => {
    const ctx = contextFor(db, depozit)
    const goods = data(await createProduct(ctx, productForm({ priceUnit: 'sac' })))
    await stockIn(goods.id)

    const kind = await edit(goods.id, { kind: 'lumber', lumberType: 'dulap', thicknessCm: '5', widthCm: '15', lengthsM: [4] })
    expect(kind.ok).toBe(false)
    if (!kind.ok) {
      expect(kind.error.code).toBe('conflict')
      expect(kind.error.fields?.kind).toMatch(/mișcări de stoc/)
    }
    const unit = await edit(goods.id, { priceUnit: 'kg' })
    expect(unit.ok).toBe(false)
    if (!unit.ok) expect(unit.error.fields?.priceUnit).toBe('Stocul lui se ține în „sac”: altă unitate ar face stocul greșit. Lasă „sac” sau adaugă un produs nou.')
    // Fără unitate scrisă = bucată; „bucată” scrisă e aceeași unitate.
    const plain = data(await createProduct(ctx, productForm({ priceUnit: '' })))
    await db.update(products).set({ priceUnit: null }).where(eq(products.id, plain.id))
    await stockIn(plain.id)
    data(await edit(plain.id, { priceUnit: 'buc' }))

    const lumber = data(await createProduct(ctx, lumberForm({ priceUnit: 'm3', saleMode: 'quote' })))
    const [length] = await lengthRows(lumber.id)
    await stockIn(lumber.id, length!.id)
    data(await edit(lumber.id, { priceUnit: 'buc' }))

    // Doar o greșeală anulată (intrare + anularea ei): felul și unitatea se pot schimba din nou.
    const mistaken = data(await createProduct(ctx, productForm({ priceUnit: 'sac' })))
    const wrong = data(await receiveStock(ctx, { lines: [{ productId: mistaken.id, quantity: 2 }] }))
    data(await reverseStockMovement(ctx, { movementId: wrong.movementIds[0] }))
    data(await edit(mistaken.id, { priceUnit: 'kg' }))
    data(await edit(mistaken.id, { kind: 'lumber', lumberType: 'dulap', thicknessCm: '5', widthCm: '15', lengthsM: [4] }))
    // Ștergerea rămâne oprită: mișcările (și anularea) rămân în istoric.
    const fresh2 = data(await getProduct(ctx, mistaken.id))
    expect(await deleteProduct(ctx, { id: mistaken.id, version: fresh2.version })).toEqual({
      ok: false,
      error: { code: 'conflict', message: HAS_STOCK_MOVEMENTS },
    })

    // Fără mișcări, se schimbă orice.
    const fresh = data(await createProduct(ctx, productForm({ priceUnit: 'sac' })))
    data(await edit(fresh.id, { priceUnit: 'kg' }))
    data(await edit(fresh.id, { kind: 'lumber', lumberType: 'dulap', thicknessCm: '5', widthCm: '15', lengthsM: [4] }))
  })
})
