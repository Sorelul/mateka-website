/**
 * Cum arată numerele și datele pe ecran și în emailuri: „1.450,00 lei”, „0,600 m³”, „azi, 14:30”.
 * Doar aici se formatează (ARHITECTURA.md). Scris de mână, nu cu Intl pentru numere: rezultatul nu
 * depinde de datele ICU ale serverului (gruparea la 4 cifre, spațiile speciale).
 * Fără nimic de pe server: se folosește și în browser.
 */

/** Ora României, oricare ar fi fusul orar al serverului. */
export const TIME_ZONE = 'Europe/Bucharest'

const groupThousands = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

/** Un număr cu `decimals` zecimale, cu virgulă și puncte la mii: 1234.5 → „1.234,50”. */
export const formatDecimal = (value: number, decimals: number): string => {
  const fixed = Math.abs(value).toFixed(decimals)
  const [whole, fraction] = fixed.split('.')
  const sign = value < 0 && Number(fixed) !== 0 ? '-' : ''
  return `${sign}${groupThousands(whole!)}${fraction ? `,${fraction}` : ''}`
}

/** Bani (întregi, 1 leu = 100) → „1.450,00 lei”. */
export const formatLei = (bani: number): string => {
  const rounded = Math.round(bani)
  const sign = rounded < 0 ? '-' : ''
  const abs = Math.abs(rounded)
  const lei = Math.floor(abs / 100)
  const rest = abs % 100
  return `${sign}${groupThousands(String(lei))},${String(rest).padStart(2, '0')} lei`
}

/** Lei scriși de om („1.450,50”, „1450.5”, „1450”) → bani; null dacă nu e un preț. */
export const parseLei = (value: string): number | null => {
  const clean = value.replace(/\s|lei/gi, '')
  if (!clean) return null
  // Cu virgulă: punctele sunt la mii. Fără virgulă: punctul e zecimal doar dacă urmează 1–2 cifre.
  const normalized = clean.includes(',')
    ? clean.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3})+$/.test(clean)
      ? clean.replace(/\./g, '')
      : clean
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null
  return Math.round(Number(normalized) * 100)
}

/** Volum în m³, cu trei zecimale: 0.6 → „0,600 m³”. */
export const formatVolume = (m3: number): string => `${formatDecimal(m3, 3)} m³`

/** Fără zecimale inutile: 2.5 → „2,5”, 4 → „4”, 40.25 → „40,25”. */
export const formatNumber = (value: number, maxDecimals = 3): string => {
  const fixed = formatDecimal(value, maxDecimals)
  return fixed.includes(',') ? fixed.replace(/0+$/, '').replace(/,$/, '') : fixed
}

/**
 * Câte lucruri, cu forma românească: „un produs”, „2 produse”, „20 de produse”.
 * `one` e forma pentru 1 („un produs”, „o cerere”), `many` pluralul („produse”, „cereri”).
 */
export const countRo = (count: number, one: string, many: string): string => {
  if (count === 1) return one
  const lastTwo = Math.abs(count) % 100
  const needsDe = count !== 0 && (lastTwo === 0 || lastTwo >= 20)
  return `${count}${needsDe ? ' de ' : ' '}${many}`
}

// ——— Date ———

const MONTHS = ['ian.', 'feb.', 'mar.', 'apr.', 'mai', 'iun.', 'iul.', 'aug.', 'sept.', 'oct.', 'nov.', 'dec.']

const partsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  hourCycle: 'h23',
})

type DateParts = { year: number; month: number; day: number; hour: number; minute: number }

/** Data și ora din România, ca numere. */
const bucharestParts = (date: Date): DateParts => {
  const parts: Record<string, number> = {}
  for (const part of partsFormatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value)
  }
  return { year: parts.year!, month: parts.month!, day: parts.day!, hour: parts.hour!, minute: parts.minute! }
}

/** Zile calendaristice între două momente, în ora României (0 = aceeași zi, 1 = ieri). */
const daysBetween = (earlier: DateParts, later: DateParts): number =>
  Math.round(
    (Date.UTC(later.year, later.month - 1, later.day) - Date.UTC(earlier.year, earlier.month - 1, earlier.day)) /
      86_400_000,
  )

const pad = (value: number) => String(value).padStart(2, '0')

/** „14:30”. */
export const formatTime = (date: Date): string => {
  const p = bucharestParts(date)
  return `${pad(p.hour)}:${pad(p.minute)}`
}

/** „12 nov. 2026”. */
export const formatDate = (date: Date): string => {
  const p = bucharestParts(date)
  return `${p.day} ${MONTHS[p.month - 1]} ${p.year}`
}

/**
 * Momentul, cum îl spune un om: „azi, 14:30”, „ieri, 17:40”, „12 nov., 09:15” (anul acesta),
 * „12 nov. 2025” (alt an). `now` vine din contextul serviciului, ca rezultatul să se poată testa.
 */
export const formatWhen = (date: Date, now: Date): string => {
  const p = bucharestParts(date)
  const today = bucharestParts(now)
  const days = daysBetween(p, today)
  const time = `${pad(p.hour)}:${pad(p.minute)}`
  if (days === 0) return `azi, ${time}`
  if (days === 1) return `ieri, ${time}`
  if (p.year === today.year) return `${p.day} ${MONTHS[p.month - 1]}, ${time}`
  return `${p.day} ${MONTHS[p.month - 1]} ${p.year}`
}

/** „acum 12 minute”, „acum o oră”, „acum 3 zile”; după o săptămână, data (formatWhen). */
export const formatAgo = (date: Date, now: Date): string => {
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  if (minutes < 1) return 'chiar acum'
  if (minutes < 60) return `acum ${countRo(minutes, 'un minut', 'minute')}`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `acum ${countRo(hours, 'o oră', 'ore')}`
  const days = Math.floor(hours / 24)
  if (days < 7) return `acum ${countRo(days, 'o zi', 'zile')}`
  return formatWhen(date, now)
}

/** „Bună dimineața” / „Bună ziua” / „Bună seara”, după ora din România. */
export const greetingFor = (now: Date): string => {
  const { hour } = bucharestParts(now)
  if (hour >= 5 && hour < 11) return 'Bună dimineața'
  if (hour >= 11 && hour < 18) return 'Bună ziua'
  return 'Bună seara'
}
