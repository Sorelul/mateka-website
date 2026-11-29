/**
 * Căutarea de produse din admin (alegerea produsului la o cerere și lista de produse) găsește și după
 * rădăcină, ca site-ul: „pavele” găsește „Pavaj”, „vopsele” găsește „Vopsea”; „bca” găsește „BCA”.
 */
import type { Db } from '@mateka/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { searchStem, searchTermPatterns } from '../src/search'
import type { Actor } from '../src/services/context'
import { listProducts } from '../src/services/products'
import { searchProductsForPicker } from '../src/services/products-picker'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { insertProduct } from './requests-fixtures'

let db: Db
let vanzari: Actor
let token: string

beforeAll(async () => {
  db = testDb()
  vanzari = await createTestUser(db, { role: 'vanzari' })
  // Un cuvânt doar al testului, ca rezultatele să nu se amestece cu ale altor fișiere.
  token = unique('cautare').split(' ')[1]!.replace(/[^a-z]/g, 'q')
  for (const title of [`Pavaj ecologic ${token}`, `Pavele de grădină ${token}`, `BCA Termopor ${token}`, `Vopsea lavabilă ${token}`, `Cuie ${token}`]) {
    await insertProduct(db, { title })
  }
})

afterAll(async () => {
  await db.$client.end()
})

describe('rădăcina', () => {
  it('ca pe site: pluralul și forma articulată se taie; cifrele și cuvintele scurte rămân', () => {
    expect(searchStem('pavele')).toBe('pav')
    expect(searchStem('vopsele')).toBe('vops')
    expect(searchStem('bca')).toBe('bca')
    expect(searchStem('5x15')).toBe('5x15')
    expect(searchTermPatterns('pavele')).toEqual(['%pavele%', 'pav%', '% pav%'])
    expect(searchTermPatterns('bca')).toEqual(['%bca%'])
  })
})

describe('alegerea produsului la o cerere', () => {
  it('„pavele” găsește pavajul și pavelele; „bca” găsește BCA', async () => {
    const titles = async (query: string) => {
      const result = await searchProductsForPicker(contextFor(db, vanzari), `${query} ${token}`)
      if (!result.ok) throw new Error(JSON.stringify(result.error))
      return result.data.map((product) => product.title.split(' ')[0]).sort()
    }
    expect(await titles('pavele')).toEqual(['Pavaj', 'Pavele'])
    expect(await titles('bca')).toEqual(['BCA'])
    expect(await titles('vopsele')).toEqual(['Vopsea'])
  })
})

describe('lista de produse', () => {
  it('aceeași căutare, după rădăcină', async () => {
    const result = await listProducts(contextFor(db, vanzari), { search: `pavele ${token}` })
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    expect(result.data.items.map((product) => product.title.split(' ')[0]).sort()).toEqual(['Pavaj', 'Pavele'])
  })
})
