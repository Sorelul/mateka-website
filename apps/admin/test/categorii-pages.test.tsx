/**
 * Paginile de categorii și mărci după rol, pe baza de test: fără „Vede” la Categorii și mărci, 404;
 * „Categorie nouă” și „Marcă nouă” cer „Adaugă”.
 */
import { randomUUID } from 'node:crypto'

import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createBrand } from '@mateka/core/services/brands'
import { createCategory } from '@mateka/core/services/categories'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createDb, type Db } from '@mateka/db'
import { users } from '@mateka/db/schema'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'

let db: Db
let current: Actor

vi.mock('@/lib/session', () => ({
  serviceContext: async () => createContext(db, current),
  getActor: async () => current,
  requireActor: async () => current,
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT')
  },
}))

const { default: CategoriesPage } = await import('../src/app/(admin)/categorii/page')
const { default: NewCategoryPage } = await import('../src/app/(admin)/categorii/nou/page')
const { default: CategoryPage } = await import('../src/app/(admin)/categorii/[id]/page')
const { default: BrandsPage } = await import('../src/app/(admin)/categorii/marci/page')
const { default: NewBrandPage } = await import('../src/app/(admin)/categorii/marci/nou/page')
const { default: BrandPage } = await import('../src/app/(admin)/categorii/marci/[id]/page')

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role)
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: 'x@example.com', active: true, ...preset }
}

const actors = {} as Record<TeamRole, Actor>
let categoryId: number
let brandId: number

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 2 })
  for (const role of ['vanzari', 'depozit', 'vede', 'admin', 'altfel'] as TeamRole[]) actors[role] = await actorWith(role)
  const ctx = createContext(db, actors.depozit)
  const category = await createCategory(ctx, { title: `Categorie pagină ${randomUUID().slice(0, 6)}` })
  const brand = await createBrand(ctx, { name: `Marcă pagină ${randomUUID().slice(0, 6)}` })
  if (!category.ok || !brand.ok) throw new Error('n-au mers datele de probă')
  categoryId = category.data.id
  brandId = brand.data.id
})

afterAll(async () => {
  await db.$client.end()
})

const pages = {
  categories: () => CategoriesPage(),
  newCategory: () => NewCategoryPage(),
  category: () => CategoryPage({ params: Promise.resolve({ id: String(categoryId) }) }),
  brands: () => BrandsPage(),
  newBrand: () => NewBrandPage(),
  brand: () => BrandPage({ params: Promise.resolve({ id: String(brandId) }) }),
  missingCategory: () => CategoryPage({ params: Promise.resolve({ id: '999999' }) }),
  missingBrand: () => BrandPage({ params: Promise.resolve({ id: 'abc' }) }),
}

const READ: (keyof typeof pages)[] = ['categories', 'category', 'brands', 'brand']
const OPENS: Record<TeamRole, (keyof typeof pages)[]> = {
  vanzari: READ,
  depozit: [...READ, 'newCategory', 'newBrand'],
  vede: READ,
  admin: [...READ, 'newCategory', 'newBrand'],
  altfel: [],
}

describe('paginile de categorii și mărci după rol', () => {
  for (const role of Object.keys(OPENS) as TeamRole[]) {
    it(`${role}`, async () => {
      current = actors[role]
      for (const name of Object.keys(pages) as (keyof typeof pages)[]) {
        if (OPENS[role].includes(name)) await expect(pages[name](), `${role} ${name}`).resolves.toBeTruthy()
        else await expect(pages[name](), `${role} ${name}`).rejects.toThrow('NEXT_NOT_FOUND')
      }
    })
  }
})
