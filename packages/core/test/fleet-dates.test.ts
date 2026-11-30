/**
 * Termenele actelor de mașină, fără bază: ziua din București în jurul miezului nopții (iarna 22:00 UTC,
 * vara 21:00 UTC) și în zilele cu schimbarea orei, zilele numărate pe calendar, textele de pe ecran,
 * seriile și bulinele.
 */
import { describe, expect, it } from 'vitest'

import {
  compareUrgency,
  documentFormSchema,
  emptyDocumentForm,
  groupPapers,
  newVehicleFormSchema,
  emptyVehicleForm,
  normalizePlate,
  displayPlate,
  paperChips,
  parseKm,
  urgencyOf,
  vehicleLabel,
  type PaperLike,
} from '../src/forms/fleet'
import {
  addDays,
  bucharestDay,
  daysFromTo,
  daysLeftText,
  formatDay,
  isDay,
  isFarFuture,
  paperDeadline,
  parseDayInput,
  periodEnd,
} from '../src/forms/fleet-dates'

/** Ultima duminică din lună (schimbarea orei în UE se face atunci, la 01:00 UTC). */
const lastSunday = (year: number, month: number) => {
  const last = new Date(Date.UTC(year, month, 0))
  return last.getUTCDate() - last.getUTCDay()
}

describe('ziua din București', () => {
  it('schimbarea orei în 2026: 29 martie și 25 octombrie', () => {
    expect(lastSunday(2026, 3)).toBe(29)
    expect(lastSunday(2026, 10)).toBe(25)
  })

  it('iarna, miezul nopții e la 22:00 UTC', () => {
    expect(bucharestDay(new Date('2026-11-29T21:59:59.999Z'))).toBe('2026-11-29')
    expect(bucharestDay(new Date('2026-11-29T22:00:00.000Z'))).toBe('2026-11-30')
    // Revelionul: în UTC e încă anul vechi.
    expect(bucharestDay(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01')
  })

  it('vara, miezul nopții e la 21:00 UTC', () => {
    expect(bucharestDay(new Date('2026-07-14T20:59:59.999Z'))).toBe('2026-07-14')
    expect(bucharestDay(new Date('2026-07-14T21:00:00.000Z'))).toBe('2026-07-15')
  })

  it('în ziua în care se dă ora înainte (29 martie 2026)', () => {
    // Miezul nopții spre 29 martie e încă pe ora de iarnă (22:00 UTC pe 28).
    expect(bucharestDay(new Date('2026-03-28T21:59:59Z'))).toBe('2026-03-28')
    expect(bucharestDay(new Date('2026-03-28T22:00:00Z'))).toBe('2026-03-29')
    // La 01:00 UTC ora trece de la 03:00 la 04:00; ziua rămâne 29.
    expect(bucharestDay(new Date('2026-03-29T00:59:59Z'))).toBe('2026-03-29')
    expect(bucharestDay(new Date('2026-03-29T01:00:00Z'))).toBe('2026-03-29')
    // Miezul nopții spre 30 martie e pe ora de vară (21:00 UTC pe 29).
    expect(bucharestDay(new Date('2026-03-29T20:59:59Z'))).toBe('2026-03-29')
    expect(bucharestDay(new Date('2026-03-29T21:00:00Z'))).toBe('2026-03-30')
  })

  it('în ziua în care se dă ora înapoi (25 octombrie 2026)', () => {
    expect(bucharestDay(new Date('2026-10-24T20:59:59Z'))).toBe('2026-10-24')
    expect(bucharestDay(new Date('2026-10-24T21:00:00Z'))).toBe('2026-10-25')
    expect(bucharestDay(new Date('2026-10-25T00:59:59Z'))).toBe('2026-10-25')
    expect(bucharestDay(new Date('2026-10-25T01:00:00Z'))).toBe('2026-10-25')
    expect(bucharestDay(new Date('2026-10-25T21:59:59Z'))).toBe('2026-10-25')
    expect(bucharestDay(new Date('2026-10-25T22:00:00Z'))).toBe('2026-10-26')
  })
})

describe('zile pe calendar', () => {
  it('peste schimbarea orei, o zi e o zi', () => {
    expect(daysFromTo('2026-03-28', '2026-03-30')).toBe(2)
    expect(daysFromTo('2026-10-24', '2026-10-26')).toBe(2)
    expect(daysFromTo('2026-03-30', '2026-03-28')).toBe(-2)
    expect(daysFromTo('2026-12-31', '2027-01-01')).toBe(1)
    expect(daysFromTo('2028-02-28', '2028-03-01')).toBe(2)
  })

  it('ziua de după și ultima zi a unei perioade', () => {
    expect(addDays('2027-03-12', 1)).toBe('2027-03-13')
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29')
    expect(periodEnd('2026-03-13', 12)).toBe('2027-03-12')
    expect(periodEnd('2026-03-13', 6)).toBe('2026-09-12')
    expect(periodEnd('2026-01-01', 12)).toBe('2026-12-31')
    expect(periodEnd('2026-01-31', 1)).toBe('2026-02-27')
  })

  it('zile adevărate și date scrise de om', () => {
    expect(isDay('2026-02-28')).toBe(true)
    expect(isDay('2026-02-30')).toBe(false)
    expect(isDay('2026-13-01')).toBe(false)
    expect(isDay('12.03.2027')).toBe(false)
    expect(parseDayInput('2027-03-12')).toBe('2027-03-12')
    expect(parseDayInput(' 12.03.2027 ')).toBe('2027-03-12')
    expect(parseDayInput('1/3/2027')).toBe('2027-03-01')
    expect(parseDayInput('30.02.2027')).toBeNull()
    expect(parseDayInput('0202-03-12')).toBeNull()
    expect(parseDayInput('2200-01-01')).toBeNull()
    expect(parseDayInput('')).toBeNull()
    expect(formatDay('2027-03-12')).toBe('12.03.2027')
  })
})

describe('o ultimă zi prea departe', () => {
  it('peste 5 ani de azi cere confirmare; până la 5 ani inclusiv, nu', () => {
    expect(isFarFuture('2031-11-30', '2026-11-30')).toBe(false)
    expect(isFarFuture('2031-12-01', '2026-11-30')).toBe(true)
    expect(isFarFuture('2072-03-12', '2026-11-30')).toBe(true)
    expect(isFarFuture('2033-02-28', '2028-02-29')).toBe(false)
    expect(isFarFuture('2033-03-01', '2028-02-29')).toBe(true)
  })
})

describe('starea unui act', () => {
  it('expirat, expiră curând (cel mult 30 de zile, inclusiv), în regulă', () => {
    const today = '2026-11-30'
    expect(paperDeadline('2026-11-27', today)).toEqual({ state: 'expired', days: -3, text: 'a expirat de 3 zile' })
    expect(paperDeadline('2026-11-29', today)).toEqual({ state: 'expired', days: -1, text: 'a expirat ieri' })
    expect(paperDeadline('2026-11-30', today)).toEqual({ state: 'soon', days: 0, text: 'expiră azi' })
    expect(paperDeadline('2026-12-01', today)).toEqual({ state: 'soon', days: 1, text: 'expiră mâine' })
    expect(paperDeadline('2026-12-12', today)).toEqual({ state: 'soon', days: 12, text: 'încă 12 zile' })
    expect(paperDeadline('2026-12-30', today).state).toBe('soon')
    expect(paperDeadline('2026-12-31', today)).toEqual({ state: 'ok', days: 31, text: 'încă 31 de zile' })
  })

  it('la 00:30 în București, actul valabil până ieri a expirat, deși în UTC e încă ieri', () => {
    const now = new Date('2026-11-29T22:30:00Z')
    expect(paperDeadline('2026-11-29', bucharestDay(now)).state).toBe('expired')
    expect(paperDeadline('2026-11-30', bucharestDay(now)).text).toBe('expiră azi')
  })

  it('textele', () => {
    expect(daysLeftText(-20)).toBe('a expirat de 20 de zile')
    expect(daysLeftText(2)).toBe('încă 2 zile')
    expect(daysLeftText(101)).toBe('încă 101 zile')
  })
})

describe('numărul de înmatriculare', () => {
  it('cheia: litere mari, fără spații, cratime și puncte', () => {
    expect(normalizePlate(' tl 12-abc ')).toBe('TL12ABC')
    expect(normalizePlate('TL.12.ABC')).toBe('TL12ABC')
    expect(displayPlate(' tl  12 abc ')).toBe('TL 12 ABC')
  })

  it('mașinile de drum cer număr; stivuitorul merge doar cu nume', () => {
    const check = (values: Partial<typeof emptyVehicleForm>) => newVehicleFormSchema.safeParse({ ...emptyVehicleForm, ...values })
    const first = (values: Partial<typeof emptyVehicleForm>) => {
      const parsed = check(values)
      return parsed.success ? null : Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]))
    }
    expect(first({ kind: 'camion', plate: '' })?.plate).toContain('Scrie numărul')
    expect(first({ kind: 'duba', plate: 'TL 12 ȘȘȘ' })?.plate).toContain('doar litere și cifre')
    expect(first({ kind: 'stivuitor', plate: '', name: '' })?.name).toContain('nume')
    expect(first({ kind: 'stivuitor', plate: '', name: 'Stivuitorul mare' })).toBeNull()
    expect(first({ kind: 'camion', plate: 'TL 00 TST', year: '1890' })?.year).toContain('Anul')
    expect(first({ kind: 'camion', plate: 'TL 00 TST', km: '12a' })?.km).toContain('fără zecimale')
    expect(parseKm('123.456')).toBe(123456)
    expect(parseKm('123 456')).toBe(123456)
    expect(parseKm('-5')).toBeNull()
    // Punctul e doar despărțitor de mii; zecimalele nu trec.
    expect(parseKm('1.250')).toBe(1250)
    expect(parseKm('1.234.567')).toBe(1234567)
    expect(parseKm('1250.5')).toBeNull()
    expect(parseKm('1250,5')).toBeNull()
    expect(parseKm('1.25')).toBeNull()
    expect(parseKm('12.3456')).toBeNull()
    expect(parseKm('12345678')).toBeNull()
  })
})

describe('formularul unui act', () => {
  const issues = (values: Record<string, string>) => {
    const parsed = documentFormSchema.safeParse({ ...emptyDocumentForm(), ...values })
    return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]))
  }

  it('ultima zi e obligatorie, prima zi nu poate fi după ea, „altul” cere nume', () => {
    expect(issues({})).toHaveProperty('validUntil')
    expect(issues({ validUntil: '2027-02-30' }).validUntil).toContain('nu arată bine')
    expect(issues({ validFrom: '2027-03-13', validUntil: '2027-03-12' }).validUntil).toContain('înaintea')
    expect(issues({ kind: 'altul', validUntil: '2027-03-12', label: ' — ' })).toHaveProperty('label')
    expect(issues({ validUntil: '2027-03-12', cost: '12,5,5' })).toHaveProperty('cost')
    expect(issues({ validFrom: '2026-03-13', validUntil: '2027-03-12', cost: '1.450,50' })).toEqual({})
  })
})

describe('seriile și bulinele', () => {
  const doc = (overrides: Partial<PaperLike> & Pick<PaperLike, 'id' | 'kind' | 'validUntil'>): PaperLike => ({
    label: null,
    labelKey: null,
    closedAt: null,
    ...overrides,
  })
  const today = '2026-11-30'

  it('actul de acum e cel cu ultima zi cea mai târzie; la egalitate, cel scris ultimul', () => {
    const series = groupPapers(
      [
        doc({ id: 1, kind: 'itp', validUntil: '2026-12-10' }),
        doc({ id: 2, kind: 'itp', validUntil: '2025-12-10' }),
        doc({ id: 3, kind: 'rca', validUntil: '2027-01-01' }),
        doc({ id: 4, kind: 'rca', validUntil: '2027-01-01' }),
        doc({ id: 5, kind: 'altul', label: 'Extinctor', labelKey: 'extinctor', validUntil: '2026-11-01' }),
      ],
      today,
    )
    expect(series.map((item) => [item.key, item.current.id, item.older.map((older) => older.id)])).toEqual([
      ['itp', 1, [2]],
      ['rca', 4, [3]],
      ['altul:extinctor', 5, []],
    ])
    expect(series[2]!.title).toBe('Extinctor')
  })

  it('lipsește doar ce trebuie să aibă felul mașinii; seria oprită nu dă alertă și nici „lipsește”', () => {
    const series = groupPapers(
      [
        doc({ id: 1, kind: 'itp', validUntil: '2026-11-27' }),
        doc({ id: 2, kind: 'rovinieta', validUntil: '2026-01-01', closedAt: new Date() }),
        doc({ id: 3, kind: 'casco', validUntil: '2027-06-01' }),
      ],
      today,
    )
    const chips = paperChips({ kind: 'duba', archived: false }, series)
    expect(chips.map((chip) => [chip.title, chip.state, chip.text, chip.when])).toEqual([
      ['ITP', 'expired', 'ITP până la 27.11.2026', 'a expirat de 3 zile'],
      ['RCA', 'missing', 'RCA lipsește', ''],
      ['CASCO', 'ok', 'CASCO până la 01.06.2027', 'încă 183 de zile'],
    ])
    expect(paperChips({ kind: 'duba', archived: true }, series)).toEqual([])
    expect(paperChips({ kind: 'stivuitor', archived: false }, [])).toMatchObject([{ title: 'ISCIR', state: 'missing' }])
    expect(paperChips({ kind: 'altul', archived: false }, [])).toEqual([])
  })

  it('cea mai urgentă întâi: expirat, expiră curând, lipsește, în regulă, fără acte', () => {
    const urgency = (documents: PaperLike[], kind: 'duba' | 'altul' = 'duba') =>
      urgencyOf(paperChips({ kind, archived: false }, groupPapers(documents, today)))
    const all = (itp: string) => [
      doc({ id: 1, kind: 'itp', validUntil: itp }),
      doc({ id: 2, kind: 'rca', validUntil: '2027-06-01' }),
      doc({ id: 3, kind: 'rovinieta', validUntil: '2027-06-01' }),
    ]
    const ordered = [
      urgency(all('2026-11-01')),
      urgency(all('2026-11-20')),
      urgency(all('2026-12-02')),
      urgency(all('2026-12-20')),
      urgency([doc({ id: 1, kind: 'itp', validUntil: '2027-06-01' })]),
      urgency(all('2027-02-01')),
      urgency([], 'altul'),
    ]
    const shuffled = [...ordered].reverse().sort(compareUrgency)
    expect(shuffled).toEqual(ordered)
  })

  it('eticheta mașinii', () => {
    expect(vehicleLabel({ plate: 'TL 00 TST', name: 'Test local' })).toBe('TL 00 TST · Test local')
    expect(vehicleLabel({ plate: null, name: 'Stivuitorul' })).toBe('Stivuitorul')
    expect(vehicleLabel({ plate: 'TL 00 TST', name: null })).toBe('TL 00 TST')
  })
})
