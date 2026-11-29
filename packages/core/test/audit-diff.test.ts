import { describe, expect, it } from 'vitest'

import { diffChanges, sameValue } from '../src/audit'

describe('sameValue / diffChanges', () => {
  it('ordinea cheilor din jsonb nu e o schimbare', () => {
    expect(sameValue({ read: true, create: true, delete: false, update: true }, { read: true, create: true, update: true, delete: false })).toBe(true)
    expect(sameValue([{ number: '0722', label: 'Birou' }], [{ label: 'Birou', number: '0722' }])).toBe(true)
    expect(sameValue({ cereri: { read: true, update: true } }, { cereri: { update: true, read: true } })).toBe(true)
  })

  it('o valoare schimbată sau ordinea dintr-o listă rămân schimbări', () => {
    expect(sameValue({ read: true }, { read: false })).toBe(false)
    expect(sameValue(['a', 'b'], ['b', 'a'])).toBe(false)
  })

  it('diffChanges ignoră câmpurile doar reordonate', () => {
    const before = { name: 'Maria', permissions: { produse: { read: true, delete: true, update: true, create: true } } }
    expect(diffChanges(before, { name: 'Maria', permissions: { produse: { read: true, create: true, update: true, delete: true } } })).toBeNull()
    expect(diffChanges(before, { name: 'Maria P.' })).toEqual({ name: { from: 'Maria', to: 'Maria P.' } })
  })
})
