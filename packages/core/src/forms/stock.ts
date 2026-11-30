/**
 * Stocul: etichetele de pe ecran, cum se scriu și se citesc cantitățile și formularele mișcărilor
 * (intrare, ieșire, inventar, anulare) și al stocului minim. Fără nimic de pe server: aceleași scheme
 * verifică în browser și în serviciu.
 *
 * Unitatea stocului: cheresteaua se ține pe lungimi, în bucăți întregi; restul produselor în unitatea
 * produsului (`priceUnit`, altfel bucăți), cu cel mult trei zecimale.
 */
import { STOCK_MOVEMENT_KINDS, type PriceUnit, type ProductKind, type StockMovementKind } from '@mateka/db/values'
import { z } from 'zod'

import { formatNumber } from '../format'
import { idSchema } from '../services/context'

export type { StockMovementKind }

/** Felurile mișcărilor, în ordinea de pe ecran. */
export const STOCK_MOVEMENT_KINDS_LIST: readonly StockMovementKind[] = STOCK_MOVEMENT_KINDS

// ——— Etichetele de pe ecran ———

export const STOCK_KIND_LABELS: Record<StockMovementKind, string> = {
  intrare: 'Intrare',
  iesire: 'Ieșire',
  inventar: 'Inventar',
  anulare: 'Anulare',
}

/** Ce scrie lângă felul mișcării, în lista de mișcări. */
export const STOCK_KIND_HINTS: Record<StockMovementKind, string> = {
  intrare: 'A venit marfă',
  iesire: 'A plecat marfă',
  inventar: 'S-a numărat',
  anulare: 'O mișcare greșită, întoarsă',
}

/** Unitatea scurtă, după cantitate („20 buc.”, „2,5 m²”). */
export const STOCK_UNIT_LABELS: Record<PriceUnit, string> = {
  buc: 'buc.',
  sac: 'sac',
  m: 'm',
  m2: 'm²',
  m3: 'm³',
  kg: 'kg',
  l: 'l',
  set: 'set',
  palet: 'palet',
}

/** Unitatea în care se ține stocul unui produs: bucăți la cherestea, altfel unitatea produsului. */
export const stockUnit = (product: { kind: ProductKind; priceUnit: PriceUnit | null }): PriceUnit =>
  product.kind === 'lumber' ? 'buc' : (product.priceUnit ?? 'buc')

/** Unitățile care se numără întregi (nu există 2,5 saci în stoc). Celelalte (kg, m, m², m³, l) au zecimale. */
export const WHOLE_UNITS: readonly PriceUnit[] = ['buc', 'sac', 'set', 'palet']

export const wholeUnit = (unit: PriceUnit): boolean => WHOLE_UNITS.includes(unit)

/** „Se numără în saci întregi.” */
const WHOLE_TEXT: Partial<Record<PriceUnit, string>> = {
  buc: 'bucăți întregi',
  sac: 'saci întregi',
  set: 'seturi întregi',
  palet: 'paleți întregi',
}

/** Mesajul pentru o cantitate cu zecimale la o unitate întreagă; null dacă e bună. */
export const wholeQuantityProblem = (quantity: number, unit: PriceUnit, lumber: boolean): string | null => {
  if (!wholeUnit(unit) || Number.isInteger(quantity)) return null
  return lumber ? 'Cheresteaua se numără în bucăți întregi.' : `Se numără în ${WHOLE_TEXT[unit]}.`
}

/** Tastatura de pe telefon: doar cifre la unitățile întregi. */
export const quantityInputMode = (unit: PriceUnit): 'numeric' | 'decimal' => (wholeUnit(unit) ? 'numeric' : 'decimal')

/**
 * Numărul unei trimiteri de formular (UUID v4), făcut în browser o dată pe formular completat. O
 * reîncercare cu același număr (după o eroare de rețea) nu mai scrie nimic a doua oară.
 */
export const newSubmissionId = (): string => {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/** „20 buc.”, „2,5 m²”, „-3 buc.”. */
export const formatStockQuantity = (quantity: number, unit: PriceUnit): string =>
  `${formatNumber(quantity, 3)} ${STOCK_UNIT_LABELS[unit]}`

/** Încheie o propoziție: fără al doilea punct după „buc.”. */
export const endSentence = (text: string): string => (text.endsWith('.') ? text : `${text}.`)

/** Cu semn, pentru mișcări: „+20 buc.”, „-3 buc.”, „0 buc.”. */
export const formatSignedQuantity = (quantity: number, unit: PriceUnit): string =>
  `${quantity > 0 ? '+' : ''}${formatStockQuantity(quantity, unit)}`

/** Trei zecimale, cât ține baza; fără „-0”. */
export const roundStock = (value: number): number => {
  const rounded = Math.round(value * 1000) / 1000
  return rounded === 0 ? 0 : rounded
}

// ——— Cantitățile scrise de om ———

export const STOCK_LIMITS = {
  /** Rânduri într-o singură intrare, ieșire sau numărătoare. */
  lines: 200,
  /** Cel mult atât pe un rând (bucăți sau unitatea produsului). */
  maxQuantity: 1_000_000,
  reference: 100,
  note: 1000,
} as const

/**
 * „1.250” poate fi 1250 sau 1,25: nu ghicim. „0.125” e clar (0,125), la fel „1.000.000” (mii) sau „2.5”.
 * Aceeași regulă ca la rândurile cererilor.
 */
const AMBIGUOUS = /^[1-9]\d{0,2}\.\d{3}$/

/**
 * Cantitatea scrisă de om („20”, „2,5”, „1.000.000”, „0.125”) → număr cu cel mult trei zecimale, peste 0
 * (sau și 0, la inventar: „am numărat 0”). Null dacă nu e o cantitate sau trece de limită.
 */
export const parseStockQuantity = (
  value: string | number | null | undefined,
  options: { allowZero?: boolean } = {},
): number | null => {
  let number: number
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    number = Math.round(value * 1000) / 1000
  } else {
    const clean = (value ?? '').trim().replace(/\s/g, '')
    if (!clean || AMBIGUOUS.test(clean)) return null
    // Cu virgulă: punctele sunt la mii. Fără virgulă: mai multe grupe de câte trei sunt mii; altfel punctul e zecimal.
    const normalized = clean.includes(',')
      ? clean.replace(/\./g, '').replace(',', '.')
      : /^\d{1,3}(\.\d{3}){2,}$/.test(clean)
        ? clean.replace(/\./g, '')
        : clean
    if (!/^\d{1,9}(\.\d{1,3})?$/.test(normalized)) return null
    number = Number(normalized)
  }
  if (number < 0 || (number === 0 && !options.allowZero) || number > STOCK_LIMITS.maxQuantity) return null
  return number === 0 ? 0 : number
}

/** Ce e greșit la o cantitate (mesajul de arătat), sau null dacă e bună. */
export const stockQuantityProblem = (
  value: string | number | null | undefined,
  options: { allowZero?: boolean } = {},
): string | null => {
  const clean = typeof value === 'string' ? value.trim().replace(/\s/g, '') : ''
  if (AMBIGUOUS.test(clean)) {
    const [whole, fraction] = clean.split('.')
    const decimals = fraction!.replace(/0+$/, '')
    return `Nu e clar cât e „${clean}”: scrie ${whole}${fraction} sau ${decimals ? `${whole},${decimals}` : whole}.`
  }
  if (parseStockQuantity(value, options) !== null) return null
  return options.allowZero
    ? 'Scrie cât ai numărat, de exemplu 20, 2,5 sau 0.'
    : 'Scrie cantitatea, de exemplu 20 sau 2,5.'
}

/** Cantitatea în căsuță: 2.5 → „2,5”. */
export const quantityInput = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : formatNumber(value, 3)

// ——— Formularele ———

const quantityField = (options: { allowZero?: boolean } = {}) =>
  z.union([z.number(), z.string()], { error: stockQuantityProblem('', options)! }).transform((value, ctx) => {
    const quantity = parseStockQuantity(value, options)
    if (quantity === null) {
      ctx.addIssue({ code: 'custom', message: stockQuantityProblem(value, options) ?? 'Cantitatea nu arată bine.' })
      return z.NEVER
    }
    return quantity
  })

/** Un id ales sau nimic („”, null, lipsă). */
const optionalId = (message: string) =>
  z
    .union([z.literal(''), z.null(), idSchema], { error: message })
    .optional()
    .transform((value) => (value === '' || value === null || value === undefined ? null : value))

const optionalText = (max: number, message: string) =>
  z
    .union([z.string(), z.null()])
    .optional()
    .transform((value) => (value ?? '').trim())
    .pipe(z.string().max(max, message))
    .transform((value) => value || null)

const productField = z.union([z.number(), z.string()], { error: 'Alege produsul.' }).pipe(idSchema)
const lengthField = optionalId('Alege lungimea din listă.')

/** Un rând de intrare sau ieșire: produsul, lungimea (doar la cherestea) și cât. */
export const stockLineSchema = z.object({
  productId: productField,
  lengthId: lengthField,
  quantity: quantityField(),
})
export type StockLine = z.output<typeof stockLineSchema>

const linesField = <T extends z.ZodType>(line: T) =>
  z
    .array(line, { error: 'Adaugă cel puțin un rând.' })
    .min(1, 'Adaugă cel puțin un rând.')
    .max(STOCK_LIMITS.lines, `Cel mult ${STOCK_LIMITS.lines} de rânduri deodată. Împarte în două.`)

/** Numărul trimiterii (UUID, făcut în browser); lipsă = fără ocrotire la reîncercare. */
const submissionField = z
  .union([z.uuid({ error: 'Formularul nu arată bine. Reîncarcă pagina.' }), z.null()])
  .optional()
  .transform((value) => value ?? null)

/** Cât scria pe ecran când s-a numărat (poate fi și negativ); lipsă = nu se verifică. */
const expectedField = z
  .union([z.number(), z.string(), z.null()], { error: 'Reîncarcă pagina și numără din nou.' })
  .optional()
  .transform((value, ctx) => {
    if (value === null || value === undefined || value === '') return null
    const number = typeof value === 'number' ? value : Number(value.trim().replace(',', '.'))
    if (!Number.isFinite(number) || Math.abs(number) > 1_000_000_000) {
      ctx.addIssue({ code: 'custom', message: 'Reîncarcă pagina și numără din nou.' })
      return z.NEVER
    }
    return roundStock(number)
  })

const referenceField = optionalText(STOCK_LIMITS.reference, `Numărul are cel mult ${STOCK_LIMITS.reference} de semne.`)
const noteField = optionalText(STOCK_LIMITS.note, `Nota are cel mult ${STOCK_LIMITS.note} de semne.`)

/** „Intrare marfă”: rândurile, de la cine (opțional), numărul avizului sau al facturii, o notă. */
export const stockReceiptSchema = z.object({
  lines: linesField(stockLineSchema),
  supplierId: optionalId('Alege furnizorul din listă.'),
  reference: referenceField,
  note: noteField,
  submissionId: submissionField,
})
export type StockReceipt = z.output<typeof stockReceiptSchema>

/** „Ieșire”: rândurile, cererea pentru care pleacă marfa (opțional), un număr de aviz sau bon, o notă. */
export const stockIssueSchema = z.object({
  lines: linesField(stockLineSchema),
  requestId: optionalId('Alege cererea din listă.'),
  reference: referenceField,
  note: noteField,
  submissionId: submissionField,
})
export type StockIssue = z.output<typeof stockIssueSchema>

/** Un rând de inventar: cât s-a numărat (poate fi 0). Un rând gol nu se trimite deloc. */
export const stockCountLineSchema = z.object({
  productId: productField,
  lengthId: lengthField,
  counted: quantityField({ allowZero: true }),
  /** Cât scria pe ecran: dacă stocul s-a schimbat între timp, numărătoarea nu se scrie. */
  expected: expectedField,
})
export type StockCountLine = z.output<typeof stockCountLineSchema>

export const stockCountSchema = z.object({
  lines: linesField(stockCountLineSchema),
  note: noteField,
  submissionId: submissionField,
})
export type StockCount = z.output<typeof stockCountSchema>

/** „Anulează” o mișcare greșită, cu motivul (opțional). */
export const stockReverseSchema = z.object({
  movementId: z.union([z.number(), z.string()], { error: 'Nu știm ce mișcare vrei să anulezi.' }).pipe(idSchema),
  note: noteField,
})

/**
 * Stocul minim pe (produs, lungime). Gol = fără minim (se scoate). `version` = versiunea minimului
 * văzut pe ecran; lipsește când nu era niciun minim.
 */
export const stockMinimumSchema = z.object({
  productId: productField,
  lengthId: lengthField,
  minQuantity: z
    .union([z.number(), z.string(), z.null()], { error: 'Scrie stocul minim, de exemplu 20, sau lasă gol.' })
    .transform((value, ctx) => {
      if (value === null || (typeof value === 'string' && !value.trim())) return null
      const quantity = parseStockQuantity(value)
      if (quantity === null) {
        ctx.addIssue({ code: 'custom', message: stockQuantityProblem(value) ?? 'Scrie stocul minim, de exemplu 20, sau lasă gol.' })
        return z.NEVER
      }
      return quantity
    }),
  version: optionalId('Reîncarcă pagina și încearcă din nou.'),
})
export type StockMinimumInput = z.output<typeof stockMinimumSchema>

// ——— Filtrele listei ———

/** „Arată”: tot, sau doar ce cere atenție. */
export const STOCK_VIEWS = ['comandat', 'negativ', 'nenumarat'] as const
export type StockView = (typeof STOCK_VIEWS)[number]

export const STOCK_VIEW_LABELS: Record<StockView | '', string> = {
  '': 'Tot',
  comandat: 'Doar ce trebuie comandat',
  negativ: 'Doar stocul negativ',
  nenumarat: 'Doar ce n-a fost numărat',
}

/** Semnele de pe un rând de stoc. */
export const STOCK_FLAG_LABELS = {
  underMinimum: 'Sub minim',
  negative: 'Stoc negativ — numără',
  uncounted: 'Nenumărat încă',
} as const
