import type { Db } from '@mateka/db'
import { AUDIT_ENTITIES, type AuditEntity } from '@mateka/db/values'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { writeAudit } from '../src/audit'
import { productToForm } from '../src/forms/products'
import type { Actor } from '../src/services/context'
import { describeChanges, HISTORY_ACCESS, listHistory, SYSTEM_ACTOR } from '../src/services/history'
import { createProduct, getProduct, updateProduct } from '../src/services/products'
import { contextFor, createTestUser, testDb } from './helpers'
import { insertCategory, productForm } from './products-fixtures'

let db: Db
let depozit: Actor
let vanzari: Actor

const at = (minute: number) => new Date(Date.UTC(2026, 10, 29, 8, minute))

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
})

afterAll(async () => {
  await db.$client.end()
})

describe('describeChanges', () => {
  it('spune câmpurile cunoscute în cuvinte; sare peste textele lungi și cheile necunoscute', () => {
    expect(
      describeChanges({
        priceBani: { from: 145_000, to: 150_050 },
        published: { from: false, to: true },
        availability: { from: 'in_stock', to: 'on_request' },
        saleMode: { from: 'quote', to: 'price' },
        lengthsM: { from: [3, 4], to: [3, 4, 6.5] },
        categoryId: { from: null, to: { id: 3, name: 'Cherestea › Dulap' } },
        archivedAt: { from: null, to: '2026-11-29T10:00:00.000Z' },
        descriptionHtml: { from: '<p>a</p>', to: `<p>${'b'.repeat(200)}</p>` },
        ceva: { from: 1, to: 2 },
      }),
    ).toEqual([
      'Prețul: 1.450,00 lei → 1.500,50 lei',
      'Se vede pe site: nu → da',
      'Îl aveți: În depozit → Doar la cerere',
      'Ce vede clientul: „Cere ofertă” (fără preț) → Prețul',
      'Lungimile: 3 m, 4 m → 3 m, 4 m, 6,5 m',
      'Categoria: — → Cherestea › Dulap',
      'În vânzare: da → nu',
    ])
    expect(describeChanges(null)).toEqual([])
  })
})

describe('listHistory', () => {
  it('cele mai noi primele, cu numele colegului și „Automat” pentru sistem', async () => {
    const ctx = contextFor(db, depozit, at(10))
    const category = await insertCategory(db)
    const created = await createProduct(ctx, productForm({ categoryId: String(category.id) }))
    if (!created.ok) throw new Error('n-a mers adăugarea')
    const fetched = await getProduct(ctx, created.data.id)
    if (!fetched.ok) throw new Error('lipsește')
    const updated = await updateProduct(contextFor(db, depozit, at(15)), {
      ...productToForm(fetched.data),
      saleMode: 'price',
      price: '12,50',
      id: created.data.id,
      version: 1,
    })
    expect(updated.ok).toBe(true)
    await writeAudit(db, {
      actorId: null,
      entity: 'product',
      entityId: created.data.id,
      action: 'update',
      summary: 'Importul a schimbat disponibilitatea.',
      changes: { availability: { from: 'in_stock', to: 'on_order' } },
      at: at(20),
    })

    const history = await listHistory(contextFor(db, vanzari), { entity: 'product', entityId: created.data.id })
    if (!history.ok) throw new Error(JSON.stringify(history.error))
    expect(history.data.total).toBe(3)
    expect(history.data.items.map((item) => [item.actorName, item.summary])).toEqual([
      [SYSTEM_ACTOR, 'Importul a schimbat disponibilitatea.'],
      ['Test local', 'A schimbat ce vede clientul la preț și prețul.'],
      ['Test local', expect.stringMatching(/^A adăugat produsul/)],
    ])
    expect(history.data.items[1]!.details).toEqual([
      'Ce vede clientul: „Cere ofertă” (fără preț) → Prețul',
      'Prețul: — → 12,50 lei',
    ])
    expect(history.data.items[0]!.at).toEqual(at(20))
    expect(history.data.items[2]!.details).toEqual([])

    const limited = await listHistory(contextFor(db, depozit), {
      entity: 'product',
      entityId: created.data.id,
      limit: 1,
    })
    expect(limited.ok && [limited.data.items.length, limited.data.total, limited.data.limit]).toEqual([1, 3, 1])
  })

  it('dreptul vine din felul lucrului, nu din ce spune cel care cheamă', async () => {
    const admin = await createTestUser(db, { role: 'admin' })
    const vede = await createTestUser(db, { role: 'vede' })
    const expectAccess = async (actor: Actor | null, entity: string, allowed: boolean) => {
      const result = await listHistory(contextFor(db, actor), { entity: entity as AuditEntity, entityId: 1 })
      expect(result.ok, `${actor?.role ?? 'fără cont'} ${entity}`).toBe(allowed)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
    // Vânzări: produse, categorii, mărci, clienți, cereri; nu furnizori, setări, echipa.
    for (const [entity, allowed] of [
      ['product', true],
      ['category', true],
      ['brand', true],
      ['customer', true],
      ['quote_request', true],
      ['supplier', false],
      ['site_settings', false],
      ['user', false],
    ] as const) {
      await expectAccess(vanzari, entity, allowed)
    }
    // Depozit: catalogul și furnizorii, cererile doar le vede; nu clienții.
    await expectAccess(depozit, 'supplier', true)
    await expectAccess(depozit, 'customer', false)
    // „Doar se uită” vede tot, în afară de Echipa (conturi, drepturi, emailuri).
    await expectAccess(vede, 'site_settings', true)
    await expectAccess(vede, 'user', false)
    await expectAccess(admin, 'user', true)
    // Fără cont, sau un fel necunoscut: forbidden.
    await expectAccess(null, 'product', false)
    await expectAccess(admin, 'nimic', false)
    await expectAccess(admin, '__proto__', false)
  })

  it('fiecare fel de lucru are un drept', () => {
    expect(Object.keys(HISTORY_ACCESS).sort()).toEqual([...AUDIT_ENTITIES].sort())
  })
})
