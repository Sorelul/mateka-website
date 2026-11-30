/**
 * Termenele actelor de mașină, pe zile din calendar (ARHITECTURA.md, „Ziua de azi”):
 * - ziua de azi e ziua din București, oricare ar fi fusul orar al serverului;
 * - zilele rămase se numără pe date („AAAA-LL-ZZ”, ca în bază), nu pe milisecunde: ziua în care se
 *   schimbă ora tot o zi e, iar un act valabil „până la 12.03.2027” e bun toată ziua de 12.
 * Fără nimic de pe server: se folosește și în browser.
 */
import { countRo, TIME_ZONE } from '../format'

/** O zi din calendar, ca în bază: „2027-03-12”. */
export type Day = string

/** Câte zile înainte de termen actul intră la „expiră curând” (inclusiv ziua a 30-a). */
export const SOON_DAYS = 30

/** Anii pe care îi primim în formulare: o dată ca „0202” sau „20277” e o greșeală de scris. */
export const DAY_MIN_YEAR = 1990
export const DAY_MAX_YEAR = 2100

const DAY_MS = 86_400_000

const dayFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** Ziua din București a unui moment: la 00:30 în București e deja ziua nouă, chiar dacă în UTC e încă ieri. */
export const bucharestDay = (moment: Date): Day => {
  const parts: Record<string, string> = {}
  for (const part of dayFormatter.formatToParts(moment)) {
    if (part.type !== 'literal') parts[part.type] = part.value
  }
  return `${parts.year}-${parts.month}-${parts.day}`
}

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

/** Numărul zilei (zile de la 1970-01-01), sau null dacă nu e o zi adevărată (2026-02-30, 2026-13-01). */
const dayNumber = (day: string): number | null => {
  const match = DAY_PATTERN.exec(day)
  if (!match) return null
  const [year, month, date] = [Number(match[1]), Number(match[2]), Number(match[3])]
  const time = Date.UTC(year, month - 1, date)
  const back = new Date(time)
  if (back.getUTCFullYear() !== year || back.getUTCMonth() !== month - 1 || back.getUTCDate() !== date) return null
  return time / DAY_MS
}

const fromNumber = (value: number): Day => new Date(value * DAY_MS).toISOString().slice(0, 10)

/** E o zi adevărată, scrisă „AAAA-LL-ZZ”. */
export const isDay = (value: string): boolean => dayNumber(value) !== null

const requireDay = (day: Day): number => {
  const value = dayNumber(day)
  if (value === null) throw new Error(`Nu e o zi: „${day}”.`)
  return value
}

/** Câte zile sunt de la `from` la `to` (negativ dacă `to` e înainte). Pe calendar: 28 → 30 martie = 2. */
export const daysFromTo = (from: Day, to: Day): number => requireDay(to) - requireDay(from)

/** Ziua de după (sau dinainte, cu număr negativ). */
export const addDays = (day: Day, days: number): Day => fromNumber(requireDay(day) + days)

/**
 * Ultima zi a unei perioade de `months` luni care începe în `from`: 13.03.2026 + 12 luni → 12.03.2027.
 * Când luna de sosire e mai scurtă (31 ianuarie + o lună), se ia ultima ei zi, apoi ziua dinainte.
 */
export const periodEnd = (from: Day, months: number): Day => {
  requireDay(from)
  const [year, month, date] = from.split('-').map(Number) as [number, number, number]
  const targetMonth = month - 1 + months
  const lastOfTarget = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate()
  const start = Date.UTC(year, targetMonth, Math.min(date, lastOfTarget)) / DAY_MS
  return fromNumber(start - 1)
}

/** „2027-03-12” → „12.03.2027”. */
export const formatDay = (day: Day): string => {
  const match = DAY_PATTERN.exec(day)
  return match ? `${match[3]}.${match[2]}.${match[1]}` : day
}

/**
 * O dată scrisă de om: „2027-03-12” (din calendarul telefonului) sau „12.03.2027”, „12/3/2027”.
 * Întoarce ziua „AAAA-LL-ZZ”, sau null dacă nu e o zi adevărată între 1990 și 2100.
 */
export const parseDayInput = (value: string | null | undefined): Day | null => {
  const text = (value ?? '').trim()
  let day: string | null = null
  if (DAY_PATTERN.test(text)) day = text
  else {
    const match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(text)
    if (match) day = `${match[3]}-${match[2]!.padStart(2, '0')}-${match[1]!.padStart(2, '0')}`
  }
  if (!day || !isDay(day)) return null
  const year = Number(day.slice(0, 4))
  return year >= DAY_MIN_YEAR && year <= DAY_MAX_YEAR ? day : null
}

/** Peste câți ani o ultimă zi pare greșeală de scris („2072” în loc de „2027”) și cere confirmare. */
export const FAR_YEARS = 5

/** Ultima zi e la mai mult de 5 ani de azi: formularul întreabă „Sigur 2072?” înainte să o salveze. */
export const isFarFuture = (day: Day, today: Day): boolean => {
  const limit = `${Number(today.slice(0, 4)) + FAR_YEARS}${today.slice(4)}`
  return day > limit
}

export const farFutureMessage = (day: Day): string =>
  `Sigur ${day.slice(0, 4)}? E peste mai mult de ${FAR_YEARS} ani. Verifică anul; dacă e bun, apasă încă o dată pe salvare.`

// ——— Starea unui act ———

/** expired: a trecut ultima zi; soon: mai sunt cel mult 30 de zile (azi inclusiv); ok: mai e timp. */
export type PaperState = 'expired' | 'soon' | 'ok'

export type PaperDeadline = {
  state: PaperState
  /** Zile până la ultima zi în care e valabil: 0 = azi e ultima zi, negativ = a expirat. */
  days: number
  /** „expiră azi”, „a expirat de 3 zile”, „încă 12 zile”. */
  text: string
}

/** Cât mai e până la termen, în cuvinte: „încă 12 zile”, „expiră mâine”, „expiră azi”, „a expirat ieri”. */
export const daysLeftText = (days: number): string => {
  if (days === 0) return 'expiră azi'
  if (days === 1) return 'expiră mâine'
  if (days === -1) return 'a expirat ieri'
  if (days < 0) return `a expirat de ${countRo(-days, 'o zi', 'zile')}`
  return `încă ${countRo(days, 'o zi', 'zile')}`
}

/** Starea unui act valabil până la `validUntil` (inclusiv), văzută în ziua `today` (din București). */
export const paperDeadline = (validUntil: Day, today: Day): PaperDeadline => {
  const days = daysFromTo(today, validUntil)
  const state: PaperState = days < 0 ? 'expired' : days <= SOON_DAYS ? 'soon' : 'ok'
  return { state, days, text: daysLeftText(days) }
}
