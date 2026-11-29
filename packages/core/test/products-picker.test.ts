import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import { searchProductsForPicker } from '../src/services/products-picker'
import { archiveProduct, createProduct } from '../src/services/products'
import { contextFor, createTestUser, testDb } from './helpers'
import { lumberForm, productForm } from './products-fixtures'

let db: Db
let depozit: Actor
const word = `p${randomUUID().slice(0, 6)}`
const ids: Record<string, number> = {}

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  const ctx = contextFor(db, depozit)
  const add = async (key: string, form: ReturnType<typeof productForm>) => {
    const result = await createProduct(ctx, form)
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    ids[key] = result.data.id
  }
  await add('dulap', lumberForm({ title: `Dulap ${word}`, lengthsM: [6, 4], saleMode: 'quote', price: '1.200', priceUnit: 'm3' }))
  await add('sipca', productForm({ title: `Șipcă de dulap ${word}`, saleMode: 'price', price: '7,5', priceUnit: 'buc' }))
  await add('vechi', productForm({ title: `Dulap vechi ${word}` }))
  const archived = await archiveProduct(ctx, { id: ids.vechi!, version: 1 })
  if (!archived.ok) throw new Error('n-a mers arhivarea')
})

afterAll(async () => {
  await db.$client.end()
})

describe('searchProductsForPicker', () => {
  it('produsele în vânzare (și cele ascunse), fără cele scoase din vânzare; întâi cele care încep cu cuvântul', async () => {
    const result = await searchProductsForPicker(contextFor(db, depozit), `DULAP ${word}`)
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    expect(result.data.map((item) => item.id)).toEqual([ids.dulap, ids.sipca])
    expect(result.data[0]).toEqual({
      id: ids.dulap,
      title: `Dulap ${word}`,
      kind: 'lumber',
      unit: null,
      thicknessCm: 5,
      widthCm: 15,
      lengthsM: [4, 6],
      priceBani: 120_000,
      priceUnit: 'm3',
    })
    expect(result.data[1]).toMatchObject({ kind: 'product', unit: 'buc', priceBani: 750, lengthsM: [] })

    const sipca = await searchProductsForPicker(contextFor(db, depozit), `sipca ${word}`)
    expect(sipca.ok && sipca.data.map((item) => item.id)).toEqual([ids.sipca])
  })

  it('limita: implicit 20, cel mult 50, cel puțin 1', async () => {
    const one = await searchProductsForPicker(contextFor(db, depozit), word, { limit: 1 })
    expect(one.ok && one.data).toHaveLength(1)
    const huge = await searchProductsForPicker(contextFor(db, depozit), word, { limit: 10_000 })
    expect(huge.ok && huge.data).toHaveLength(2)
  })

  it('dreptul: „Modifică” la Cereri SAU „Vede” la Produse', async () => {
    const onlyRequests = await createTestUser(db, { permissions: { cereri: { read: true, update: true } } })
    const onlyProducts = await createTestUser(db, { permissions: { produse: { read: true } } })
    const readRequests = await createTestUser(db, { permissions: { cereri: { read: true } } })
    const nothing = await createTestUser(db, { permissions: {} })

    expect((await searchProductsForPicker(contextFor(db, onlyRequests), word)).ok).toBe(true)
    expect((await searchProductsForPicker(contextFor(db, onlyProducts), word)).ok).toBe(true)
    for (const actor of [readRequests, nothing, null, { ...onlyProducts, active: false }]) {
      const result = await searchProductsForPicker(contextFor(db, actor), word)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
  })
})
