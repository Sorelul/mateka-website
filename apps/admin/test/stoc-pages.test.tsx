/**
 * Paginile de stoc după rol, pe baza de test: fără „Vede” la Stoc, 404; intrarea, ieșirea și inventarul
 * cer „Adaugă”. Sesiunea și `notFound` sunt înlocuite, ca paginile să se poată chema direct.
 */
import { randomUUID } from 'node:crypto'

import { emptyProductForm } from '@mateka/core/forms/products'
import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createProduct } from '@mateka/core/services/products'
import { receiveStock } from '@mateka/core/services/stock-write'
import { createDb, type Db } from '@mateka/db'
import { quoteRequestItems, quoteRequests, users } from '@mateka/db/schema'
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

const { default: StockPage } = await import('../src/app/(admin)/stoc/page')
const { default: StockProductPage } = await import('../src/app/(admin)/stoc/[id]/page')
const { default: StockMovementsPage } = await import('../src/app/(admin)/stoc/miscari/page')
const { default: StockReceiptPage } = await import('../src/app/(admin)/stoc/intrare/page')
const { default: StockIssuePage } = await import('../src/app/(admin)/stoc/iesire/page')
const { default: StockCountPage } = await import('../src/app/(admin)/stoc/inventar/page')

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role)
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: 'x@example.com', active: true, ...preset }
}

let productId: number
let requestId: number
const actors = {} as Record<TeamRole, Actor>

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 2 })
  for (const role of ['vanzari', 'depozit', 'vede', 'admin', 'altfel'] as TeamRole[]) actors[role] = await actorWith(role)
  const ctx = createContext(db, actors.depozit)
  const created = await createProduct(ctx, { ...emptyProductForm, title: 'Produs stoc pagină', priceUnit: 'sac' })
  if (!created.ok) throw new Error('n-a mers produsul')
  productId = created.data.id
  const received = await receiveStock(ctx, { lines: [{ productId, quantity: 4 }] })
  if (!received.ok) throw new Error('n-a mers intrarea')
  const [request] = await db
    .insert(quoteRequests)
    .values({ name: 'Test local', phone: '0700000000', origin: 'telefon', stage: 'castigata' })
    .returning({ id: quoteRequests.id })
  requestId = request!.id
  await db.insert(quoteRequestItems).values({ requestId, kind: 'product', productId, label: 'Produs stoc pagină', quantity: 2, unit: 'sac' })
})

afterAll(async () => {
  await db.$client.end()
})

const search = (params: Record<string, string>) => ({ searchParams: Promise.resolve(params) })

const pages = {
  list: () => StockPage(search({ cauta: 'stoc pagina', arata: 'nenumarat' })),
  product: () => StockProductPage({ params: Promise.resolve({ id: String(productId) }) }),
  missing: () => StockProductPage({ params: Promise.resolve({ id: '999999' }) }),
  odd: () => StockProductPage({ params: Promise.resolve({ id: 'abc' }) }),
  movements: () => StockMovementsPage(search({ produs: String(productId), fel: 'intrare', de: '2026-01-01' })),
  older: () => StockMovementsPage(search({ inainte: '999999', fel: 'intrare' })),
  receipt: () => StockReceiptPage(search({ produs: String(productId) })),
  issue: () => StockIssuePage(search({ cerere: String(requestId) })),
  count: () => StockCountPage(search({ arata: 'nenumarat' })),
  countOne: () => StockCountPage(search({ produs: String(productId) })),
}

const READ: (keyof typeof pages)[] = ['list', 'product', 'movements', 'older']
const WRITE: (keyof typeof pages)[] = [...READ, 'receipt', 'issue', 'count', 'countOne']

/** Ce pagini se deschid la fiecare rol (restul: 404). */
const OPENS: Record<TeamRole, (keyof typeof pages)[]> = {
  vanzari: READ,
  depozit: WRITE,
  vede: READ,
  admin: WRITE,
  altfel: [],
}

describe('paginile de stoc după rol', () => {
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
