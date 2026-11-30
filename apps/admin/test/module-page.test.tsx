/**
 * Pagina „În lucru” (`/[modul]`): un modul pe care colegul nu-l poate vedea răspunde 404, pentru
 * fiecare presetare de rol. Sesiunea și `notFound` sunt înlocuite, ca pagina să se poată chema direct.
 */
import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import type { Actor } from '@mateka/core/services/context'
import { beforeEach, describe, expect, it, vi } from 'vitest'

let current: Actor

vi.mock('@/lib/session', () => ({
  requireActor: async () => current,
  getActor: async () => current,
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT')
  },
}))

const { default: ModulePage } = await import('../src/app/(admin)/[modul]/page')

const SEGMENTS = [
  'cereri',
  'clienti',
  'produse',
  'categorii',
  'furnizori',
  'stoc',
  'masini',
  'date-site',
  'echipa',
  'nu-exista',
] as const

/** Ce module vede fiecare presetare (restul: 404). */
const VISIBLE: Record<TeamRole, readonly string[]> = {
  vanzari: ['cereri', 'clienti', 'produse', 'categorii', 'stoc'],
  depozit: ['cereri', 'produse', 'categorii', 'furnizori', 'stoc', 'masini'],
  vede: ['cereri', 'clienti', 'produse', 'categorii', 'furnizori', 'stoc', 'masini', 'date-site'],
  admin: ['cereri', 'clienti', 'produse', 'categorii', 'furnizori', 'stoc', 'masini', 'date-site', 'echipa'],
  altfel: [],
}

const actorWith = (role: TeamRole): Actor => ({
  id: 'test',
  name: 'Test local',
  email: 'test@example.com',
  active: true,
  ...permissionsForRole(role),
})

const render = (segment: string) => ModulePage({ params: Promise.resolve({ modul: segment }) })

describe('/[modul] după rol', () => {
  beforeEach(() => {
    current = actorWith('altfel')
  })

  for (const role of Object.keys(VISIBLE) as TeamRole[]) {
    it(`${role}: modulele pe care nu le vede răspund 404`, async () => {
      current = actorWith(role)
      for (const segment of SEGMENTS) {
        if (VISIBLE[role].includes(segment)) {
          await expect(render(segment), `${role} /${segment}`).resolves.toBeTruthy()
        } else {
          await expect(render(segment), `${role} /${segment}`).rejects.toThrow('NEXT_NOT_FOUND')
        }
      }
    })
  }
})
