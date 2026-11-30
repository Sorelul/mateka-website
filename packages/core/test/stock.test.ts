/**
 * Stocul: drepturi, intrare, ieșire, inventar, anulare, stocul minim (cu istoric), lista, mișcările,
 * „Scade marfa unei cereri”, „De făcut azi” și scrierile în aceeași clipă. Pe baza de test, cu produse
 * făcute prin serviciul de produse.
 */
import type { Db } from '@mateka/db'
import { productLengths, quoteRequestItems, quoteRequests, stockMovements, suppliers } from '@mateka/db/schema'
import { and, asc, eq, lte } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { slugify } from '../src/search'
import type { Actor, Result } from '../src/services/context'
import { listHistory } from '../src/services/history'
import { archiveProduct, createProduct, getProduct, updateProduct } from '../src/services/products'
import { productToForm } from '../src/forms/products'
import { getStockProduct, listStock, listStockMovements, searchStockProducts, stockOptions } from '../src/services/stock'
import { stockTodo } from '../src/services/stock-home'
import { requestLinesForStock, searchRequestsForStock } from '../src/services/stock-requests'
import { countStock, issueStock, receiveStock, reverseStockMovement, setStockMinimum } from '../src/services/stock-write'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { auditRows, insertCategory, lumberForm, productForm } from './products-fixtures'

let db: Db
let depozit: Actor
let vanzari: Actor
let vede: Actor
let admin: Actor
/** Stoc: vede și adaugă, fără „Șterge” și „Modifică”; fără Cereri și Furnizori. */
let adder: Actor

const data = <T>(result: Result<T>): T => {
  if (!result.ok) throw new Error(`n-a mers: ${JSON.stringify(result.error)}`)
  return result.data
}

const failure = (result: Result<unknown>) => {
  expect(result.ok).toBe(false)
  if (result.ok) throw new Error('trebuia să nu meargă')
  return result.error
}

type Lumber = { id: number; title: string; length: Record<number, number> }

const newLumber = async (lengthsM = [3, 4, 5], extra: Parameters<typeof lumberForm>[0] = {}): Promise<Lumber> => {
  const title = extra.title ?? unique('Dulap stoc')
  const created = data(await createProduct(contextFor(db, depozit), lumberForm({ lengthsM, ...extra, title })))
  const rows = await db.select().from(productLengths).where(eq(productLengths.productId, created.id))
  return { id: created.id, title, length: Object.fromEntries(rows.map((row) => [row.lengthM, row.id])) }
}

const newGoods = async (priceUnit: 'sac' | 'kg' | '' = 'sac', extra: Parameters<typeof productForm>[0] = {}) => {
  const title = extra.title ?? unique('Ciment stoc')
  const created = data(await createProduct(contextFor(db, depozit), productForm({ priceUnit, ...extra, title })))
  return { id: created.id, title }
}

const stockOf = async (productId: number, lengthId: number | null = null) => {
  const item = data(await getStockProduct(contextFor(db, depozit), productId))
  return item.rows.find((row) => row.lengthId === lengthId)!
}

const receive = (lines: { productId: number; lengthId?: number | string | null; quantity: string | number }[], actor = depozit, extra = {}) =>
  receiveStock(contextFor(db, actor), { lines, ...extra })

const insertRequest = async (items: (Partial<typeof quoteRequestItems.$inferInsert> & { label: string; quantity: number })[]) => {
  const [request] = await db
    .insert(quoteRequests)
    .values({ name: unique('Client stoc'), phone: '0700000000', origin: 'telefon', stage: 'castigata', searchText: 'client stoc' })
    .returning({ id: quoteRequests.id, name: quoteRequests.name })
  if (items.length > 0) {
    await db.insert(quoteRequestItems).values(
      items.map((item, position) => ({ kind: 'product' as const, ...item, requestId: request!.id, position })),
    )
  }
  return request!
}

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  vede = await createTestUser(db, { role: 'vede' })
  admin = await createTestUser(db, { role: 'admin' })
  adder = await createTestUser(db, { permissions: { stoc: { read: true, create: true } } })
})

afterAll(async () => {
  await db.$client.end()
})

describe('drepturi', () => {
  it('fără cont: forbidden la orice', async () => {
    const ctx = contextFor(db, null)
    for (const result of [
      await listStock(ctx),
      await getStockProduct(ctx, 1),
      await listStockMovements(ctx),
      await searchStockProducts(ctx, 'dulap'),
      await stockOptions(ctx),
      await receiveStock(ctx, { lines: [] }),
      await issueStock(ctx, { lines: [] }),
      await countStock(ctx, { lines: [] }),
      await reverseStockMovement(ctx, { movementId: 1 }),
      await setStockMinimum(ctx, { productId: 1, minQuantity: '2' }),
      await searchRequestsForStock(ctx, ''),
      await requestLinesForStock(ctx, 1),
    ]) {
      expect(failure(result).code).toBe('forbidden')
    }
    expect(await stockTodo(ctx)).toBeNull()
  })

  it('Vânzări și „Doar se uită” văd stocul, dar nu scriu nimic', async () => {
    const goods = await newGoods()
    for (const actor of [vanzari, vede]) {
      const ctx = contextFor(db, actor)
      expect((await listStock(ctx)).ok).toBe(true)
      expect((await listStockMovements(ctx)).ok).toBe(true)
      expect(await stockTodo(ctx)).not.toBeNull()
      expect(failure(await receiveStock(ctx, { lines: [{ productId: goods.id, quantity: 1 }] }))).toEqual({
        code: 'forbidden',
        message: 'Îți lipsește dreptul „Adaugă” la Stoc. Cere-i unui administrator să ți-l dea.',
      })
      expect(failure(await countStock(ctx, { lines: [{ productId: goods.id, counted: 1 }] })).code).toBe('forbidden')
      expect(failure(await setStockMinimum(ctx, { productId: goods.id, minQuantity: 5 })).code).toBe('forbidden')
    }
    expect(await db.select().from(stockMovements).where(eq(stockMovements.productId, goods.id))).toHaveLength(0)
  })

  it('„Adaugă” fără „Șterge” nu anulează; fără „Modifică” nu pune minim; fără Cereri și Furnizori nu le alege', async () => {
    const goods = await newGoods()
    const written = data(await receive([{ productId: goods.id, quantity: 3 }], adder))
    expect(failure(await reverseStockMovement(contextFor(db, adder), { movementId: written.movementIds[0] })).message).toMatch(
      /„Șterge” la Stoc/,
    )
    expect(failure(await setStockMinimum(contextFor(db, adder), { productId: goods.id, minQuantity: 5 })).message).toMatch(
      /„Modifică” la Stoc/,
    )
    expect(failure(await searchRequestsForStock(contextFor(db, adder), '')).message).toMatch(/„Vede” la Cereri/)

    const [supplier] = await db
      .insert(suppliers)
      .values({ name: unique('Furnizor stoc'), nameKey: unique('furnizor stoc'), slug: slugify(unique('furnizor-stoc')) })
      .returning({ id: suppliers.id })
    const bySupplier = failure(await receive([{ productId: goods.id, quantity: 1 }], adder, { supplierId: supplier!.id }))
    expect(bySupplier.fields?.supplierId).toMatch(/„Vede” la Furnizori/)
    const request = await insertRequest([])
    const byRequest = failure(await issueStock(contextFor(db, adder), { lines: [{ productId: goods.id, quantity: 1 }], requestId: request.id }))
    expect(byRequest.fields?.requestId).toMatch(/„Vede” la Cereri/)
    expect((await stockOf(goods.id)).quantity).toBe(3)
  })
})

describe('intrare și ieșire', () => {
  it('mai multe rânduri deodată, cu furnizor, aviz și notă; cine și când', async () => {
    const lumber = await newLumber()
    const goods = await newGoods('kg')
    const [supplier] = await db
      .insert(suppliers)
      .values({ name: unique('Furnizor intrare'), nameKey: unique('furnizor intrare'), slug: slugify(unique('furnizor-intrare')) })
      .returning({ id: suppliers.id })
    const result = data(
      await receive(
        [
          { productId: lumber.id, lengthId: lumber.length[4], quantity: '20' },
          { productId: goods.id, lengthId: '', quantity: '2,5' },
          { productId: lumber.id, lengthId: String(lumber.length[4]), quantity: 5 },
        ],
        depozit,
        { supplierId: supplier!.id, reference: ' AV 123 ', note: 'Test local' },
      ),
    )
    expect(result.movementIds).toHaveLength(3)
    expect(result.lines.map((line) => [line.label, line.before, line.after])).toEqual([
      [`${lumber.title} · 4 m`, 0, 20],
      [goods.title, 0, 2.5],
      [`${lumber.title} · 4 m`, 20, 25],
    ])
    expect(result.negative).toEqual([])

    const rows = await db.select().from(stockMovements).where(eq(stockMovements.reference, 'AV 123')).orderBy(asc(stockMovements.id))
    expect(rows.map((row) => [row.kind, row.quantity, row.supplierId, row.note, row.createdById])).toEqual([
      ['intrare', 20, supplier!.id, 'Test local', depozit.id],
      ['intrare', 2.5, supplier!.id, 'Test local', depozit.id],
      ['intrare', 5, supplier!.id, 'Test local', depozit.id],
    ])
    expect((await stockOf(lumber.id, lumber.length[4])).quantity).toBe(25)
    expect((await stockOf(goods.id)).quantity).toBe(2.5)
  })

  it('ieșirea poate lăsa stocul negativ: se spune, nu se refuză', async () => {
    const goods = await newGoods('kg')
    await receive([{ productId: goods.id, quantity: 2 }])
    const result = data(await issueStock(contextFor(db, depozit), { lines: [{ productId: goods.id, quantity: '3,5' }] }))
    expect(result.negative.map((line) => [line.label, line.after])).toEqual([[goods.title, -1.5]])
    const row = await stockOf(goods.id)
    expect(row).toMatchObject({ quantity: -1.5, negative: true, counted: false })
    const [movement] = await db.select().from(stockMovements).where(eq(stockMovements.id, result.movementIds[0]!))
    expect(movement).toMatchObject({ kind: 'iesire', quantity: -3.5 })
  })

  it('cheresteaua: lungime obligatorie, a produsului, nescoasă, în bucăți întregi; produsele fără lungime', async () => {
    const lumber = await newLumber()
    const other = await newLumber([6])
    const goods = await newGoods()
    const error = failure(
      await receive([
        { productId: lumber.id, quantity: 2 },
        { productId: lumber.id, lengthId: other.length[6], quantity: 2 },
        { productId: lumber.id, lengthId: lumber.length[3], quantity: '2,5' },
        { productId: goods.id, lengthId: lumber.length[3], quantity: 2 },
        { productId: 2_000_000_000, quantity: 2 },
      ]),
    )
    expect(error.code).toBe('invalid')
    expect(error.fields).toEqual({
      'lines.0.lengthId': 'Alege lungimea.',
      'lines.1.lengthId': 'Lungimea aleasă nu mai e la produs. Alege din nou.',
      'lines.2.quantity': 'Cheresteaua se numără în bucăți întregi.',
      'lines.3.lengthId': 'Produsul nu se ține pe lungimi. Scoate lungimea.',
      'lines.4.productId': 'Produsul nu mai există. Scoate rândul.',
    })
    expect(await db.select().from(stockMovements).where(eq(stockMovements.productId, lumber.id))).toHaveLength(0)
  })

  it('cantități scrise greșit: mesaje pe rând; fără rânduri, mesaj', async () => {
    const goods = await newGoods()
    const error = failure(
      await receive([
        { productId: goods.id, quantity: '1.250' },
        { productId: goods.id, quantity: '0' },
        { productId: goods.id, quantity: 'mult' },
      ]),
    )
    expect(error.fields?.['lines.0.quantity']).toBe('Nu e clar cât e „1.250”: scrie 1250 sau 1,25.')
    expect(error.fields?.['lines.1.quantity']).toBe('Scrie cantitatea, de exemplu 20 sau 2,5.')
    expect(error.fields?.['lines.2.quantity']).toBe('Scrie cantitatea, de exemplu 20 sau 2,5.')
    expect(failure(await receive([])).fields?.lines).toBe('Adaugă cel puțin un rând.')
  })
})

describe('inventar', () => {
  it('scrie diferența față de ce scria; 0 dacă se potrivește (și atunci locul e numărat)', async () => {
    const lumber = await newLumber()
    await receive([{ productId: lumber.id, lengthId: lumber.length[3], quantity: 10 }])
    expect((await stockOf(lumber.id, lumber.length[3])).counted).toBe(false)

    const result = data(
      await countStock(contextFor(db, depozit), {
        lines: [
          { productId: lumber.id, lengthId: lumber.length[3], counted: '7' },
          { productId: lumber.id, lengthId: lumber.length[4], counted: '0' },
          { productId: lumber.id, lengthId: lumber.length[5], counted: 12 },
        ],
        note: 'Numărătoare de test',
      }),
    )
    expect(result.lines.map((line) => [line.before, line.after, line.delta])).toEqual([
      [10, 7, -3],
      [0, 0, 0],
      [0, 12, 12],
    ])
    const rows = await db.select().from(stockMovements).where(eq(stockMovements.productId, lumber.id)).orderBy(asc(stockMovements.id))
    expect(rows.filter((row) => row.kind === 'inventar').map((row) => [row.quantity, row.countedQuantity])).toEqual([
      [-3, 7],
      [0, 0],
      [12, 12],
    ])
    const item = data(await getStockProduct(contextFor(db, depozit), lumber.id))
    expect(item.rows.map((row) => [row.lengthM, row.quantity, row.counted])).toEqual([
      [3, 7, true],
      [4, 0, true],
      [5, 12, true],
    ])
    expect(item.flags.uncounted).toBe(0)
  })

  it('un loc de două ori: refuzat; bucăți întregi la cherestea', async () => {
    const lumber = await newLumber()
    const twice = failure(
      await countStock(contextFor(db, depozit), {
        lines: [
          { productId: lumber.id, lengthId: lumber.length[3], counted: 1 },
          { productId: lumber.id, lengthId: lumber.length[3], counted: 2 },
        ],
      }),
    )
    expect(twice.fields?.['lines.1.counted']).toMatch(/de două ori/)
    const half = failure(
      await countStock(contextFor(db, depozit), { lines: [{ productId: lumber.id, lengthId: lumber.length[3], counted: '1,5' }] }),
    )
    expect(half.fields?.['lines.0.counted']).toBe('Cheresteaua se numără în bucăți întregi.')
  })
})

describe('anulare', () => {
  it('scrie opusul o singură dată; o anulare nu se anulează; un inventar fără diferență n-are ce anula', async () => {
    const goods = await newGoods()
    const received = data(await receive([{ productId: goods.id, quantity: 8 }]))
    const ctx = contextFor(db, depozit)
    const reversed = data(await reverseStockMovement(ctx, { movementId: received.movementIds[0], note: 'Greșeală' }))
    expect(reversed).toMatchObject({ label: goods.title, quantity: -8, unit: 'sac' })
    expect((await stockOf(goods.id)).quantity).toBe(0)
    const [undo] = await db.select().from(stockMovements).where(eq(stockMovements.id, reversed.movementId))
    expect(undo).toMatchObject({ kind: 'anulare', quantity: -8, reversesId: received.movementIds[0], note: 'Greșeală' })

    const again = failure(await reverseStockMovement(ctx, { movementId: received.movementIds[0] }))
    expect(again.code).toBe('conflict')
    expect(again.message).toMatch(/deja anulată/)
    expect(failure(await reverseStockMovement(ctx, { movementId: reversed.movementId })).message).toMatch(/nu se mai anulează/)

    const counted = data(await countStock(ctx, { lines: [{ productId: goods.id, counted: 0 }] }))
    expect(failure(await reverseStockMovement(ctx, { movementId: counted.movementIds[0] })).message).toMatch(/nu e nimic de anulat/)
    expect(failure(await reverseStockMovement(ctx, { movementId: 2_000_000_000 })).code).toBe('not_found')
    expect(failure(await reverseStockMovement(ctx, { movementId: 'abc' })).code).toBe('invalid')
  })

  it('un inventar anulat: locul redevine nenumărat; două anulări în aceeași clipă: una trece', async () => {
    const goods = await newGoods()
    const ctx = contextFor(db, depozit)
    const counted = data(await countStock(ctx, { lines: [{ productId: goods.id, counted: 5 }] }))
    expect((await stockOf(goods.id)).counted).toBe(true)
    const results = await Promise.all([
      reverseStockMovement(ctx, { movementId: counted.movementIds[0] }),
      reverseStockMovement(ctx, { movementId: counted.movementIds[0] }),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok).map((result) => !result.ok && result.error.code)).toEqual(['conflict'])
    expect(await stockOf(goods.id)).toMatchObject({ quantity: 0, counted: false, hasMovements: true })
  })

  it('pe o lungime scoasă de la produs: marfă nouă nu; anulare, ieșire și inventar da; rândul pleacă la stoc 0', async () => {
    const lumber = await newLumber([3, 4])
    const ctx = contextFor(db, depozit)
    const received = data(await receive([{ productId: lumber.id, lengthId: lumber.length[4], quantity: 6 }]))
    const second = data(await receive([{ productId: lumber.id, lengthId: lumber.length[4], quantity: 4 }]))
    const product = data(await getProduct(ctx, lumber.id))
    data(await updateProduct(ctx, { ...productToForm(product), id: lumber.id, version: product.version, lengthsM: [3] }))

    const blocked = failure(await receive([{ productId: lumber.id, lengthId: lumber.length[4], quantity: 1 }]))
    expect(blocked.fields?.['lines.0.lengthId']).toMatch(/a fost scoasă de la produs/)
    data(await reverseStockMovement(ctx, { movementId: received.movementIds[0] }))
    // 4 bucăți rămase pe lungimea scoasă: se văd (și în căutarea pentru formulare), fără să ceară numărare.
    const withStock = data(await getStockProduct(ctx, lumber.id))
    expect(withStock.rows.map((row) => [row.lengthM, row.lengthArchived, row.quantity])).toEqual([
      [3, false, 0],
      [4, true, 4],
    ])
    expect(withStock.flags.uncounted).toBe(1)
    const [picked] = data(await searchStockProducts(ctx, null, { ids: [lumber.id] }))
    expect(picked!.lengths.map((length) => [length.lengthM, length.archived, length.quantity])).toEqual([
      [3, false, 0],
      [4, true, 4],
    ])

    data(await issueStock(ctx, { lines: [{ productId: lumber.id, lengthId: lumber.length[4], quantity: 1 }] }))
    data(await countStock(ctx, { lines: [{ productId: lumber.id, lengthId: lumber.length[4], counted: 0, expected: 3 }] }))
    // Golită: rândul și lungimea din căutare pleacă.
    expect(data(await getStockProduct(ctx, lumber.id)).rows.map((row) => row.lengthM)).toEqual([3])
    const [after] = data(await searchStockProducts(ctx, null, { ids: [lumber.id] }))
    expect(after!.lengths.map((length) => length.lengthM)).toEqual([3])
    expect(second.movementIds).toHaveLength(1)
  })
})

describe('stocul minim', () => {
  it('pus, schimbat, scos, cu versiunea văzută și cu istoric pe produs', async () => {
    const lumber = await newLumber()
    const ctx = contextFor(db, depozit)
    const created = data(await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[4], minQuantity: '10' }))
    expect(created).toEqual({ removed: false, version: 1 })
    // Fără versiune, peste un minim care există: cineva l-a pus între timp.
    expect(failure(await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[4], minQuantity: 12 })).code).toBe(
      'conflict',
    )
    const updated = data(
      await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[4], minQuantity: 20, version: created.version }),
    )
    expect(updated.version).toBe(2)
    expect(
      failure(await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[4], minQuantity: '', version: 1 })).code,
    ).toBe('conflict')
    expect(data(await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[4], minQuantity: '', version: 2 }))).toEqual({
      removed: true,
      version: null,
    })
    expect(
      failure(await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[4], minQuantity: '2,5' })).fields,
    ).toEqual({ minQuantity: 'Cheresteaua se numără în bucăți întregi.' })
    expect(failure(await setStockMinimum(ctx, { productId: lumber.id, minQuantity: 5 })).fields).toEqual({ lengthId: 'Alege lungimea.' })

    const rows = await auditRows(db, 'stock', lumber.id)
    expect(rows.map((row) => [row.action, row.summary, row.actorId])).toEqual([
      ['create', 'A pus stocul minim la 4 m: 10 buc.', depozit.id],
      ['update', 'A schimbat stocul minim la 4 m: 10 buc. → 20 buc.', depozit.id],
      ['delete', 'A scos stocul minim la 4 m (era 20 buc.).', depozit.id],
    ])
    // Istoricul îl vede oricine are „Vede” la Stoc.
    expect(data(await listHistory(contextFor(db, vanzari), { entity: 'stock', entityId: lumber.id })).total).toBe(3)
  })

  it('„Sub minim”, „Doar ce trebuie comandat” și „De făcut azi”; un loc fără mișcări nu e sub minim', async () => {
    const lumber = await newLumber([3, 4])
    const goods = await newGoods('sac')
    const ctx = contextFor(db, depozit)
    data(await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[3], minQuantity: 10 }))
    data(await setStockMinimum(ctx, { productId: lumber.id, lengthId: lumber.length[4], minQuantity: 10 }))
    data(await setStockMinimum(ctx, { productId: goods.id, minQuantity: '5' }))
    await receive([
      { productId: lumber.id, lengthId: lumber.length[3], quantity: 4 },
      { productId: goods.id, quantity: 5 },
    ])
    const item = data(await getStockProduct(ctx, lumber.id))
    expect(item.rows.map((row) => [row.lengthM, row.quantity, row.underMinimum, row.minimum?.quantity])).toEqual([
      [3, 4, true, 10],
      [4, 0, false, 10],
    ])
    expect((await stockOf(goods.id)).underMinimum).toBe(false)

    const toOrder = data(await listStock(ctx, { search: lumber.title, view: 'comandat' }))
    expect(toOrder.items.map((entry) => entry.productId)).toEqual([lumber.id])
    expect(data(await listStock(ctx, { search: goods.title, view: 'comandat' })).total).toBe(0)

    const todo = (await stockTodo(ctx))!
    expect(todo.href).toBe('/stoc?arata=comandat')
    expect(todo.count).toBeGreaterThanOrEqual(1)
    expect(todo.items.find((entry) => entry.productId === lumber.id)).toMatchObject({
      label: `${lumber.title} · 3 m`,
      text: '4 buc. din minim 10 buc.',
      href: `/stoc/${lumber.id}`,
    })

    // O lungime scoasă de la produs nu mai cere nimic.
    const before = todo.count
    const product = data(await getProduct(ctx, lumber.id))
    data(await updateProduct(ctx, { ...productToForm(product), id: lumber.id, version: product.version, lengthsM: [4] }))
    expect((await stockTodo(ctx))!.count).toBe(before - 1)
    expect(data(await listStock(ctx, { search: lumber.title, view: 'comandat' })).total).toBe(0)
  })
})

describe('lista', () => {
  it('caută fără diacritice, pe categorie; negativ și nenumărat; produsele scoase din vânzare doar cu mișcări', async () => {
    const category = await insertCategory(db)
    const word = unique('Șipcă').split(' ')[1]!
    const lumber = await newLumber([2, 3], { title: `Șipcă ${word}`, categoryId: String(category.id) })
    const goods = await newGoods('sac', { title: `Ciment ${word}`, categoryId: String(category.id) })
    const ctx = contextFor(db, depozit)

    const all = data(await listStock(ctx, { search: `sipca ${word}` }))
    expect(all).toMatchObject({ total: 1, limit: 200 })
    expect(all.items[0]).toMatchObject({ productId: lumber.id, unit: 'buc', total: { quantity: 0, volumeM3: 0 } })
    expect(all.items[0]!.flags).toEqual({ underMinimum: 0, negative: 0, uncounted: 2 })
    expect(data(await listStock(ctx, { categoryId: category.id })).items.map((item) => item.productId).sort()).toEqual(
      [lumber.id, goods.id].sort(),
    )

    await issueStock(ctx, { lines: [{ productId: goods.id, quantity: 1 }] })
    await countStock(ctx, {
      lines: [
        { productId: lumber.id, lengthId: lumber.length[2], counted: 10 },
        { productId: lumber.id, lengthId: lumber.length[3], counted: 4 },
      ],
    })
    expect(data(await listStock(ctx, { categoryId: category.id, view: 'negativ' })).items.map((item) => item.productId)).toEqual([
      goods.id,
    ])
    expect(data(await listStock(ctx, { categoryId: category.id, view: 'nenumarat' })).items.map((item) => item.productId)).toEqual([
      goods.id,
    ])
    const counted = data(await getStockProduct(ctx, lumber.id))
    // 5 × 15 cm: 10 × 2 m = 0,15 m³, 4 × 3 m = 0,09 m³.
    expect(counted.total).toEqual({ quantity: 14, volumeM3: 0.24 })

    // Scos din vânzare: rămâne în listă doar cât are mișcări.
    const idle = await newGoods('sac', { categoryId: String(category.id) })
    for (const id of [goods.id, idle.id]) {
      const product = data(await getProduct(ctx, id))
      data(await archiveProduct(ctx, { id, version: product.version }))
    }
    const listed = data(await listStock(ctx, { categoryId: category.id }))
    expect(Object.fromEntries(listed.items.map((item) => [item.productId, item.archived]))).toEqual({
      [lumber.id]: false,
      [goods.id]: true,
    })
    // Scos din vânzare: nu mai cere numărare.
    expect(listed.items.find((item) => item.productId === goods.id)!.flags.uncounted).toBe(0)
  })
})

describe('mișcările', () => {
  it('filtre după produs, fel și zi (din București); furnizorul și cererea doar cu dreptul lor', async () => {
    const goods = await newGoods()
    const [supplier] = await db
      .insert(suppliers)
      .values({ name: unique('Furnizor mișcări'), nameKey: unique('furnizor miscari'), slug: slugify(unique('furnizor-miscari')) })
      .returning({ id: suppliers.id })
    const request = await insertRequest([])
    // 22:30 UTC pe 28 = 00:30 pe 29 în București.
    const lateNight = new Date('2026-11-28T22:30:00Z')
    data(await receiveStock(contextFor(db, depozit, lateNight), { lines: [{ productId: goods.id, quantity: 4 }], supplierId: supplier!.id }))
    data(await issueStock(contextFor(db, depozit), { lines: [{ productId: goods.id, quantity: 1 }], requestId: request.id }))

    const ctx = contextFor(db, depozit)
    const mine = data(await listStockMovements(ctx, { productId: goods.id }))
    expect(mine.items.map((item) => [item.kind, item.quantity, item.unit, item.createdByName])).toEqual([
      ['iesire', -1, 'sac', 'Test local'],
      ['intrare', 4, 'sac', 'Test local'],
    ])
    expect(mine.items[1]!.supplierName).not.toBeNull()
    expect(mine.items[0]!.request).toEqual({ id: request.id, name: request.name })
    expect(mine.items.every((item) => item.reversible)).toBe(true)

    expect(data(await listStockMovements(ctx, { productId: goods.id, kind: 'intrare' })).total).toBe(1)
    expect(data(await listStockMovements(ctx, { productId: goods.id, from: '2026-11-29', to: '2026-11-29' })).total).toBe(2)
    expect(data(await listStockMovements(ctx, { productId: goods.id, from: '2026-11-28', to: '2026-11-28' })).total).toBe(0)
    expect(data(await listStockMovements(ctx, { productId: 'abc' })).total).toBe(0)
    expect(data(await listStockMovements(ctx, { requestId: request.id })).total).toBe(1)

    // Vânzări nu are „Vede” la Furnizori; un coleg doar cu Stoc nu vede cererile.
    const forSales = data(await listStockMovements(contextFor(db, vanzari), { productId: goods.id }))
    expect(forSales.items.map((item) => item.supplierName)).toEqual([null, null])
    const forAdder = data(await listStockMovements(contextFor(db, adder), { productId: goods.id }))
    expect(forAdder.items.map((item) => item.request)).toEqual([null, null])
  })
})

describe('scade marfa unei cereri', () => {
  it('rândurile care se potrivesc vin completate; restul spun de ce nu; ce s-a scos deja', async () => {
    const lumber = await newLumber([3, 4])
    const goods = await newGoods('sac')
    const request = await insertRequest([
      { kind: 'lumber', productId: lumber.id, label: 'Dulap 4 m', lengthM: 4, quantity: 12 },
      { kind: 'lumber', productId: lumber.id, label: 'Dulap 7 m', lengthM: 7, quantity: 2 },
      { kind: 'product', productId: goods.id, label: 'Ciment', quantity: 3, unit: 'sac' },
      { kind: 'product', productId: goods.id, label: 'Ciment vrac', quantity: 50, unit: 'kg' },
      { kind: 'product', productId: null, label: 'Cuie 100 mm', quantity: 2, unit: 'kg' },
    ])
    const ctx = contextFor(db, depozit)
    const lines = data(await requestLinesForStock(ctx, request.id))
    expect(lines.request).toMatchObject({ id: request.id, stage: 'castigata' })
    expect(lines.lines.map((line) => [line.label, line.product?.id ?? null, line.lengthId, line.quantity, line.problem === null])).toEqual([
      ['Dulap 4 m', lumber.id, lumber.length[4], 12, true],
      ['Dulap 7 m', lumber.id, null, 2, false],
      ['Ciment', goods.id, null, 3, true],
      ['Ciment vrac', goods.id, null, null, false],
      ['Cuie 100 mm', null, null, null, false],
    ])
    expect(lines.lines[1]!.problem).toMatch(/7 m nu e la produs/)
    expect(lines.lines[3]!.problem).toMatch(/În cerere e în kg, stocul se ține în sac/)
    expect(lines.alreadyIssued).toEqual([])

    const issued = data(
      await issueStock(ctx, {
        requestId: request.id,
        lines: [
          { productId: lumber.id, lengthId: lumber.length[4], quantity: 12 },
          { productId: goods.id, quantity: 3 },
        ],
      }),
    )
    const after = data(await requestLinesForStock(ctx, request.id))
    expect(after.alreadyIssued.map((row) => [row.label, row.text])).toEqual(
      expect.arrayContaining([
        [`${lumber.title} · 4 m`, '12 buc.'],
        [goods.title, '3 sac'],
      ]),
    )
    const found = data(await searchRequestsForStock(ctx, `#${request.id}`))
    expect(found.find((row) => row.id === request.id)).toMatchObject({ lineCount: 5, issued: true })

    // Anulată, ieșirea nu mai contează ca scoasă.
    for (const id of issued.movementIds) data(await reverseStockMovement(ctx, { movementId: id }))
    expect(data(await requestLinesForStock(ctx, request.id)).alreadyIssued).toEqual([])
    expect(data(await searchRequestsForStock(ctx, String(request.id))).find((row) => row.id === request.id)?.issued).toBe(false)
    expect(failure(await requestLinesForStock(ctx, 'x')).code).toBe('not_found')
  })
})

describe('căutarea de produse pentru formulare', () => {
  it('doar cele în vânzare, cu lungimile de acum și stocul fiecăreia', async () => {
    const word = unique('Rigla').split(' ')[1]!
    const lumber = await newLumber([2, 3], { title: `Riglă ${word}` })
    await receive([{ productId: lumber.id, lengthId: lumber.length[3], quantity: 7 }])
    const [found] = data(await searchStockProducts(contextFor(db, vanzari), `rigla ${word}`))
    expect(found).toMatchObject({ id: lumber.id, unit: 'buc', archived: false })
    expect(found!.lengths.map((length) => [length.lengthM, length.quantity])).toEqual([
      [2, 0],
      [3, 7],
    ])
    expect(data(await searchStockProducts(contextFor(db, vanzari), ''))).toEqual([])
    expect(data(await searchStockProducts(contextFor(db, vanzari), null, { ids: [lumber.id, 'x'] })).map((p) => p.id)).toEqual([
      lumber.id,
    ])
  })
})

describe('în aceeași clipă', () => {
  it('inventarul și intrările simultane: inventarul scrie diferența față de tot ce era înaintea lui', async () => {
    const goods = await newGoods('kg')
    await receive([{ productId: goods.id, quantity: 10 }])
    const ctx = contextFor(db, depozit)
    const results = await Promise.all([
      receiveStock(ctx, { lines: [{ productId: goods.id, quantity: 1 }] }),
      countStock(ctx, { lines: [{ productId: goods.id, counted: 50 }] }),
      receiveStock(ctx, { lines: [{ productId: goods.id, quantity: 2 }] }),
    ])
    expect(results.every((result) => result.ok)).toBe(true)
    const counted = data(results[1] as Result<{ movementIds: number[] }>).movementIds[0]!
    const upTo = await db
      .select()
      .from(stockMovements)
      .where(and(eq(stockMovements.productId, goods.id), lte(stockMovements.id, counted)))
    const sumUpTo = upTo.reduce((sum, row) => sum + row.quantity, 0)
    expect(sumUpTo).toBe(50)
    const later = (await db.select().from(stockMovements).where(eq(stockMovements.productId, goods.id))).filter((row) => row.id > counted)
    expect((await stockOf(goods.id)).quantity).toBe(50 + later.reduce((sum, row) => sum + row.quantity, 0))
  })

  it('două scrieri cu aceleași produse în ordine inversă nu se blochează una pe alta', async () => {
    const a = await newGoods()
    const b = await newGoods()
    const ctx = contextFor(db, admin)
    const results = await Promise.all([
      receiveStock(ctx, { lines: [{ productId: a.id, quantity: 1 }, { productId: b.id, quantity: 1 }] }),
      receiveStock(ctx, { lines: [{ productId: b.id, quantity: 2 }, { productId: a.id, quantity: 2 }] }),
      issueStock(ctx, { lines: [{ productId: b.id, quantity: 1 }, { productId: a.id, quantity: 1 }] }),
    ])
    expect(results.every((result) => result.ok)).toBe(true)
    expect((await stockOf(a.id)).quantity).toBe(2)
    expect((await stockOf(b.id)).quantity).toBe(2)
  })
})
