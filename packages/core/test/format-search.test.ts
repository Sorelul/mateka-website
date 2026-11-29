import { describe, expect, it } from 'vitest'

import { diffChanges } from '../src/audit'
import {
  countRo,
  formatAgo,
  formatDecimal,
  formatLei,
  formatVolume,
  formatWhen,
  greetingFor,
  parseLei,
} from '../src/format'
import { buildSearchText, likeContains, normalizeEmail, normalizePhone, normalizeSearch, searchTerms, slugify } from '../src/search'

describe('format', () => {
  it('lei din bani', () => {
    expect(formatLei(145_000)).toBe('1.450,00 lei')
    expect(formatLei(5)).toBe('0,05 lei')
    expect(formatLei(0)).toBe('0,00 lei')
    expect(formatLei(123_456_789)).toBe('1.234.567,89 lei')
    expect(formatLei(-2_550)).toBe('-25,50 lei')
  })

  it('lei scriși de om → bani', () => {
    expect(parseLei('1.450,50')).toBe(145_050)
    expect(parseLei('1450.5')).toBe(145_050)
    expect(parseLei('1.450')).toBe(145_000)
    expect(parseLei('12 lei')).toBe(1_200)
    expect(parseLei('abc')).toBeNull()
    expect(parseLei('')).toBeNull()
  })

  it('volume și numere', () => {
    expect(formatVolume(0.6)).toBe('0,600 m³')
    expect(formatVolume(1.05)).toBe('1,050 m³')
    expect(formatVolume(1234.5)).toBe('1.234,500 m³')
    expect(formatDecimal(2.5, 1)).toBe('2,5')
  })

  it('câte lucruri, cu „de” de la 20', () => {
    expect(countRo(1, 'un produs', 'produse')).toBe('un produs')
    expect(countRo(2, 'un produs', 'produse')).toBe('2 produse')
    expect(countRo(19, 'un produs', 'produse')).toBe('19 produse')
    expect(countRo(20, 'un produs', 'produse')).toBe('20 de produse')
    expect(countRo(101, 'un produs', 'produse')).toBe('101 produse')
    expect(countRo(120, 'un produs', 'produse')).toBe('120 de produse')
    expect(countRo(0, 'un produs', 'produse')).toBe('0 produse')
  })

  it('date în ora României, oricare ar fi fusul serverului', () => {
    // 29 nov. 2026, 14:30 la București (iarna, UTC+2).
    const now = new Date('2026-11-29T12:30:00Z')
    expect(formatWhen(new Date('2026-11-29T12:30:00Z'), now)).toBe('azi, 14:30')
    expect(formatWhen(new Date('2026-11-28T15:40:00Z'), now)).toBe('ieri, 17:40')
    // 22:30 UTC pe 28 = 00:30 pe 29 la București: tot „azi”.
    expect(formatWhen(new Date('2026-11-28T22:30:00Z'), now)).toBe('azi, 00:30')
    expect(formatWhen(new Date('2026-11-12T07:15:00Z'), now)).toBe('12 nov., 09:15')
    // Vara, UTC+3.
    expect(formatWhen(new Date('2026-07-01T06:05:00Z'), now)).toBe('1 iul., 09:05')
    expect(formatWhen(new Date('2025-11-12T07:15:00Z'), now)).toBe('12 nov. 2025')
  })

  it('„acum …”', () => {
    const now = new Date('2026-11-29T12:30:00Z')
    expect(formatAgo(new Date('2026-11-29T12:29:40Z'), now)).toBe('chiar acum')
    expect(formatAgo(new Date('2026-11-29T12:18:00Z'), now)).toBe('acum 12 minute')
    expect(formatAgo(new Date('2026-11-29T12:05:00Z'), now)).toBe('acum 25 de minute')
    expect(formatAgo(new Date('2026-11-29T11:30:00Z'), now)).toBe('acum o oră')
    expect(formatAgo(new Date('2026-11-27T12:30:00Z'), now)).toBe('acum 2 zile')
  })

  it('salutul după ora din România', () => {
    expect(greetingFor(new Date('2026-11-29T06:00:00Z'))).toBe('Bună dimineața')
    expect(greetingFor(new Date('2026-11-29T12:30:00Z'))).toBe('Bună ziua')
    expect(greetingFor(new Date('2026-11-29T18:00:00Z'))).toBe('Bună seara')
  })
})

describe('search', () => {
  it('fără diacritice (și cu sedilă), dimensiuni lipite', () => {
    expect(normalizeSearch('Scândură 2,5 × 15 cm')).toBe('scandura 2.5x15 cm')
    expect(normalizeSearch('ȘIPCĂ țâță')).toBe('sipca tata')
    expect(normalizeSearch('şipcă ţâţă')).toBe('sipca tata')
    expect(normalizeSearch('  Dulap   5 x 10 ')).toBe('dulap 5x10')
  })

  it('cuvintele căutate și textul de căutare', () => {
    expect(searchTerms('Lemn  Țărănesc')).toEqual(['lemn', 'taranesc'])
    expect(searchTerms('')).toEqual([])
    expect(buildSearchText('Depozitul Țărănesc', null, 'Ion, 0722 000 101')).toBe('depozitul taranesc ion 0722 000 101')
    expect(likeContains('50%_a\\b')).toBe('%50\\%\\_a\\\\b%')
  })

  it('telefoane normalizate ca în schema.md (toE164 fără +)', () => {
    expect(normalizePhone('0722 523 308')).toBe('40722523308')
    expect(normalizePhone('+40 722 523 308')).toBe('40722523308')
    expect(normalizePhone('0040722523308')).toBe('40722523308')
    expect(normalizePhone('722 523 308')).toBe('40722523308')
    expect(normalizePhone('+49 151 23456789')).toBe('4915123456789')
    expect(normalizePhone('123')).toBeNull()
    expect(normalizePhone(null)).toBeNull()
  })

  it('emailuri și adrese', () => {
    expect(normalizeEmail('  Ion@Example.COM ')).toBe('ion@example.com')
    expect(normalizeEmail('fara-arond')).toBeNull()
    expect(slugify('Scândură 2,5 × 15 cm')).toBe('scandura-2-5-x-15-cm')
  })
})

describe('diffChanges', () => {
  it('doar câmpurile schimbate, cu valoarea veche și cea nouă', () => {
    expect(diffChanges({ name: 'A', notes: null, website: 'x' }, { name: 'B', notes: null, website: 'x' })).toEqual({
      name: { from: 'A', to: 'B' },
    })
    expect(diffChanges({ name: 'A' }, { name: 'A' })).toBeNull()
  })
})
