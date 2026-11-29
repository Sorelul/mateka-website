import { describe, expect, it } from 'vitest'

import { safeReturn } from '../src/lib/safe-return'

describe('safeReturn (unde se întoarce omul după login)', () => {
  it('păstrează paginile din admin, cu căutarea', () => {
    expect(safeReturn('/furnizori')).toBe('/furnizori')
    expect(safeReturn('/furnizori?cauta=lemn%20tare')).toBe('/furnizori?cauta=lemn%20tare')
    expect(safeReturn('/furnizori/12')).toBe('/furnizori/12')
  })

  it('fără valoare sau cu ceva ciudat: Acasă', () => {
    for (const value of [undefined, null, '', 'furnizori', 'http://admin.invalid/x']) {
      expect(safeReturn(value), String(value)).toBe('/')
    }
  })

  it('nu trimite niciodată pe alt site', () => {
    for (const value of [
      '//rau.example',
      '/\\rau.example',
      '/\t/rau.example',
      '/\n/rau.example',
      '/./' + '/rau.example',
      '/.//rau.example',
      '/%09/rau.example',
      'https://rau.example',
      'javascript:alert(1)',
      '/\\\\rau.example',
    ]) {
      const result = safeReturn(value)
      expect(result.startsWith('/'), value).toBe(true)
      expect(result.startsWith('//'), value).toBe(false)
      expect(new URL(result, 'https://admin.matekaprodistribution.ro').origin, value).toBe(
        'https://admin.matekaprodistribution.ro',
      )
    }
    expect(safeReturn('/\t/rau.example')).toBe('/')
    expect(safeReturn('/.//rau.example')).toBe('/')
  })

  it('fără fragment (#) și fără alte părți decât calea și căutarea', () => {
    expect(safeReturn('/furnizori?cauta=x#sus')).toBe('/furnizori?cauta=x')
  })
})
