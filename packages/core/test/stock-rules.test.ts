/**
 * Regulile stocului adăugate după review: anularea de dinaintea unui inventar, unitățile întregi,
 * trimiterea unui formular o singură dată (și în aceeași clipă), inventarul care vede că stocul s-a schimbat,
 * pagina următoare din mișcări și ce s-a scos deja pentru o cerere.
 */
import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { productLengths, quoteRequestItems, quoteRequests, stockMovements } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor, Result } from '../src/services/context'
import { createProduct } from '../src/services/products'
import { getStockProduct, listStockMovements } from '../src/services/stock'
import { requestLinesForStock } from '../src/services/stock-requests'
import {
  COUNTED_AFTER,
  countStock,
  issueStock,
  receiveStock,
  reverseStockMovement,
  setStockMinimum,
} from '../src/services/stock-write'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { lumberForm, productForm } from './products-fixtures'

let db: Db
let depozit: Actor

const data = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`n-a mers: ${JSON.stringify(result.error)}`)
  return result.data
}

const failure = (result: Result<unknown>) => {
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error('trebuia să nu meargă')
  return result.error
}

const ctx = () => contextFor(db, depozit)

const newGoods = async (priceUnit: 'sac' | 'kg' | 'buc' | 'palet' = 'sac') =>
  data(await createProduct(ctx(), productForm({ priceUnit }))).id

const newLumber = async (lengthsM = [3, 4]) => {
  const id = data(await createProduct(ctx(), lumberForm({ title: unique('Dulap reguli'), lengthsM }))).id
  const rows = await db.select().from(productLengths).where(eq(productLengths.productId, id))
  return { id, length: Object.fromEntries(rows.map((row) => [row.lengthM, row.id])) as Record<number, number> }
}

const stockOf = async (productId: number) => data(await getStockProduct(ctx(), productId)).rows[0]!.quantity

const movementsOf = (productId: number) => db.select().from(stockMovements).where(eq(stockMovements.productId, productId))

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
})

afterAll(async () => {
  await db.$client.end()
})

describe('anularea după un inventar', () => {
  it('o mișcare de dinaintea unui inventar neanulat nu se mai anulează (nici un inventar mai vechi)', async () => {
    const goods = await newGoods('kg')
    const received = data(await receiveStock(ctx(), { lines: [{ productId: goods, quantity: 10 }] }))
    const first = data(await countStock(ctx(), { lines: [{ productId: goods, counted: 8 }] }))
    const second = data(await countStock(ctx(), { lines: [{ productId: goods, counted: 7 }] }))

    const blocked = failure(await reverseStockMovement(ctx(), { movementId: received.movementIds[0] }))
    expect(blocked).toEqual({ code: 'conflict', message: COUNTED_AFTER })
    expect(failure(await reverseStockMovement(ctx(), { movementId: first.movementIds[0] })).message).toBe(COUNTED_AFTER)

    const list = data(await listStockMovements(ctx(), { productId: goods }))
    expect(list.items.map((item) => [item.kind, item.reversible, item.reverseBlocked !== null])).toEqual([
      ['inventar', true, false],
      ['inventar', false, true],
      ['intrare', false, true],
    ])

    // Cel mai nou inventar se poate anula; după el, cel dinainte devine iar ultimul.
    data(await reverseStockMovement(ctx(), { movementId: second.movementIds[0] }))
    expect(await stockOf(goods)).toBe(8)
    data(await reverseStockMovement(ctx(), { movementId: first.movementIds[0] }))
    data(await reverseStockMovement(ctx(), { movementId: received.movementIds[0] }))
    expect(await stockOf(goods)).toBe(0)
  })

  it('un inventar pe altă lungime nu oprește anularea', async () => {
    const lumber = await newLumber()
    const received = data(await receiveStock(ctx(), { lines: [{ productId: lumber.id, lengthId: lumber.length[3], quantity: 5 }] }))
    data(await countStock(ctx(), { lines: [{ productId: lumber.id, lengthId: lumber.length[4], counted: 2 }] }))
    data(await reverseStockMovement(ctx(), { movementId: received.movementIds[0] }))
  })
})

describe('unități întregi', () => {
  it('bucăți, saci, seturi, paleți fără zecimale (mișcări, inventar, minim); kg cu zecimale', async () => {
    const sac = await newGoods('sac')
    const palet = await newGoods('palet')
    const kg = await newGoods('kg')
    expect(failure(await receiveStock(ctx(), { lines: [{ productId: sac, quantity: '2,5' }] })).fields).toEqual({
      'lines.0.quantity': 'Se numără în saci întregi.',
    })
    expect(failure(await issueStock(ctx(), { lines: [{ productId: palet, quantity: 0.5 }] })).fields).toEqual({
      'lines.0.quantity': 'Se numără în paleți întregi.',
    })
    expect(failure(await countStock(ctx(), { lines: [{ productId: sac, counted: '1,5' }] })).fields).toEqual({
      'lines.0.counted': 'Se numără în saci întregi.',
    })
    expect(failure(await setStockMinimum(ctx(), { productId: sac, minQuantity: '2,5' })).fields).toEqual({
      minQuantity: 'Se numără în saci întregi.',
    })
    data(await receiveStock(ctx(), { lines: [{ productId: kg, quantity: '2,5' }, { productId: sac, quantity: 3 }] }))
    expect(await stockOf(kg)).toBe(2.5)
  })

  it('o cerere cu zecimale la o unitate întreagă nu se completează singură', async () => {
    const sac = await newGoods('sac')
    const [request] = await db
      .insert(quoteRequests)
      .values({ name: 'Test local', phone: '0700000000', origin: 'telefon', stage: 'castigata' })
      .returning({ id: quoteRequests.id })
    await db
      .insert(quoteRequestItems)
      .values({ requestId: request!.id, kind: 'product', productId: sac, label: 'Ciment', quantity: 2.5, unit: 'sac' })
    const [line] = data(await requestLinesForStock(ctx(), request!.id)).lines
    expect(line).toMatchObject({ quantity: null, problem: 'Cantitatea din cerere nu e un număr întreg. Scrie cât scazi.' })
  })
})

describe('un formular se scrie o singură dată', () => {
  it('același număr de trimitere de două ori: un singur rând de mișcări, același răspuns', async () => {
    const goods = await newGoods('sac')
    const submissionId = randomUUID()
    const input = { lines: [{ productId: goods, quantity: 4 }, { productId: goods, quantity: 1 }], submissionId }
    const first = data(await receiveStock(ctx(), input))
    const again = data(await receiveStock(ctx(), input))
    expect(again).toEqual(first)
    expect(first.lines.map((line) => [line.before, line.after])).toEqual([
      [0, 4],
      [4, 5],
    ])
    const rows = await movementsOf(goods)
    expect(rows).toHaveLength(2)
    expect(rows.every((row) => row.submissionId === submissionId)).toBe(true)

    // Același număr la alt fel de mișcare: refuzat, fără să scrie.
    expect(failure(await issueStock(ctx(), { lines: [{ productId: goods, quantity: 1 }], submissionId })).code).toBe('conflict')
    expect(failure(await receiveStock(ctx(), { lines: [{ productId: goods, quantity: 1 }], submissionId: 'nu-e-uuid' })).fields).toEqual({
      submissionId: 'Formularul nu arată bine. Reîncarcă pagina.',
    })
    expect(await stockOf(goods)).toBe(5)
  })

  it('trimiteri duble în aceeași clipă: una scrie, celelalte primesc același răspuns', async () => {
    const goods = await newGoods('sac')
    const submissionId = randomUUID()
    const results = await Promise.all(
      [1, 2, 3].map(() => issueStock(ctx(), { lines: [{ productId: goods, quantity: 2 }], submissionId })),
    )
    const ids = results.map((result) => data(result).movementIds)
    expect(new Set(ids.map((value) => value.join(','))).size).toBe(1)
    expect(await movementsOf(goods)).toHaveLength(1)
    expect(await stockOf(goods)).toBe(-2)
  })

  it('și la inventar: a doua trimitere nu mai scrie (și nu se plânge că stocul s-a schimbat)', async () => {
    const goods = await newGoods('kg')
    data(await receiveStock(ctx(), { lines: [{ productId: goods, quantity: 3 }] }))
    const submissionId = randomUUID()
    const input = { lines: [{ productId: goods, counted: 5, expected: 3 }], submissionId }
    const first = data(await countStock(ctx(), input))
    expect(data(await countStock(ctx(), input))).toEqual(first)
    expect(first.lines.map((line) => [line.before, line.after, line.delta])).toEqual([[3, 5, 2]])
    expect((await movementsOf(goods)).filter((row) => row.kind === 'inventar')).toHaveLength(1)
  })
})

describe('inventarul vede dacă stocul s-a schimbat', () => {
  it('cât scria pe ecran ≠ cât scrie acum: nu scrie nimic, spune cât scrie acum', async () => {
    const goods = await newGoods('kg')
    const other = await newGoods('kg')
    data(await receiveStock(ctx(), { lines: [{ productId: goods, quantity: 10 }] }))
    // Pe ecran scria 10; între timp a ieșit 2.
    data(await issueStock(ctx(), { lines: [{ productId: goods, quantity: 2 }] }))
    const error = failure(
      await countStock(ctx(), {
        lines: [
          { productId: other, counted: 1, expected: 0 },
          { productId: goods, counted: 9, expected: 10 },
        ],
      }),
    )
    expect(error.code).toBe('conflict')
    expect(error.fields).toEqual({ 'lines.1.counted': 'Stocul s-a schimbat între timp: acum scrie 8 kg. Verifică numărătoarea.' })
    expect((await movementsOf(other)).length + (await movementsOf(goods)).filter((row) => row.kind === 'inventar').length).toBe(0)
    data(await countStock(ctx(), { lines: [{ productId: goods, counted: 9, expected: 8 }] }))
    expect(await stockOf(goods)).toBe(9)
  })
})

describe('mișcările, pagină cu pagină', () => {
  it('„Mai vechi” continuă de unde a rămas; totalul le numără pe toate', async () => {
    const goods = await newGoods('kg')
    for (let index = 1; index <= 5; index += 1) data(await receiveStock(ctx(), { lines: [{ productId: goods, quantity: index }] }))
    const first = data(await listStockMovements(ctx(), { productId: goods, limit: 2 }))
    expect(first.items.map((item) => item.quantity)).toEqual([5, 4])
    expect(first.total).toBe(5)
    const second = data(await listStockMovements(ctx(), { productId: goods, limit: 2, before: first.nextBefore }))
    expect(second.items.map((item) => item.quantity)).toEqual([3, 2])
    const last = data(await listStockMovements(ctx(), { productId: goods, limit: 2, before: second.nextBefore }))
    expect(last.items.map((item) => item.quantity)).toEqual([1])
    expect(last.nextBefore).toBeNull()
  })
})

describe('ce s-a scos deja pentru o cerere', () => {
  it('se scade din rândurile cererii, în ordine; un rând scos de tot nu mai intră în ieșire', async () => {
    const lumber = await newLumber()
    const sac = await newGoods('sac')
    const [request] = await db
      .insert(quoteRequests)
      .values({ name: 'Test local', phone: '0700000000', origin: 'telefon', stage: 'castigata' })
      .returning({ id: quoteRequests.id })
    await db.insert(quoteRequestItems).values([
      { requestId: request!.id, position: 0, kind: 'lumber', productId: lumber.id, label: 'Dulap 4 m', lengthM: 4, quantity: 10 },
      { requestId: request!.id, position: 1, kind: 'product', productId: sac, label: 'Ciment', quantity: 5, unit: 'sac' },
    ])
    data(
      await issueStock(ctx(), {
        requestId: request!.id,
        lines: [
          { productId: lumber.id, lengthId: lumber.length[4], quantity: 4 },
          { productId: sac, quantity: 5 },
        ],
      }),
    )
    const lines = data(await requestLinesForStock(ctx(), request!.id)).lines
    expect(lines.map((line) => [line.label, line.quantity, line.fullyIssued])).toEqual([
      ['Dulap 4 m', 6, false],
      ['Ciment', null, true],
    ])
    expect(lines[0]!.problem).toBe('S-a scos deja 4 buc.; rămân 6 buc.')
  })
})
