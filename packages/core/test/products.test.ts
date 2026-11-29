import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { outbox, productLengths, products, productSlugRedirects } from '@mateka/db/schema'
import { and, asc, desc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import {
  archiveProduct,
  createProduct,
  deleteProduct,
  getProduct,
  listProducts,
  PRODUCT_CONFLICT,
  productFormOptions,
  removeSlugRedirect,
  restoreProduct,
  summarizeProductChanges,
  updateProduct,
} from '../src/services/products'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { auditRows, insertCategory, insertRequestWith, lumberForm, productForm } from './products-fixtures'

let db: Db
let depozit: Actor
let vede: Actor
let vanzari: Actor

const at = (minute: number) => new Date(Date.UTC(2026, 10, 29, 12, minute))

const created = async (overrides: Parameters<typeof productForm>[0] = {}, ctx = contextFor(db, depozit)) => {
  const result = await createProduct(ctx, productForm(overrides))
  if (!result.ok) throw new Error(`n-a mers adăugarea: ${JSON.stringify(result.error)}`)
  return result.data
}

const row = async (id: number) => (await db.select().from(products).where(eq(products.id, id)))[0]!

const lengthRows = (id: number) =>
  db.select().from(productLengths).where(eq(productLengths.productId, id)).orderBy(asc(productLengths.position))

/** Formularul unui produs din bază, cu id și versiune (ca pagina de schimbare). */
const editForm = async (id: number, overrides: Record<string, unknown> = {}) => {
  const fetched = await getProduct(contextFor(db, depozit), id)
  if (!fetched.ok) throw new Error('produsul nu există')
  const { productToForm } = await import('../src/forms/products')
  return { ...productToForm(fetched.data), id, version: fetched.data.version, ...overrides }
}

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
  it('fără cont: forbidden la orice', async () => {
    const ctx = contextFor(db, null)
    for (const result of [
      await listProducts(ctx),
      await getProduct(ctx, 1),
      await productFormOptions(ctx),
      await createProduct(ctx, productForm()),
      await updateProduct(ctx, { ...productForm(), id: 1, version: 1 }),
      await archiveProduct(ctx, { id: 1, version: 1 }),
      await restoreProduct(ctx, { id: 1, version: 1 }),
      await deleteProduct(ctx, { id: 1, version: 1 }),
      await removeSlugRedirect(ctx, { id: 1, version: 1, oldSlug: 'x' }),
    ]) {
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
  })

  it('Vânzări și „Doar se uită” văd produsele, dar nu schimbă nimic', async () => {
    const product = await created()
    for (const actor of [vanzari, vede]) {
      const ctx = contextFor(db, actor)
      expect((await listProducts(ctx)).ok).toBe(true)
      expect((await getProduct(ctx, product.id)).ok).toBe(true)
      expect((await productFormOptions(ctx)).ok).toBe(true)
      const title = unique('Nu se scrie')
      const create = await createProduct(ctx, productForm({ title }))
      expect(create.ok).toBe(false)
      if (!create.ok) {
        expect(create.error).toEqual({
          code: 'forbidden',
          message: 'Îți lipsește dreptul „Adaugă” la Produse. Cere-i unui administrator să ți-l dea.',
        })
      }
      expect(await db.select().from(products).where(eq(products.title, title))).toHaveLength(0)
      for (const result of [
        await updateProduct(ctx, await editForm(product.id, { title: 'Altul' })),
        await archiveProduct(ctx, { id: product.id, version: product.version }),
        await deleteProduct(ctx, { id: product.id, version: product.version }),
      ]) {
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.error.code).toBe('forbidden')
      }
    }
  })

  it('un coleg cu „Modifică” dar fără „Șterge” nu poate șterge', async () => {
    const editor = await createTestUser(db, { permissions: { produse: { read: true, create: true, update: true } } })
    const product = await created({}, contextFor(db, editor))
    const result = await deleteProduct(contextFor(db, editor), { id: product.id, version: product.version })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.message).toMatch(/„Șterge” la Produse/)
  })
})

describe('intrare nevalidă', () => {
  it('mesaje în română, pe câmp', async () => {
    const result = await createProduct(contextFor(db, depozit), {
      title: '  ',
      kind: 'scaun',
      price: 'doi lei',
      leadTimeDays: 'mâine',
      categoryId: 'abc',
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('invalid')
    expect(result.error.message).toBe('Verifică ce e marcat cu roșu și încearcă din nou.')
    expect(result.error.fields).toMatchObject({
      title: 'Scrie numele produsului.',
      kind: 'Alege ce fel de produs e.',
      price: 'Prețul nu arată bine. Scrie-l ca 1.450,50.',
      leadTimeDays: 'Scrie numărul de zile, de exemplu 3.',
      categoryId: 'Alege categoria din listă.',
    })
  })

  it('cheresteaua cere tipul, grosimea, lățimea și cel puțin o lungime', async () => {
    const result = await createProduct(
      contextFor(db, depozit),
      productForm({ kind: 'lumber', lumberType: '', thicknessCm: '', widthCm: '', lengthsM: [] }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(Object.keys(result.error.fields ?? {}).sort()).toEqual(['lengthsM', 'lumberType', 'thicknessCm', 'widthCm'])
    }
  })

  it('cu „Prețul” ales, prețul și unitatea sunt obligatorii', async () => {
    const result = await createProduct(contextFor(db, depozit), productForm({ saleMode: 'price', price: '', priceUnit: '' }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.fields).toEqual({
        price: 'Scrie prețul sau alege „Cere ofertă”.',
        priceUnit: 'Alege la ce se vinde prețul: bucată, m³, sac…',
      })
    }
  })

  it('„Îl aducem” fără zile e voie (pe site: „La comandă”); zile în afara 1–365, nu', async () => {
    const ctx = contextFor(db, depozit)
    const noDays = await createProduct(ctx, productForm({ availability: 'on_order', leadTimeDays: '' }))
    expect(noDays.ok).toBe(true)
    if (noDays.ok) expect(await row(noDays.data.id)).toMatchObject({ availability: 'on_order', leadTimeDays: null })
    const tooMany = await createProduct(ctx, productForm({ availability: 'on_order', leadTimeDays: '400' }))
    expect(tooMany.ok).toBe(false)
    if (!tooMany.ok) expect(tooMany.error.fields?.leadTimeDays).toMatch(/de la 1 la 365/)
  })

  it('id-uri peste cel mai mare întreg: mesaj pe câmp, nu eroare din Postgres', async () => {
    const result = await createProduct(
      contextFor(db, depozit),
      productForm({ categoryId: '9999999999', brandId: '2147483648', supplierId: '0' }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.fields).toMatchObject({
        categoryId: 'Alege categoria din listă.',
        brandId: 'Alege marca din listă.',
        supplierId: 'Alege furnizorul din listă.',
      })
    }
  })

  it('un produs nou primește „buc” ca unitate dacă nu se alege alta', async () => {
    const { priceUnit: _unit, ...withoutUnit } = productForm()
    const result = await createProduct(contextFor(db, depozit), withoutUnit)
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    expect((await row(result.data.id)).priceUnit).toBe('buc')
  })

  it('fără id sau versiune la schimbare: invalid; câmpuri lipsă la schimbare: invalid (nu se golesc pe tăcute)', async () => {
    const product = await created()
    const withoutRef = await updateProduct(contextFor(db, depozit), productForm())
    expect(withoutRef.ok).toBe(false)
    if (!withoutRef.ok) expect(withoutRef.error.code).toBe('invalid')
    const partial = await updateProduct(contextFor(db, depozit), { id: product.id, version: product.version, title: 'Doar numele' })
    expect(partial.ok).toBe(false)
    if (!partial.ok) expect(partial.error.code).toBe('invalid')
    expect((await row(product.id)).title).not.toBe('Doar numele')
  })

  it('id-uri ciudate: not_found, nu eroare din Postgres', async () => {
    const ctx = contextFor(db, depozit)
    for (const id of ['99999999999', -1, 'abc', 0, null, 999_999]) {
      const result = await getProduct(ctx, id)
      expect(result.ok, String(id)).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('not_found')
    }
    const update = await updateProduct(ctx, { ...productForm(), id: 999_999, version: 1 })
    expect(update.ok).toBe(false)
    if (!update.ok) expect(update.error.code).toBe('not_found')
  })
})

describe('adăugare', () => {
  it('prețul în bani, adresa din nume, text de căutare fără diacritice, istoric', async () => {
    const ctx = contextFor(db, depozit)
    const title = `Țiglă Ceramică ${randomUUID().slice(0, 4)}`
    const result = await createProduct(
      ctx,
      productForm({ title, saleMode: 'price', price: '1.450,50', priceUnit: 'm2', priceNote: 'de la', sku: 'TG-1' }),
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const saved = await row(result.data.id)
    expect(saved).toMatchObject({
      title,
      priceBani: 145_050,
      priceUnit: 'm2',
      priceNote: 'de la',
      saleMode: 'price',
      published: false,
      version: 1,
      createdAt: ctx.now,
    })
    expect(saved.slug).toMatch(/^tigla-ceramica-/)
    expect(saved.searchText).toContain('tigla ceramica')
    expect(saved.searchText).toContain('tg 1')
    expect(await auditRows(db, 'product', result.data.id)).toMatchObject([
      { action: 'create', actorId: depozit.id, summary: `A adăugat produsul „${title}”.` },
    ])

    for (const [typed, bani] of [
      ['12', 1200],
      ['12,5', 1250],
      ['1450.5', 145_050],
      ['0,99 lei', 99],
    ] as const) {
      const other = await created({ saleMode: 'price', price: typed })
      expect((await row(other.id)).priceBani, typed).toBe(bani)
    }
  })

  it('la „Cere ofertă” prețul rămâne pentru voi, dacă e scris', async () => {
    const product = await created({ saleMode: 'quote', price: '99,90', priceUnit: 'buc' })
    expect(await row(product.id)).toMatchObject({ saleMode: 'quote', priceBani: 9990 })
  })

  it('două produse cu același nume primesc adrese diferite', async () => {
    const title = unique('Șipcă rindeluită')
    const first = await created({ title })
    const second = await created({ title })
    expect(second.slug).toBe(`${first.slug}-2`)
  })

  it('cheresteaua: lungimi ca rânduri, fără dubluri, crescător; secțiunea în căutare', async () => {
    const result = await createProduct(contextFor(db, depozit), lumberForm({ lengthsM: [5, 3, 4, 3.001] }))
    if (!result.ok) throw new Error(JSON.stringify(result.error))
    expect((await lengthRows(result.data.id)).map((length) => [length.lengthM, length.position])).toEqual([
      [3, 0],
      [4, 1],
      [5, 2],
    ])
    expect((await row(result.data.id)).searchText).toContain('5x15')
  })

  it('un produs obișnuit nu păstrează câmpuri de cherestea', async () => {
    const product = await created({ kind: 'product', thicknessCm: '5', widthCm: '10', lengthsM: [4], lumberType: 'dulap' })
    expect(await row(product.id)).toMatchObject({ thicknessCm: null, widthCm: null, lumberType: null })
    expect(await lengthRows(product.id)).toHaveLength(0)
  })

  it('descrierea se salvează curățată', async () => {
    const product = await created({
      descriptionHtml: '<h2 onclick="x()">Detalii</h2><p>Text<script>alert(1)</script> <a href="javascript:alert(1)">aici</a></p>',
    })
    expect((await row(product.id)).descriptionHtml).toBe('<h3>Detalii</h3><p>Text <a>aici</a></p>')
    const empty = await created({ descriptionHtml: '<p><br></p>' })
    expect((await row(empty.id)).descriptionHtml).toBeNull()
  })
})

describe('„Se vede pe site” cere categorie', () => {
  it('refuză publicarea fără categorie, cu mesaj pe câmp; cu categorie trece', async () => {
    const ctx = contextFor(db, depozit)
    const refused = await createProduct(ctx, productForm({ published: true, categoryId: '' }))
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(refused.error.fields).toMatchObject({
        categoryId: 'Alege categoria: fără ea, produsul nu poate apărea pe site.',
        published: 'Ca să se vadă pe site, alege întâi categoria.',
      })
    }

    const product = await created()
    const update = await updateProduct(ctx, await editForm(product.id, { published: true }))
    expect(update.ok).toBe(false)
    if (!update.ok) expect(update.error.fields?.categoryId).toMatch(/Alege categoria/)
    expect((await row(product.id)).published).toBe(false)

    const category = await insertCategory(db)
    const published = await updateProduct(ctx, await editForm(product.id, { published: true, categoryId: String(category.id) }))
    expect(published.ok).toBe(true)
    expect(await row(product.id)).toMatchObject({ published: true, categoryId: category.id })
    const audit = await auditRows(db, 'product', product.id)
    expect(audit.at(-1)!.summary).toBe('A schimbat categoria. L-a pus pe site.')
    expect(audit.at(-1)!.changes).toMatchObject({ categoryId: { from: null, to: { id: category.id, name: category.title } } })
  })

  it('o categorie care nu există: mesaj pe câmp, nu eroare', async () => {
    const result = await createProduct(contextFor(db, depozit), productForm({ categoryId: '999999' }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.fields?.categoryId).toBe('Categoria aleasă nu mai există. Alege alta.')
  })
})

describe('schimbare și versiuni', () => {
  it('schimbă cu versiunea văzută; versiunea veche dă conflict; fără schimbări, fără istoric', async () => {
    const ctx = contextFor(db, depozit)
    const product = await created()
    const stale = await editForm(product.id)

    const first = await updateProduct(ctx, { ...stale, saleMode: 'price', price: '25', priceUnit: 'sac' })
    expect(first).toMatchObject({ ok: true, data: { id: product.id, version: 2 } })
    expect((await row(product.id)).priceBani).toBe(2500)

    const second = await updateProduct(ctx, { ...stale, shortDescription: 'Altceva' })
    expect(second).toEqual({ ok: false, error: { code: 'conflict', message: PRODUCT_CONFLICT } })

    const same = await updateProduct(ctx, await editForm(product.id))
    expect(same).toMatchObject({ ok: true, data: { version: 2 } })
    const audit = await auditRows(db, 'product', product.id)
    expect(audit.map((entry) => entry.action)).toEqual(['create', 'update'])
    expect(audit[1]!.summary).toBe('A schimbat ce vede clientul la preț, prețul și unitatea prețului.')
    expect(audit[1]!.changes).toMatchObject({ priceBani: { from: null, to: 2500 } })
  })

  it('două salvări simultane cu aceeași versiune: una trece, cealaltă primește conflict', async () => {
    const ctx = contextFor(db, depozit)
    const product = await created()
    const form = await editForm(product.id)
    const results = await Promise.all([
      updateProduct(ctx, { ...form, sku: 'A' }),
      updateProduct(ctx, { ...form, sku: 'B' }),
    ])
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok && result.error.code === 'conflict')).toHaveLength(1)
    expect((await row(product.id)).version).toBe(2)
  })

  it('descrierea neatinsă (aceeași după curățare) nu e o schimbare', async () => {
    const product = await created({ descriptionHtml: '<p>Text <strong>gros</strong></p>' })
    const result = await updateProduct(
      contextFor(db, depozit),
      await editForm(product.id, { descriptionHtml: '<p style="x">Text <b>gros</b></p>' }),
    )
    expect(result).toMatchObject({ ok: true, data: { version: 1 } })
  })

  it('lungimile adăugate și scoase își păstrează rândurile (id-urile) pe cele rămase', async () => {
    const ctx = contextFor(db, depozit)
    const result = await createProduct(ctx, lumberForm({ lengthsM: [3, 4, 5] }))
    if (!result.ok) throw new Error('n-a mers adăugarea')
    const id = result.data.id
    const before = new Map((await lengthRows(id)).map((length) => [length.lengthM, length.id]))

    const changed = await updateProduct(ctx, await editForm(id, { lengthsM: [4, 5, 6] }))
    expect(changed.ok).toBe(true)
    const after = await lengthRows(id)
    expect(after.map((length) => length.lengthM)).toEqual([4, 5, 6])
    expect(after.find((length) => length.lengthM === 4)!.id).toBe(before.get(4))
    expect(after.find((length) => length.lengthM === 5)!.id).toBe(before.get(5))

    const added = await updateProduct(ctx, await editForm(id, { lengthsM: [4, 5, 6, 7.5] }))
    expect(added.ok).toBe(true)
    const removed = await updateProduct(ctx, await editForm(id, { lengthsM: [5, 6, 7.5] }))
    expect(removed.ok).toBe(true)
    const audit = await auditRows(db, 'product', id)
    expect(audit.slice(-3).map((entry) => entry.summary)).toEqual([
      'A schimbat lungimile.',
      'A adăugat lungimea de 7,5 m.',
      'A scos lungimea de 4 m.',
    ])
    expect((await row(id)).searchText).toContain('7.5 m')
  })

  it('din cherestea în produs obișnuit: lungimile și dimensiunile pleacă', async () => {
    const ctx = contextFor(db, depozit)
    const result = await createProduct(ctx, lumberForm())
    if (!result.ok) throw new Error('n-a mers adăugarea')
    const changed = await updateProduct(ctx, await editForm(result.data.id, { kind: 'product' }))
    expect(changed.ok).toBe(true)
    expect(await lengthRows(result.data.id)).toHaveLength(0)
    expect(await row(result.data.id)).toMatchObject({ kind: 'product', thicknessCm: null, lumberType: null })
  })

  it('dacă istoricul nu se poate scrie, nu se salvează nimic', async () => {
    const product = await created()
    const ghost: Actor = { ...depozit, id: `nu-exista-${randomUUID()}` }
    await expect(updateProduct(contextFor(db, ghost), await editForm(product.id, { sku: 'NU' }))).rejects.toThrow()
    expect(await row(product.id)).toMatchObject({ version: 1, sku: null })
  })
})

describe('adresa pe site', () => {
  it('schimbarea adresei lasă un redirect de la cea veche; adresa veche nu mai e dată altui produs', async () => {
    const ctx = contextFor(db, depozit)
    const product = await created({ title: unique('Dulap redirect') })
    const oldSlug = product.slug

    const changed = await updateProduct(ctx, await editForm(product.id, { slug: 'Dulap Nou!' }))
    expect(changed.ok).toBe(true)
    if (!changed.ok) return
    const newSlug = changed.data.slug
    expect(newSlug).toBe('dulap-nou')
    expect(await db.select().from(productSlugRedirects).where(eq(productSlugRedirects.productId, product.id))).toMatchObject([
      { oldSlug, productId: product.id },
    ])
    const audit = await auditRows(db, 'product', product.id)
    expect(audit.at(-1)!.summary).toBe('A schimbat adresa pe site.')

    // Un produs nou cu același nume nu primește adresa veche (ar fi o pagină cu două produse).
    const sameName = await created({ title: (await row(product.id)).title })
    expect(sameName.slug).not.toBe(oldSlug)

    // Adresa veche a altui produs: refuzată, cu mesaj pe câmp.
    const other = await created()
    const taken = await updateProduct(ctx, await editForm(other.id, { slug: oldSlug }))
    expect(taken.ok).toBe(false)
    if (!taken.ok) {
      expect(taken.error.code).toBe('conflict')
      expect(taken.error.fields?.slug).toMatch(/adresă veche a produsului/)
    }
    // Adresa de acum a altui produs: refuzată.
    const current = await updateProduct(ctx, await editForm(other.id, { slug: newSlug }))
    expect(current.ok).toBe(false)
    if (!current.ok) expect(current.error.fields?.slug).toMatch(/e deja a produsului/)

    // Înapoi la adresa veche: redirectul ei dispare, iar cea nouă devine adresă veche.
    const back = await updateProduct(ctx, await editForm(product.id, { slug: oldSlug }))
    expect(back.ok).toBe(true)
    const redirects = await db.select().from(productSlugRedirects).where(eq(productSlugRedirects.productId, product.id))
    expect(redirects.map((redirect) => redirect.oldSlug)).toEqual(['dulap-nou'])

    // Scoasă adresa veche, o poate lua alt produs.
    const fetched = await getProduct(ctx, product.id)
    if (!fetched.ok) throw new Error('lipsește')
    const freed = await removeSlugRedirect(ctx, { id: product.id, version: fetched.data.version, oldSlug: 'dulap-nou' })
    expect(freed.ok).toBe(true)
    const reused = await updateProduct(ctx, await editForm(other.id, { slug: 'dulap-nou' }))
    expect(reused.ok).toBe(true)
  })

  it('adresa goală se face din nume; o adresă doar din semne e refuzată', async () => {
    const ctx = contextFor(db, depozit)
    const product = await created({ title: unique('Grindă') })
    const empty = await updateProduct(ctx, await editForm(product.id, { slug: '', title: 'Grindă Lungă Test' }))
    expect(empty.ok && empty.data.slug).toMatch(/^grinda-lunga-test/)
    const symbols = await updateProduct(ctx, await editForm(product.id, { slug: '***' }))
    expect(symbols.ok).toBe(false)
    if (!symbols.ok) expect(symbols.error.fields?.slug).toBe('Adresa trebuie să aibă și litere sau cifre.')
  })
})

describe('scoatere din vânzare și ștergere', () => {
  it('un produs din cereri nu se șterge: se scoate din vânzare (și de pe site), apoi nu se mai publică', async () => {
    const ctx = contextFor(db, depozit)
    const category = await insertCategory(db)
    const product = await created({ categoryId: String(category.id), published: true })
    await insertRequestWith(db, product.id)

    const fetched = await getProduct(ctx, product.id)
    expect(fetched.ok && fetched.data.requestCount).toBe(1)

    const refused = await deleteProduct(ctx, { id: product.id, version: 1 })
    expect(refused).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        message:
          'Produsul e în o cerere, deci nu se poate șterge. Scoate-l din vânzare: dispare de pe site, iar cererile îl păstrează.',
      },
    })
    expect(await db.select().from(products).where(eq(products.id, product.id))).toHaveLength(1)

    const archived = await archiveProduct(ctx, { id: product.id, version: 1 })
    expect(archived).toEqual({ ok: true, data: { id: product.id, version: 2 } })
    const saved = await row(product.id)
    expect(saved.published).toBe(false)
    expect(saved.archivedAt).toEqual(ctx.now)

    const publish = await updateProduct(ctx, await editForm(product.id, { published: true }))
    expect(publish.ok).toBe(false)
    if (!publish.ok) expect(publish.error.fields?.published).toMatch(/scos din vânzare/)

    const list = await listProducts(ctx, { search: saved.title })
    expect(list.ok && list.data.items.map((item) => item.id)).not.toContain(product.id)
    const archivedList = await listProducts(ctx, { search: saved.title, archived: true })
    expect(archivedList.ok && archivedList.data.items.map((item) => item.id)).toContain(product.id)

    const restored = await restoreProduct(ctx, { id: product.id, version: 2 })
    expect(restored.ok).toBe(true)
    expect(await row(product.id)).toMatchObject({ archivedAt: null, published: false, version: 3 })
    expect((await auditRows(db, 'product', product.id)).slice(-2).map((entry) => entry.summary)).toEqual([
      'L-a scos din vânzare (și de pe site).',
      'L-a pus înapoi în vânzare. Pe site apare după ce îl pornește cineva.',
    ])
  })

  it('un produs nefolosit în cereri se șterge, cu lungimi și adrese vechi; istoricul păstrează datele', async () => {
    const ctx = contextFor(db, depozit)
    const result = await createProduct(ctx, lumberForm())
    if (!result.ok) throw new Error('n-a mers adăugarea')
    const id = result.data.id
    const renamed = await updateProduct(ctx, await editForm(id, { slug: `alt-${randomUUID().slice(0, 6)}` }))
    if (!renamed.ok) throw new Error('n-a mers schimbarea')

    const stale = await deleteProduct(ctx, { id, version: 1 })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: PRODUCT_CONFLICT } })

    const deleted = await deleteProduct(ctx, { id, version: renamed.data.version })
    expect(deleted.ok).toBe(true)
    expect(await db.select().from(products).where(eq(products.id, id))).toHaveLength(0)
    expect(await lengthRows(id)).toHaveLength(0)
    expect(await db.select().from(productSlugRedirects).where(eq(productSlugRedirects.productId, id))).toHaveLength(0)
    const audit = (await auditRows(db, 'product', id)).at(-1)!
    expect(audit).toMatchObject({ action: 'delete', actorId: depozit.id })
    expect(audit.changes).toMatchObject({ lengthsM: { from: [3, 4, 5], to: null }, kind: { from: 'lumber', to: null } })
  })
})

describe('lista', () => {
  it('caută fără diacritice; filtrează după categorie (cu subcategorii), fel, „Se vede pe site”', async () => {
    const ctx = contextFor(db, depozit)
    const word = `z${randomUUID().slice(0, 6)}`
    const parent = await insertCategory(db, unique('Cherestea'))
    const child = await insertCategory(db, unique('Dulapi'), parent.id)
    const inChild = await createProduct(
      ctx,
      lumberForm({ title: `Țăruș ${word}`, categoryId: String(child.id), published: true, saleMode: 'price', price: '10' }),
    )
    const plain = await created({ title: `Cui ${word}` })
    if (!inChild.ok) throw new Error('n-a mers adăugarea')

    const search = await listProducts(ctx, { search: `TARUS ${word}` })
    expect(search.ok && search.data.items.map((item) => item.id).sort()).toEqual([inChild.data.id])
    const all = await listProducts(ctx, { search: word })
    expect(all.ok && all.data.total).toBe(2)

    const byParent = await listProducts(ctx, { search: word, categoryId: String(parent.id) })
    expect(byParent.ok && byParent.data.items).toMatchObject([
      { id: inChild.data.id, categoryLabel: `${parent.title} › ${child.title}`, kind: 'lumber', published: true, priceBani: 1000 },
    ])
    const lumber = await listProducts(ctx, { search: word, kind: 'lumber' })
    expect(lumber.ok && lumber.data.items.map((item) => item.id)).toEqual([inChild.data.id])
    const hidden = await listProducts(ctx, { search: word, published: false })
    expect(hidden.ok && hidden.data.items.map((item) => item.id)).toEqual([plain.id])
    expect(all.ok && all.data.limit).toBe(500)
  })

  it('opțiunile formularului: părinții urmați de subcategorii, cu eticheta „Părinte › Copil”', async () => {
    const parent = await insertCategory(db, unique('AAA Părinte'))
    const child = await insertCategory(db, unique('Copil'), parent.id)
    const options = await productFormOptions(contextFor(db, depozit))
    if (!options.ok) throw new Error('fără opțiuni')
    const index = options.data.categories.findIndex((option) => option.id === parent.id)
    expect(options.data.categories[index + 1]).toEqual({
      id: child.id,
      title: child.title,
      parentId: parent.id,
      label: `${parent.title} › ${child.title}`,
    })
  })
})

describe('site-ul', () => {
  it('dacă site-ul nu răspunde, salvarea merge și anunțul intră în coadă', async () => {
    process.env.SITE_REVALIDATE_URL = 'http://127.0.0.1:9/api/revalidate'
    process.env.REVALIDATE_SECRET = 'secret-de-test'
    try {
      const category = await insertCategory(db)
      const product = await created({ categoryId: String(category.id) })
      const result = await updateProduct(contextFor(db, depozit, at(40)), await editForm(product.id, { published: true }))
      expect(result.ok).toBe(true)
      const [job] = await db.select().from(outbox).where(and(eq(outbox.kind, 'revalidate'))).orderBy(desc(outbox.id)).limit(1)
      expect(job!.payload).toMatchObject({ paths: expect.arrayContaining([`/produs/${product.slug}`, '/catalog']), tags: ['catalog'] })
    } finally {
      delete process.env.SITE_REVALIDATE_URL
      delete process.env.REVALIDATE_SECRET
    }
  })
})

describe('summarizeProductChanges', () => {
  it('propoziții scurte, în cuvinte de depozit', () => {
    expect(summarizeProductChanges({ priceBani: { from: 100, to: 200 } })).toBe('A schimbat prețul.')
    expect(summarizeProductChanges({ published: { from: true, to: false } })).toBe('L-a scos de pe site.')
    expect(summarizeProductChanges({ lengthsM: { from: [3], to: [3, 6] } })).toBe('A adăugat lungimea de 6 m.')
    expect(
      summarizeProductChanges({ title: { from: 'a', to: 'b' }, availability: { from: 'in_stock', to: 'on_request' } }),
    ).toBe('A schimbat numele și disponibilitatea.')
  })
})
