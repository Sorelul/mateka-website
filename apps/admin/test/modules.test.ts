import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { describe, expect, it } from 'vitest'

import { ADMIN_MODULES, canSeeModule, moduleAt, visibleModules } from '../src/lib/modules'

const ids = (role: TeamRole, active = true) => visibleModules({ active, ...permissionsForRole(role) }).map((m) => m.id)

describe('meniul după drepturi', () => {
  it('fiecare presetare vede doar modulele cu „Vede”', () => {
    expect(ids('vanzari')).toEqual(['cereri', 'clienti', 'produse', 'categorii', 'stoc'])
    expect(ids('depozit')).toEqual(['cereri', 'produse', 'categorii', 'furnizori', 'stoc', 'flota'])
    expect(ids('vede')).toEqual(['cereri', 'clienti', 'produse', 'categorii', 'furnizori', 'stoc', 'flota', 'date-site'])
    expect(ids('admin')).toEqual(ADMIN_MODULES.map((m) => m.id))
    expect(ids('altfel')).toEqual([])
  })

  it('Echipa doar pentru administratori, iar un cont oprit nu vede nimic', () => {
    const echipa = moduleAt('echipa')!
    expect(canSeeModule({ active: true, ...permissionsForRole('vede') }, echipa)).toBe(false)
    expect(canSeeModule({ active: true, ...permissionsForRole('admin') }, echipa)).toBe(true)
    expect(ids('admin', false)).toEqual([])
  })

  it('adresele modulelor sunt unice și în română', () => {
    const hrefs = ADMIN_MODULES.map((m) => m.href)
    expect(new Set(hrefs).size).toBe(hrefs.length)
    expect(moduleAt('furnizori')?.label).toBe('Furnizori')
    expect(moduleAt('nu-exista')).toBeUndefined()
  })
})
