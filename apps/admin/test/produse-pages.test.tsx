/**
 * Paginile de produse după rol, pe baza de test: cine nu are „Vede” la Produse primește 404, iar
 * „Produs nou” cere „Adaugă”. Sesiunea și `notFound` sunt înlocuite, ca paginile să se poată chema direct.
 */
import { randomUUID } from 'node:crypto'

import { emptyProductForm } from '@mateka/core/forms/products'
import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createProduct } from '@mateka/core/services/products'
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

const { default: ProductsPage } = await import('../src/app/(admin)/produse/page')
const { default: NewProductPage } = await import('../src/app/(admin)/produse/nou/page')
const { default: ProductPage } = await import('../src/app/(admin)/produse/[id]/page')

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role)
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: 'x@example.com', active: true, ...preset }
}

let productId: number
const actors = {} as Record<TeamRole, Actor>

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 2 })
  for (const role of ['vanzari', 'depozit', 'vede', 'admin', 'altfel'] as TeamRole[]) actors[role] = await actorWith(role)
  const created = await createProduct(createContext(db, actors.depozit), { ...emptyProductForm, title: 'Produs pagină' })
  if (!created.ok) throw new Error('n-a mers produsul')
  productId = created.data.id
})

afterAll(async () => {
  await db.$client.end()
})

const pages = {
  list: () => ProductsPage({ searchParams: Promise.resolve({ cauta: 'pagina', 'pe-site': 'nu' }) }),
  create: () => NewProductPage(),
  edit: () => ProductPage({ params: Promise.resolve({ id: String(productId) }) }),
  missing: () => ProductPage({ params: Promise.resolve({ id: '999999' }) }),
  odd: () => ProductPage({ params: Promise.resolve({ id: 'abc' }) }),
}

/** Ce pagini se deschid la fiecare rol (restul: 404). */
const OPENS: Record<TeamRole, (keyof typeof pages)[]> = {
  vanzari: ['list', 'edit'],
  depozit: ['list', 'create', 'edit'],
  vede: ['list', 'edit'],
  admin: ['list', 'create', 'edit'],
  altfel: [],
}

describe('paginile de produse după rol', () => {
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
