import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { auditLog, products, suppliers } from '@mateka/db/schema'
import { and, eq, inArray } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import {
  createSupplier,
  deleteSupplier,
  getSupplier,
  listSuppliers,
  SUPPLIER_CONFLICT,
  updateSupplier,
} from '../src/services/suppliers'
import { contextFor, createTestUser, testDb, unique } from './helpers'

let db: Db
let depozit: Actor
let vede: Actor
let vanzari: Actor

const form = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Furnizor test'),
  website: '',
  importSource: 'none',
  contact: '',
  notes: '',
  ...overrides,
})

const auditRows = (entityId: number) =>
  db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'supplier'), eq(auditLog.entityId, String(entityId))))
    .orderBy(auditLog.id)

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  vede = await createTestUser(db, { role: 'vede' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
})

afterAll(async () => {
  await db.$client.end()
})

describe('drepturi', () => {
  it('fără cont sau fără drept la furnizori: forbidden la orice', async () => {
    for (const actor of [null, vanzari]) {
      const ctx = contextFor(db, actor)
      for (const result of [
        await listSuppliers(ctx),
        await getSupplier(ctx, 1),
        await createSupplier(ctx, form()),
        await updateSupplier(ctx, { ...form(), id: 1, version: 1 }),
        await deleteSupplier(ctx, { id: 1, version: 1 }),
      ]) {
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.error.code).toBe('forbidden')
      }
    }
  })

  it('„Doar se uită” vede lista, dar nu poate adăuga și nu se scrie nimic', async () => {
    const ctx = contextFor(db, vede)
    expect((await listSuppliers(ctx)).ok).toBe(true)
    const name = unique('Nu se scrie')
    const result = await createSupplier(ctx, form({ name }))
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'forbidden',
        message: 'Îți lipsește dreptul „Adaugă” la Furnizori. Cere-i unui administrator să ți-l dea.',
      },
    })
    expect(await db.select().from(suppliers).where(eq(suppliers.name, name))).toHaveLength(0)
  })

  it('un cont oprit nu poate nimic, chiar dacă are bifele', async () => {
    const result = await listSuppliers(contextFor(db, { ...depozit, active: false }))
    expect(result.ok).toBe(false)
  })
})

describe('intrare nevalidă', () => {
  it('mesaje în română, pe câmp', async () => {
    const ctx = contextFor(db, depozit)
    const result = await createSupplier(ctx, {
      name: '   ',
      website: 'nu e site',
      importSource: 'telepatie',
      contact: 5,
      notes: 'x'.repeat(5001),
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('invalid')
    expect(result.error.message).toBe('Verifică ce e marcat cu roșu și încearcă din nou.')
    expect(result.error.fields).toEqual({
      name: 'Scrie numele furnizorului.',
      website: 'Adresa site-ului nu arată bine. Scrie-o ca www.exemplu.ro.',
      importSource: 'Alege de unde vin produsele lor.',
      contact: 'Contactul trebuie scris ca text.',
      notes: 'Notele sunt prea lungi: cel mult 5000 de caractere.',
    })
  })

  it('fără id sau versiune la schimbare', async () => {
    const result = await updateSupplier(contextFor(db, depozit), form())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('invalid')
  })

  it('un id care nu există: not_found', async () => {
    const ctx = contextFor(db, depozit)
    for (const result of [
      await getSupplier(ctx, 999_999),
      await getSupplier(ctx, 'abc'),
      await updateSupplier(ctx, { ...form(), id: 999_999, version: 1 }),
      await deleteSupplier(ctx, { id: 999_999, version: 1 }),
    ]) {
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('not_found')
    }
  })

  it('id-uri prea mari sau ciudate: not_found / invalid, nu eroare din Postgres', async () => {
    const ctx = contextFor(db, depozit)
    for (const id of ['99999999999', 2_147_483_648, '-1', '1e3', ' 1', 1.5, 0, null]) {
      const result = await getSupplier(ctx, id)
      expect(result.ok, String(id)).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('not_found')
    }
    const update = await updateSupplier(ctx, { ...form(), id: '99999999999', version: 1 })
    expect(update.ok).toBe(false)
    if (!update.ok) expect(update.error.code).toBe('invalid')
    const remove = await deleteSupplier(ctx, { id: 99_999_999_999, version: 1 })
    expect(remove.ok).toBe(false)
    if (!remove.ok) expect(remove.error.code).toBe('invalid')
  })

  it('un nume doar din semne nu trece', async () => {
    const result = await createSupplier(contextFor(db, depozit), form({ name: '***' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.fields?.name).toBe('Numele trebuie să aibă și litere sau cifre.')
  })
})

describe('adăugare, căutare, schimbare, ștergere', () => {
  it('adaugă, cu text de căutare fără diacritice, adresă din nume și istoric', async () => {
    const ctx = contextFor(db, depozit)
    const name = `Depozitul Țărănesc ${randomUUID().slice(0, 4)}`
    const created = await createSupplier(ctx, form({ name, website: 'www.taranesc.ro', importSource: 'file', contact: 'Ion' }))
    expect(created.ok).toBe(true)
    if (!created.ok) return

    const [row] = await db.select().from(suppliers).where(eq(suppliers.id, created.data.id))
    expect(row).toMatchObject({
      name,
      website: 'https://www.taranesc.ro',
      importSource: 'file',
      contact: 'Ion',
      notes: null,
      version: 1,
      createdAt: ctx.now,
    })
    expect(row!.slug).toMatch(/^depozitul-taranesc-/)
    expect(row!.searchText).toContain('depozitul taranesc')

    const audit = await auditRows(created.data.id)
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorId: depozit.id, action: 'create', summary: `A adăugat furnizorul „${name}”.` })

    expect(row!.nameKey).toBe(name.toLowerCase().replace('ț', 't').replace(/ă/g, 'a'))

    const found = await listSuppliers(ctx, { search: 'TARANESC www' })
    expect(found.ok && found.data.items.map((s) => s.id)).toContain(created.data.id)
    expect(found.ok && found.data.total).toBeGreaterThanOrEqual(1)
    expect(found.ok && found.data.limit).toBe(500)
    const notFound = await listSuppliers(ctx, { search: 'taranesc lipsa' })
    expect(notFound.ok && notFound.data.items.map((s) => s.id)).not.toContain(created.data.id)
    expect(notFound.ok && notFound.data.total).toBe(0)
  })

  it('refuză același nume (fără diacritice, alte litere mari)', async () => {
    const ctx = contextFor(db, depozit)
    const name = unique('Cherestea Șipot')
    expect((await createSupplier(ctx, form({ name }))).ok).toBe(true)
    const again = await createSupplier(ctx, form({ name: name.toUpperCase().replace('Ș', 'S') }))
    expect(again.ok).toBe(false)
    if (!again.ok) {
      expect(again.error.code).toBe('conflict')
      expect(again.error.fields?.name).toMatch(/^Există deja „/)
    }
  })

  it('refuză și la schimbare un nume care e deja al altuia', async () => {
    const ctx = contextFor(db, depozit)
    const taken = unique('Ocupat')
    expect((await createSupplier(ctx, form({ name: taken }))).ok).toBe(true)
    const other = await createSupplier(ctx, form())
    if (!other.ok) throw new Error('n-a mers adăugarea')
    const result = await updateSupplier(ctx, { ...form({ name: taken.toLowerCase() }), id: other.data.id, version: 1 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('conflict')
  })

  it('schimbă cu versiunea văzută; versiunea veche dă conflict', async () => {
    const ctx = contextFor(db, depozit)
    const created = await createSupplier(ctx, form())
    if (!created.ok) throw new Error('n-a mers adăugarea')
    const id = created.data.id

    const first = await updateSupplier(ctx, { ...form({ name: unique('Nume nou'), notes: 'Plată la 30 de zile' }), id, version: 1 })
    expect(first).toEqual({ ok: true, data: { id, version: 2 } })

    // Al doilea coleg avea pagina deschisă de dinainte (versiunea 1).
    const stale = await updateSupplier(ctx, { ...form({ notes: 'Altceva' }), id, version: 1 })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: SUPPLIER_CONFLICT } })
    expect(SUPPLIER_CONFLICT).toBe('Altcineva a schimbat furnizorul între timp. Reîncarcă pagina.')

    const audit = await auditRows(id)
    expect(audit.map((row) => row.action)).toEqual(['create', 'update'])
    expect(audit[1]!.summary).toMatch(/: numele, notele\.$/)
    expect(audit[1]!.changes).toMatchObject({ notes: { from: null, to: 'Plată la 30 de zile' } })
  })

  it('fără nicio schimbare: aceeași versiune, fără rând în istoric', async () => {
    const ctx = contextFor(db, depozit)
    const values = form()
    const created = await createSupplier(ctx, values)
    if (!created.ok) throw new Error('n-a mers adăugarea')
    const same = await updateSupplier(ctx, { ...values, id: created.data.id, version: 1 })
    expect(same).toEqual({ ok: true, data: { id: created.data.id, version: 1 } })
    expect(await auditRows(created.data.id)).toHaveLength(1)
  })

  it('șterge; produsele lui rămân, fără furnizor', async () => {
    const ctx = contextFor(db, depozit)
    const created = await createSupplier(ctx, form())
    if (!created.ok) throw new Error('n-a mers adăugarea')
    const id = created.data.id
    const [product] = await db
      .insert(products)
      .values({ title: 'Produs test', slug: `produs-test-${randomUUID()}`, supplierId: id })
      .returning({ id: products.id })

    const fetched = await getSupplier(ctx, id)
    expect(fetched.ok && fetched.data.productCount).toBe(1)

    const stale = await deleteSupplier(ctx, { id, version: 7 })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: SUPPLIER_CONFLICT } })
    const withoutVersion = await deleteSupplier(ctx, { id })
    expect(withoutVersion.ok).toBe(false)
    if (!withoutVersion.ok) expect(withoutVersion.error.code).toBe('invalid')
    expect((await getSupplier(ctx, id)).ok).toBe(true)

    const deleted = await deleteSupplier(ctx, { id, version: 1 })
    expect(deleted.ok && deleted.data.unlinkedProducts).toBe(1)
    const [after] = await db.select({ supplierId: products.supplierId }).from(products).where(eq(products.id, product!.id))
    expect(after!.supplierId).toBeNull()
    const audit = await auditRows(id)
    expect(audit.at(-1)).toMatchObject({ action: 'delete', actorId: depozit.id })
    expect(audit.at(-1)!.summary).toMatch(/Un produs a rămas fără furnizor\.$/)
    // Istoricul păstrează ce date avea și ce produse erau legate de el.
    expect(audit.at(-1)!.changes).toMatchObject({
      productIds: { from: [product!.id], to: [] },
      importSource: { from: 'none', to: null },
    })
  })
})

describe('doi colegi în aceeași clipă', () => {
  it('două salvări cu aceeași versiune: exact una trece, cealaltă primește conflict', async () => {
    const ctx = contextFor(db, depozit)
    const created = await createSupplier(ctx, form())
    if (!created.ok) throw new Error('n-a mers adăugarea')
    const id = created.data.id
    const results = await Promise.all([
      updateSupplier(ctx, { ...form({ notes: 'Prima' }), id, version: 1 }),
      updateSupplier(ctx, { ...form({ notes: 'A doua' }), id, version: 1 }),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok && r.error.code === 'conflict')).toHaveLength(1)
    const [row] = await db.select({ version: suppliers.version }).from(suppliers).where(eq(suppliers.id, id))
    expect(row!.version).toBe(2)
  })

  it('adăugări simultane cu același nume: una trece, celelalte primesc conflict', async () => {
    const ctx = contextFor(db, depozit)
    const name = unique('Simultan Șipcă')
    const results = await Promise.all([
      createSupplier(ctx, form({ name })),
      createSupplier(ctx, form({ name: name.toUpperCase() })),
      createSupplier(ctx, form({ name: ` ${name} ` })),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    for (const result of results) {
      if (result.ok) continue
      expect(result.error.code).toBe('conflict')
      expect(result.error.fields?.name).toMatch(/^(Există deja|Tocmai a adăugat cineva)/)
    }
    const key = name.toLowerCase().replace('ș', 's').replace('ă', 'a')
    expect(await db.select().from(suppliers).where(eq(suppliers.nameKey, key))).toHaveLength(1)
  })

  it('două nume diferite cu aceeași adresă (slug): amândouă trec, cu adrese diferite', async () => {
    const ctx = contextFor(db, depozit)
    const base = unique('Lemn')
    const results = await Promise.all([
      createSupplier(ctx, form({ name: `${base}.Tulcea` })),
      createSupplier(ctx, form({ name: `${base} Tulcea` })),
    ])
    expect(results.every((r) => r.ok)).toBe(true)
    const ids = results.map((r) => (r.ok ? r.data.id : 0))
    const rows = await db.select({ slug: suppliers.slug }).from(suppliers).where(inArray(suppliers.id, ids))
    expect(new Set(rows.map((r) => r.slug)).size).toBe(2)
  })
})

describe('istoricul e în aceeași tranzacție', () => {
  it('dacă istoricul nu se poate scrie, nici furnizorul nu rămâne scris', async () => {
    // Un coleg care nu există în `users`: cheia spre el din audit_log oprește scrierea istoricului.
    const ghost: Actor = { ...depozit, id: `nu-exista-${randomUUID()}` }
    const name = unique('Fără istoric')
    await expect(createSupplier(contextFor(db, ghost), form({ name }))).rejects.toThrow()
    expect(await db.select().from(suppliers).where(eq(suppliers.name, name))).toHaveLength(0)
  })

  it('la fel la schimbare: versiunea rămâne cea veche', async () => {
    const created = await createSupplier(contextFor(db, depozit), form())
    if (!created.ok) throw new Error('n-a mers adăugarea')
    const ghost: Actor = { ...depozit, id: `nu-exista-${randomUUID()}` }
    await expect(
      updateSupplier(contextFor(db, ghost), { ...form({ notes: 'nu se salvează' }), id: created.data.id, version: 1 }),
    ).rejects.toThrow()
    const [row] = await db.select().from(suppliers).where(eq(suppliers.id, created.data.id))
    expect(row).toMatchObject({ version: 1, notes: null })
  })
})
