import type { Db } from '@mateka/db'
import { categories, files, products } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import {
  CATEGORY_CONFLICT,
  createCategory,
  deleteCategory,
  getCategory,
  listCategories,
  removeCategoryImage,
  setCategoryImage,
  updateCategory,
} from '../src/services/categories'
import { createProduct, listProducts } from '../src/services/products'
import { contextFor, createTestUser, testDb, unique } from './helpers'
import { auditRows, pngImage, productForm, tempStorage } from './products-fixtures'

let db: Db
let depozit: Actor
let vanzari: Actor
let storage: Awaited<ReturnType<typeof tempStorage>>

const form = (overrides: Record<string, unknown> = {}) => ({
  title: unique('Categorie'),
  slug: '',
  parentId: '',
  sortOrder: '0',
  description: '',
  metaTitle: '',
  metaDescription: '',
  ...overrides,
})

const create = async (overrides: Record<string, unknown> = {}) => {
  const result = await createCategory(contextFor(db, depozit), form(overrides))
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

const editForm = async (id: number, overrides: Record<string, unknown> = {}) => {
  const fetched = await getCategory(contextFor(db, depozit), id)
  if (!fetched.ok) throw new Error('lipsește')
  const c = fetched.data
  return {
    id,
    version: c.version,
    title: c.title,
    slug: c.slug,
    parentId: c.parentId ? String(c.parentId) : '',
    sortOrder: String(c.sortOrder),
    description: c.description ?? '',
    metaTitle: c.metaTitle ?? '',
    metaDescription: c.metaDescription ?? '',
    ...overrides,
  }
}

beforeAll(async () => {
  db = testDb()
  depozit = await createTestUser(db, { role: 'depozit' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  storage = await tempStorage()
})

afterAll(async () => {
  await storage.remove()
  await db.$client.end()
})

describe('drepturi', () => {
  it('Vânzări vede categoriile, dar nu le schimbă', async () => {
    const category = await create()
    const ctx = contextFor(db, vanzari)
    expect((await listCategories(ctx)).ok).toBe(true)
    for (const result of [
      await createCategory(ctx, form()),
      await updateCategory(ctx, await editForm(category.id, { title: 'Alt nume' })),
      await deleteCategory(ctx, { id: category.id, version: category.version }),
      await removeCategoryImage(ctx, { id: category.id, version: category.version }),
    ]) {
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
    expect((await listCategories(contextFor(db, null))).ok).toBe(false)
  })
})

describe('arborele', () => {
  it('adaugă principală și subcategorie, cu adresă din nume și istoric', async () => {
    const parent = await create({ title: unique('Cherestea Brută'), sortOrder: '5' })
    const child = await create({ title: unique('Dulapi'), parentId: String(parent.id) })
    const list = await listCategories(contextFor(db, depozit))
    if (!list.ok) throw new Error('fără listă')
    const parentRow = list.data.items.find((item) => item.id === parent.id)!
    expect(parentRow).toMatchObject({ sortOrder: 5, childCount: 1, productCount: 0, parentId: null })
    expect(parentRow.slug).toMatch(/^cherestea-bruta-/)
    expect(list.data.items.find((item) => item.id === child.id)).toMatchObject({ parentId: parent.id, childCount: 0 })
    expect(await auditRows(db, 'category', child.id)).toMatchObject([{ action: 'create', actorId: depozit.id }])
  })

  it('doar două niveluri: sub o subcategorie nu se poate; o categorie cu subcategorii rămâne principală', async () => {
    const parent = await create()
    const child = await create({ parentId: String(parent.id) })
    const grandchild = await createCategory(contextFor(db, depozit), form({ parentId: String(child.id) }))
    expect(grandchild.ok).toBe(false)
    if (!grandchild.ok) expect(grandchild.error.fields?.parentId).toMatch(/doar două niveluri/)

    const other = await create()
    const moveParent = await updateCategory(contextFor(db, depozit), await editForm(parent.id, { parentId: String(other.id) }))
    expect(moveParent.ok).toBe(false)
    if (!moveParent.ok) expect(moveParent.error.fields?.parentId).toMatch(/are subcategorii/)

    const self = await updateCategory(contextFor(db, depozit), await editForm(other.id, { parentId: String(other.id) }))
    expect(self.ok).toBe(false)
    if (!self.ok) expect(self.error.fields?.parentId).toBe('O categorie nu poate fi sub ea însăși.')
  })

  it('schimbă cu versiunea văzută; cea veche dă conflict', async () => {
    const category = await create()
    const stale = await editForm(category.id)
    const ctx = contextFor(db, depozit)
    const first = await updateCategory(ctx, { ...stale, description: 'Pentru acoperișuri' })
    expect(first).toEqual({ ok: true, data: { id: category.id, version: 2 } })
    const second = await updateCategory(ctx, { ...stale, sortOrder: '3' })
    expect(second).toEqual({ ok: false, error: { code: 'conflict', message: CATEGORY_CONFLICT } })
    const audit = await auditRows(db, 'category', category.id)
    expect(audit.at(-1)!.summary).toMatch(/: descrierea\.$/)
  })

  it('adresa deja luată de altă categorie e refuzată pe câmp', async () => {
    const first = await create()
    const second = await create()
    const result = await updateCategory(contextFor(db, depozit), await editForm(second.id, { slug: (await editForm(first.id)).slug }))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.fields?.slug).toMatch(/e deja a categoriei/)
  })

  it('redenumirea categoriei de deasupra reface căutarea produselor din subcategorii', async () => {
    const parent = await create({ title: unique('Lemn') })
    const child = await create({ parentId: String(parent.id) })
    const product = await createProduct(contextFor(db, depozit), productForm({ categoryId: String(child.id) }))
    if (!product.ok) throw new Error('n-a mers produsul')
    const updatedBefore = (await db.select().from(products).where(eq(products.id, product.data.id)))[0]!.updatedAt

    const newName = unique('Rășinoase')
    const renamed = await updateCategory(contextFor(db, depozit), await editForm(parent.id, { title: newName }))
    expect(renamed.ok).toBe(true)
    const found = await listProducts(contextFor(db, depozit), { search: newName.replace('Ă', 'a') })
    expect(found.ok && found.data.items.map((item) => item.id)).toEqual([product.data.id])
    const after = (await db.select().from(products).where(eq(products.id, product.data.id)))[0]!
    // Produsul nu s-a schimbat: aceeași versiune și aceeași oră a schimbării.
    expect(after.version).toBe(1)
    expect(after.updatedAt).toEqual(updatedBefore)
  })
})

describe('valori ciudate', () => {
  it('un „-” singur la ordine și un id peste cel mai mare întreg: mesaje pe câmp, nu eroare', async () => {
    const result = await createCategory(contextFor(db, depozit), form({ sortOrder: '-', parentId: '99999999999' }))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.fields).toEqual({
        sortOrder: 'Scrie un număr întreg, de exemplu 10.',
        parentId: 'Alege categoria de deasupra din listă.',
      })
    }
    const negative = await createCategory(contextFor(db, depozit), form({ sortOrder: '-5', parentId: '' }))
    expect(negative.ok).toBe(true)
  })
})

describe('categoria „cherestea” (site-ul o caută după adresă)', () => {
  it('adresa nu se schimbă și categoria nu se șterge; restul se poate schimba', async () => {
    // Pe baza de test poate exista deja (alt test); altfel o facem acum.
    const [existing] = await db.select().from(categories).where(eq(categories.slug, 'cherestea'))
    const id = existing?.id ?? (await create({ title: 'Cherestea', slug: 'cherestea' })).id
    const ctx = contextFor(db, depozit)

    const renamed = await updateCategory(ctx, await editForm(id, { slug: 'lemn' }))
    expect(renamed.ok).toBe(false)
    if (!renamed.ok) expect(renamed.error.fields?.slug).toBe('Site-ul caută după adresa asta pagina cu dimensiunile.')
    const emptied = await updateCategory(ctx, await editForm(id, { slug: '' }))
    expect(emptied.ok).toBe(false)

    const described = await updateCategory(ctx, await editForm(id, { description: 'Dulapi, grinzi, scânduri.' }))
    expect(described.ok).toBe(true)

    const fetched = await getCategory(ctx, id)
    if (!fetched.ok) throw new Error('lipsește')
    const removed = await deleteCategory(ctx, { id, version: fetched.data.version })
    expect(removed.ok).toBe(false)
    if (!removed.ok) expect(removed.error.message).toMatch(/nu se poate șterge\. Site-ul caută după adresa asta/)
    expect(await db.select().from(categories).where(eq(categories.id, id))).toHaveLength(1)
  })
})

describe('ștergere', () => {
  it('doar goală: fără produse și fără subcategorii', async () => {
    const ctx = contextFor(db, depozit)
    const parent = await create()
    const child = await create({ parentId: String(parent.id) })
    const product = await createProduct(ctx, productForm({ categoryId: String(child.id) }))
    if (!product.ok) throw new Error('n-a mers produsul')

    const withChild = await deleteCategory(ctx, { id: parent.id, version: 1 })
    expect(withChild.ok).toBe(false)
    if (!withChild.ok) expect(withChild.error.message).toMatch(/Are o subcategorie\. Mută-le întâi/)
    const withProduct = await deleteCategory(ctx, { id: child.id, version: 1 })
    expect(withProduct.ok).toBe(false)
    if (!withProduct.ok) expect(withProduct.error.message).toMatch(/Are un produs\./)

    const empty = await create()
    expect((await deleteCategory(ctx, { id: empty.id, version: 9 })).ok).toBe(false)
    const deleted = await deleteCategory(ctx, { id: empty.id, version: 1 })
    expect(deleted.ok).toBe(true)
    expect(await db.select().from(categories).where(eq(categories.id, empty.id))).toHaveLength(0)
    expect((await auditRows(db, 'category', empty.id)).at(-1)).toMatchObject({ action: 'delete' })
  })
})

describe('poza categoriei', () => {
  it('pune, înlocuiește (poza veche pleacă), scoate', async () => {
    const category = await create()
    const ctx = contextFor(db, depozit)
    const first = await setCategoryImage(
      ctx,
      { id: category.id, version: 1, bytes: await pngImage(800, 600), originalName: 'a.png' },
      { root: storage.root },
    )
    if (!first.ok) throw new Error(JSON.stringify(first.error))
    const second = await setCategoryImage(
      ctx,
      { id: category.id, version: first.data.version, bytes: await pngImage(50, 50), originalName: 'b.png' },
      { root: storage.root },
    )
    if (!second.ok) throw new Error('n-a mers a doua poză')
    expect(await db.select().from(files).where(eq(files.id, first.data.fileId))).toHaveLength(0)
    expect((await storage.files()).length).toBe(1)

    const removed = await removeCategoryImage(ctx, { id: category.id, version: second.data.version }, { root: storage.root })
    expect(removed.ok).toBe(true)
    expect(await storage.files()).toEqual([])
    const fetched = await getCategory(ctx, category.id)
    expect(fetched.ok && fetched.data.imageFileId).toBeNull()

    const pdf = await setCategoryImage(
      ctx,
      { id: category.id, version: 4, bytes: new TextEncoder().encode('%PDF-1.4'), originalName: 'x.pdf' },
      { root: storage.root },
    )
    expect(pdf.ok).toBe(false)
    if (!pdf.ok) expect(pdf.error.code).toBe('invalid')
  })
})
