import { describe, expect, it } from 'vitest'

import {
  can,
  cleanPermissions,
  isActive,
  isAdmin,
  MODULES,
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  permissionsForRole,
  roleForPermissions,
  type PermissionAction,
  type PermissionModule,
  type TeamRole,
} from '../src/permissions'
import { requireAdmin, requirePermission, type Actor } from '../src/services/context'
import { contextFor } from './helpers'

const actorWithRole = (role: TeamRole, overrides: Partial<Actor> = {}): Actor => ({
  id: 'test',
  name: 'Test local',
  email: 'test@example.com',
  active: true,
  ...permissionsForRole(role),
  ...overrides,
})

/** Ce poate fiecare presetare, modul cu modul (r = vede, c = adaugă, u = modifică, d = șterge). */
const EXPECTED: Record<Exclude<TeamRole, 'altfel'>, Record<PermissionModule, string>> = {
  vanzari: { cereri: 'rcu', clienti: 'rcu', produse: 'r', categorii: 'r', furnizori: '', setari: '', stoc: 'r', flota: '' },
  depozit: {
    cereri: 'r',
    clienti: '',
    produse: 'rcud',
    categorii: 'rcud',
    furnizori: 'rcud',
    setari: '',
    stoc: 'rcud',
    flota: 'r',
  },
  vede: { cereri: 'r', clienti: 'r', produse: 'r', categorii: 'r', furnizori: 'r', setari: 'r', stoc: 'r', flota: 'r' },
  admin: {
    cereri: 'rcud',
    clienti: 'rcud',
    produse: 'rcud',
    categorii: 'rcud',
    furnizori: 'rcud',
    setari: 'rcud',
    stoc: 'rcud',
    flota: 'rcud',
  },
}

const LETTER: Record<PermissionAction, string> = { read: 'r', create: 'c', update: 'u', delete: 'd' }

describe('presetările de rol', () => {
  for (const [role, modules] of Object.entries(EXPECTED) as [Exclude<TeamRole, 'altfel'>, Record<PermissionModule, string>][]) {
    it(`${role}: exact drepturile de pe ecranul Echipa`, () => {
      const actor = actorWithRole(role)
      for (const module of PERMISSION_MODULES) {
        for (const action of PERMISSION_ACTIONS) {
          expect(can(actor, module, action), `${role} ${module}.${action}`).toBe(modules[module].includes(LETTER[action]))
        }
      }
    })
  }

  it('doar „admin” ține isAdmin', () => {
    expect(permissionsForRole('admin').isAdmin).toBe(true)
    for (const role of ['vanzari', 'depozit', 'vede', 'altfel'] as const) expect(permissionsForRole(role).isAdmin).toBe(false)
  })

  it('„altfel” păstrează bifele de mână, curățate', () => {
    const result = permissionsForRole('altfel', {
      furnizori: { read: true, delete: true, create: false },
      setari: { read: true, create: true, delete: true },
      clienti: { update: true },
    })
    expect(result.permissions).toEqual({ furnizori: { read: true, delete: true }, setari: { read: true } })
  })

  it('presetările nu se strică dacă cineva schimbă rezultatul', () => {
    const first = permissionsForRole('depozit')
    first.permissions.produse!.delete = false
    expect(permissionsForRole('depozit').permissions.produse?.delete).toBe(true)
  })

  it('recunoaște presetarea după bife (pentru copierea din Payload)', () => {
    for (const role of ['vanzari', 'depozit', 'vede'] as const) {
      expect(roleForPermissions(false, permissionsForRole(role).permissions)).toBe(role)
    }
    expect(roleForPermissions(true, {})).toBe('admin')
    expect(roleForPermissions(false, { furnizori: { read: true } })).toBe('altfel')
  })

  it('„Date de pe site” are doar Vede și Modifică', () => {
    expect(MODULES.find((m) => m.id === 'setari')?.actions).toEqual(['read', 'update'])
    expect(cleanPermissions({ setari: { read: true, update: true, delete: true } })).toEqual({
      setari: { read: true, update: true },
    })
  })
})

describe('can / isActive / isAdmin', () => {
  it('un cont oprit nu poate nimic, nici ca administrator', () => {
    const admin = actorWithRole('admin', { active: false })
    expect(isActive(admin)).toBe(false)
    expect(isAdmin(admin)).toBe(false)
    expect(can(admin, 'furnizori', 'read')).toBe(false)
  })

  it('fără cont, nimic', () => {
    expect(can(null, 'cereri', 'read')).toBe(false)
    expect(isAdmin(undefined)).toBe(false)
  })

  it('un cont fără câmpul „activ” (null) contează ca activ', () => {
    expect(can({ active: null, permissions: { cereri: { read: true } } }, 'cereri', 'read')).toBe(true)
  })
})

describe('requirePermission', () => {
  const db = {} as never

  it('întoarce colegul când are dreptul', () => {
    const actor = actorWithRole('depozit')
    const result = requirePermission(contextFor(db, actor), 'furnizori', 'delete')
    expect(result).toEqual({ ok: true, data: actor })
  })

  it('forbidden, cu ce drept lipsește și la cine se cere', () => {
    const result = requirePermission(contextFor(db, actorWithRole('vede')), 'furnizori', 'update')
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('forbidden')
    expect(result.error.message).toBe(
      'Îți lipsește dreptul „Modifică” la Furnizori. Cere-i unui administrator să ți-l dea.',
    )
  })

  it('forbidden fără cont sau cu cont oprit', () => {
    for (const actor of [null, actorWithRole('admin', { active: false })]) {
      const result = requirePermission(contextFor(db, actor), 'cereri', 'read')
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
  })

  it('requireAdmin: doar administratorul', () => {
    expect(requireAdmin(contextFor(db, actorWithRole('admin'))).ok).toBe(true)
    const denied = requireAdmin(contextFor(db, actorWithRole('depozit')))
    expect(denied.ok).toBe(false)
    if (!denied.ok) expect(denied.error).toEqual({ code: 'forbidden', message: 'Doar un administrator poate face asta.' })
  })
})
