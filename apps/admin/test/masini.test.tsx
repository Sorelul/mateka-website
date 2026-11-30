/**
 * Mașinile în admin, pe baza de test: paginile răspund 404 fără „Vede” la Mașini, „Mașină nouă” cere
 * „Adaugă”, iar acțiunile răspund `forbidden` celor fără drept (verificarea e în serviciu). Sesiunea e
 * înlocuită (ca în module-page.test.tsx).
 */
import { randomUUID } from 'node:crypto'

import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createDb, type Db } from '@mateka/db'
import { users, vehicles } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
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

const revalidated: string[] = []
vi.mock('next/cache', () => ({ revalidatePath: (path: string) => void revalidated.push(path) }))

const { default: VehiclesPage } = await import('../src/app/(admin)/masini/page')
const { default: NewVehiclePage } = await import('../src/app/(admin)/masini/nou/page')
const { default: VehiclePage } = await import('../src/app/(admin)/masini/[id]/page')
const actions = await import('../src/app/(admin)/masini/actions')

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role)
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: 'x@example.com', active: true, ...preset }
}

const actors = {} as Record<TeamRole, Actor>
let vehicleId: number

const vehicleForm = (plate: string) => ({
  kind: 'duba',
  plate,
  name: 'Test local',
  brand: '',
  model: '',
  year: '',
  vin: '',
  note: '',
  km: '',
})

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 2 })
  for (const role of ['vanzari', 'depozit', 'vede', 'admin', 'altfel'] as TeamRole[]) actors[role] = await actorWith(role)
  current = actors.admin
  const created = await actions.createVehicleAction(vehicleForm('TL 00 TST'))
  if (!created.ok) throw new Error(created.error.message)
  vehicleId = created.data.id
  const paper = await actions.addVehicleDocumentAction({
    vehicleId,
    currentId: null,
    kind: 'itp',
    label: '',
    validFrom: '',
    validUntil: '2027-03-12',
    reference: '',
    provider: '',
    cost: '',
    note: '',
  })
  if (!paper.ok) throw new Error(paper.error.message)
})

afterAll(async () => {
  await db.$client.end()
})

const pages = {
  list: () => VehiclesPage({ searchParams: Promise.resolve({}) }),
  search: () => VehiclesPage({ searchParams: Promise.resolve({ cauta: 'tl00tst', scoase: '1' }) }),
  create: () => NewVehiclePage(),
  vehicle: () => VehiclePage({ params: Promise.resolve({ id: String(vehicleId) }) }),
  missing: () => VehiclePage({ params: Promise.resolve({ id: '999999' }) }),
  odd: () => VehiclePage({ params: Promise.resolve({ id: 'abc' }) }),
}

const READ: (keyof typeof pages)[] = ['list', 'search', 'vehicle']
const OPENS: Record<TeamRole, (keyof typeof pages)[]> = {
  vanzari: [],
  depozit: READ,
  vede: READ,
  admin: [...READ, 'create'],
  altfel: [],
}

describe('paginile de mașini după rol', () => {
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

describe('acțiunile', () => {
  it('fără drept: forbidden și nimic scris; cu drept: salvează și reface lista și Acasă', async () => {
    for (const role of ['vanzari', 'depozit', 'vede'] as TeamRole[]) {
      current = actors[role]
      const created = await actions.createVehicleAction(vehicleForm('TL 01 TST'))
      expect(created.ok ? null : created.error.code, role).toBe('forbidden')
      const archived = await actions.setVehicleArchivedAction({ id: vehicleId, version: 1, archived: true })
      expect(archived.ok ? null : archived.error.code, role).toBe('forbidden')
      const removed = await actions.deleteVehicleAction({ id: vehicleId, version: 1 })
      expect(removed.ok ? null : removed.error.code, role).toBe('forbidden')
    }
    expect(await db.select().from(vehicles).where(eq(vehicles.plateKey, 'TL01TST'))).toHaveLength(0)

    current = actors.admin
    revalidated.length = 0
    const km = await actions.updateVehicleKmAction({ id: vehicleId, version: 1, km: '1000' })
    expect(km).toEqual({ ok: true, data: { id: vehicleId, version: 2 } })
    expect(revalidated).toEqual(['/masini', '/'])
  })
})
