/**
 * Mașinile firmei și actele lor: etichetele de pe ecran, formularele (zod, aceleași în browser și în
 * serviciu), numărul de înmatriculare și ce acte trebuie să aibă fiecare fel de mașină.
 * `groupPapers` și `paperChips` fac din actele unei mașini seriile și alertele: le folosesc și lista,
 * și pagina mașinii, și „De făcut azi”, ca toate să spună același lucru.
 * Fără nimic de pe server: se folosește și în browser.
 */
import {
  VEHICLE_DOCUMENT_KINDS,
  VEHICLE_KINDS,
  type VehicleDocumentKind,
  type VehicleKind,
} from '@mateka/db/values'
import { z } from 'zod'

import { formatDecimal, parseLei } from '../format'
import { normalizeSearch } from '../search'
import { formatDay, paperDeadline, parseDayInput, type Day, type PaperDeadline, type PaperState } from './fleet-dates'

export { VEHICLE_DOCUMENT_KINDS, VEHICLE_KINDS, type VehicleDocumentKind, type VehicleKind }

// ——— Etichete ———

export const VEHICLE_KIND_LABELS: Record<VehicleKind, string> = {
  camion: 'Camion',
  duba: 'Dubă',
  autoturism: 'Autoturism',
  stivuitor: 'Stivuitor',
  remorca: 'Remorcă',
  altul: 'Altceva',
}

type DocumentKindInfo = {
  /** Cum îi spunem pe ecran: „ITP”, „Rovinietă”. La „altul” se arată ce a scris omul. */
  label: string
  hint: string
  /** Eticheta câmpului „reference” la felul ăsta de act. */
  reference: string
  /** Eticheta câmpului „provider”. */
  provider: string
}

export const DOCUMENT_KIND_LABELS: Record<VehicleDocumentKind, DocumentKindInfo> = {
  itp: { label: 'ITP', hint: 'Inspecția tehnică periodică.', reference: 'Numărul raportului', provider: 'Stația ITP' },
  rca: { label: 'RCA', hint: 'Asigurarea obligatorie.', reference: 'Seria și numărul poliței', provider: 'Asigurătorul' },
  casco: {
    label: 'CASCO',
    hint: 'Asigurarea facultativă, dacă o aveți.',
    reference: 'Seria și numărul poliței',
    provider: 'Asigurătorul',
  },
  rovinieta: { label: 'Rovinietă', hint: 'Taxa de drum.', reference: 'Seria rovinietei', provider: 'De unde ați luat-o' },
  iscir: {
    label: 'ISCIR',
    hint: 'Autorizarea stivuitorului.',
    reference: 'Numărul autorizației',
    provider: 'Cine a făcut verificarea',
  },
  altul: {
    label: 'Alt act',
    hint: 'Scrii tu ce act e: verificarea extinctorului, trusa medicală…',
    reference: 'Numărul actului',
    provider: 'Cine l-a dat',
  },
}

/**
 * Actele pe care trebuie să le aibă fiecare fel de mașină: doar ele apar „lipsește” când nu sunt.
 * CASCO e opțional (nu lipsește niciodată); un act „altul” se poate pune la orice mașină.
 */
export const EXPECTED_DOCUMENTS: Record<VehicleKind, readonly VehicleDocumentKind[]> = {
  camion: ['itp', 'rca', 'rovinieta'],
  duba: ['itp', 'rca', 'rovinieta'],
  autoturism: ['itp', 'rca', 'rovinieta'],
  remorca: ['itp', 'rca'],
  stivuitor: ['iscir'],
  altul: [],
}

/** Felurile de mașină care circulă pe drum, deci au număr de înmatriculare. */
const PLATE_REQUIRED: readonly VehicleKind[] = ['camion', 'duba', 'autoturism', 'remorca']

export const plateRequired = (kind: VehicleKind): boolean => PLATE_REQUIRED.includes(kind)

/** La stivuitor se țin orele de funcționare, la celelalte kilometrii. */
export const kmUnit = (kind: VehicleKind): 'ore' | 'km' => (kind === 'stivuitor' ? 'ore' : 'km')

export const kmLabel = (kind: VehicleKind): string => (kind === 'stivuitor' ? 'Ore de funcționare' : 'Kilometri')

/** „123.456 km”, „1.250 ore”. */
export const formatKm = (value: number, kind: VehicleKind): string => `${formatDecimal(value, 0)} ${kmUnit(kind)}`

/** Cum apare mașina în liste și în istoric: „TL 12 ABC · Duba mare”, sau doar una dintre ele. */
export const vehicleLabel = (vehicle: { plate: string | null; name: string | null }): string =>
  vehicle.plate && vehicle.name ? `${vehicle.plate} · ${vehicle.name}` : (vehicle.plate ?? vehicle.name ?? 'Mașină fără nume')

/** Numele actului: „ITP”, sau ce a scris omul la „altul”. */
export const documentTitle = (document: { kind: VehicleDocumentKind; label: string | null }): string =>
  document.kind === 'altul' && document.label ? document.label : DOCUMENT_KIND_LABELS[document.kind].label

// ——— Numărul de înmatriculare ———

/** Cheia numărului, pentru unicitate și căutare: litere mari, fără spații, cratime și puncte („TL12ABC”). */
export const normalizePlate = (value: string): string => value.trim().toUpperCase().replace(/[\s.-]+/g, '')

/** Cum se salvează și se arată numărul: litere mari, spațiile strânse („tl 12  abc” → „TL 12 ABC”). */
export const displayPlate = (value: string): string => value.trim().toUpperCase().replace(/\s+/g, ' ')

const PLATE_KEY_PATTERN = /^[A-Z0-9]{2,12}$/

// ——— Kilometri, an, cost ———

export const MAX_KM = 9_999_999

/**
 * Kilometrii scriși de om → număr întreg: „123456”, sau cu punct (ori spațiu) la mii, „123.456”, „1.250”.
 * Null pentru zecimale („1250.5”, „1250,5”, „1.25”): punctul e doar despărțitor de mii, ca nimeni să nu
 * scrie din greșeală de o mie de ori mai puțin.
 */
export const parseKm = (value: string): number | null => {
  const text = value.trim()
  if (!/^\d+$/.test(text) && !/^\d{1,3}([. ]\d{3})+$/.test(text)) return null
  const clean = text.replace(/[. ]/g, '')
  if (clean.length > 7) return null
  return Number(clean)
}

export const YEAR_MIN = 1950
export const YEAR_MAX = 2100

export const parseYear = (value: string): number | null => {
  const clean = value.trim()
  if (!/^\d{4}$/.test(clean)) return null
  const year = Number(clean)
  return year >= YEAR_MIN && year <= YEAR_MAX ? year : null
}

/** Cel mai mare cost primit (10 milioane de lei), ca să nu treacă de coloana `integer`. */
export const MAX_COST_BANI = 1_000_000_000

export const parseCost = (value: string): number | null => {
  const bani = parseLei(value)
  return bani !== null && bani <= MAX_COST_BANI ? bani : null
}

// ——— Formularul mașinii ———

export const VEHICLE_LIMITS = { plate: 20, name: 80, brand: 60, model: 60, vin: 30, note: 2000 } as const

const text = (max: number, tooLong: string) =>
  z.string({ error: 'Scrie textul aici.' }).trim().max(max, tooLong)

const KM_MESSAGE = 'Scrie numărul întreg, fără zecimale: de exemplu 123456 sau 123.456.'

const vehicleFields = {
  kind: z.enum(VEHICLE_KINDS, { error: 'Alege ce fel de mașină e.' }),
  plate: text(VEHICLE_LIMITS.plate, 'Numărul e prea lung.'),
  name: text(VEHICLE_LIMITS.name, `Numele e prea lung: cel mult ${VEHICLE_LIMITS.name} de caractere.`),
  brand: text(VEHICLE_LIMITS.brand, 'Marca e prea lungă.'),
  model: text(VEHICLE_LIMITS.model, 'Modelul e prea lung.'),
  year: z
    .string({ error: 'Scrie anul cu patru cifre.' })
    .trim()
    .refine((value) => value === '' || parseYear(value) !== null, {
      error: `Anul nu arată bine: scrie-l cu patru cifre, între ${YEAR_MIN} și ${YEAR_MAX}.`,
    }),
  vin: text(VEHICLE_LIMITS.vin, 'Seria de șasiu e prea lungă.').refine(
    (value) => value === '' || /^[A-Za-z0-9]+$/.test(value),
    { error: 'Seria de șasiu are doar litere și cifre.' },
  ),
  note: text(VEHICLE_LIMITS.note, `Nota e prea lungă: cel mult ${VEHICLE_LIMITS.note} de caractere.`),
}

type VehicleCheck = { kind: VehicleKind; plate: string; name: string }

const checkVehicle = (form: VehicleCheck, ctx: z.RefinementCtx) => {
  const plateKey = normalizePlate(form.plate)
  if (plateKey && !PLATE_KEY_PATTERN.test(plateKey)) {
    ctx.addIssue({ code: 'custom', path: ['plate'], message: 'Numărul are doar litere și cifre, de exemplu TL 12 ABC.' })
  } else if (!plateKey && plateRequired(form.kind)) {
    ctx.addIssue({ code: 'custom', path: ['plate'], message: 'Scrie numărul de înmatriculare, de exemplu TL 12 ABC.' })
  } else if (!plateKey && !normalizeSearch(form.name)) {
    ctx.addIssue({
      code: 'custom',
      path: ['name'],
      message: 'Scrie un nume după care o recunosc colegii, de exemplu „Stivuitorul mare”.',
    })
  }
}

/** Datele mașinii (pagina mașinii, „Salvează”). Kilometrii au formularul lor. */
export const vehicleFormSchema = z.object(vehicleFields).superRefine(checkVehicle)

/** Mașina nouă: datele și, dacă vrei, kilometrii de acum. */
export const newVehicleFormSchema = z
  .object({
    ...vehicleFields,
    km: z
      .string({ error: KM_MESSAGE })
      .trim()
      .refine((value) => value === '' || parseKm(value) !== null, { error: KM_MESSAGE }),
  })
  .superRefine(checkVehicle)

export type VehicleFormValues = z.input<typeof vehicleFormSchema>
export type NewVehicleFormValues = z.input<typeof newVehicleFormSchema>

export const emptyVehicleForm: NewVehicleFormValues = {
  kind: 'camion',
  plate: '',
  name: '',
  brand: '',
  model: '',
  year: '',
  vin: '',
  note: '',
  km: '',
}

export const kmFormSchema = z.object({
  km: z
    .string({ error: KM_MESSAGE })
    .trim()
    .min(1, 'Scrie câți kilometri arată acum.')
    .refine((value) => parseKm(value) !== null, { error: KM_MESSAGE }),
})

export type KmFormValues = z.input<typeof kmFormSchema>

// ——— Formularul unui act ———

export const DOCUMENT_LIMITS = { label: 80, reference: 100, provider: 120, cost: 20, note: 1000 } as const

const DAY_MESSAGE = 'Data nu arată bine. Alege-o din calendar.'

export const documentFormSchema = z
  .object({
    kind: z.enum(VEHICLE_DOCUMENT_KINDS, { error: 'Alege ce act e.' }),
    label: text(DOCUMENT_LIMITS.label, `Numele actului e prea lung: cel mult ${DOCUMENT_LIMITS.label} de caractere.`),
    validFrom: z.string({ error: DAY_MESSAGE }).trim(),
    validUntil: z.string({ error: DAY_MESSAGE }).trim(),
    reference: text(DOCUMENT_LIMITS.reference, 'Numărul e prea lung.'),
    provider: text(DOCUMENT_LIMITS.provider, 'Textul e prea lung.'),
    cost: z
      .string({ error: 'Costul nu arată bine.' })
      .trim()
      .max(DOCUMENT_LIMITS.cost, 'Costul nu arată bine.')
      .refine((value) => value === '' || parseCost(value) !== null, {
        error: 'Costul nu arată bine. Scrie-l ca 450 sau 1.450,50.',
      }),
    note: text(DOCUMENT_LIMITS.note, `Nota e prea lungă: cel mult ${DOCUMENT_LIMITS.note} de caractere.`),
  })
  .superRefine((form, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (form.kind === 'altul' && !normalizeSearch(form.label)) {
      issue('label', 'Scrie ce act e, de exemplu „Verificare extinctor”.')
    }
    const until = parseDayInput(form.validUntil)
    const from = form.validFrom ? parseDayInput(form.validFrom) : null
    if (!form.validUntil) issue('validUntil', 'Scrie până când e valabil.')
    else if (!until) issue('validUntil', DAY_MESSAGE)
    if (form.validFrom && !from) issue('validFrom', DAY_MESSAGE)
    if (from && until && from > until) issue('validUntil', 'Ultima zi e înaintea primei zile. Verifică datele.')
  })

export type DocumentFormValues = z.input<typeof documentFormSchema>

export const emptyDocumentForm = (kind: VehicleDocumentKind = 'itp'): DocumentFormValues => ({
  kind,
  label: '',
  validFrom: '',
  validUntil: '',
  reference: '',
  provider: '',
  cost: '',
  note: '',
})

// ——— Seriile de acte și alertele ———

/** Ce trebuie știut despre un act ca să-i aflăm seria și starea. */
export type PaperLike = {
  id: number
  kind: VehicleDocumentKind
  label: string | null
  labelKey: string | null
  validUntil: Day
  closedAt: Date | null
}

/** Un fel de act al unei mașini (ITP, sau „Verificare extinctor”), cu toate reînnoirile lui. */
export type PaperSeries<T extends PaperLike = PaperLike> = {
  /** `itp`, `altul:verificare extinctor`: aceeași cheie = aceeași serie. */
  key: string
  kind: VehicleDocumentKind
  title: string
  /** Actul de acum: cel cu ultima zi cea mai târzie (la egalitate, cel scris ultimul). */
  current: T
  /** Cele de dinainte, cel mai nou primul. */
  older: T[]
  /** „Nu se mai reînnoiește”: pus pe actul de acum. Fără alertă și fără „lipsește”. */
  closed: boolean
  /** Null la o serie închisă. */
  deadline: PaperDeadline | null
}

export const seriesKey = (document: { kind: VehicleDocumentKind; labelKey: string | null }): string =>
  document.kind === 'altul' ? `altul:${document.labelKey ?? ''}` : document.kind

const kindOrder = (kind: VehicleDocumentKind) => VEHICLE_DOCUMENT_KINDS.indexOf(kind)

/** Cel mai nou primul: ultima zi mai târzie, apoi id mai mare. */
const newestFirst = (a: PaperLike, b: PaperLike) =>
  a.validUntil === b.validUntil ? b.id - a.id : a.validUntil < b.validUntil ? 1 : -1

/** Actele unei mașini, pe serii: ITP, RCA, CASCO, rovinietă, ISCIR, apoi celelalte după nume. */
export const groupPapers = <T extends PaperLike>(documents: readonly T[], today: Day): PaperSeries<T>[] => {
  const groups = new Map<string, T[]>()
  for (const document of documents) {
    const key = seriesKey(document)
    groups.set(key, [...(groups.get(key) ?? []), document])
  }
  const series = [...groups.entries()].map(([key, items]): PaperSeries<T> => {
    const [current, ...older] = [...items].sort(newestFirst) as [T, ...T[]]
    const closed = current.closedAt !== null
    return {
      key,
      kind: current.kind,
      title: documentTitle(current),
      current,
      older,
      closed,
      deadline: closed ? null : paperDeadline(current.validUntil, today),
    }
  })
  return series.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || a.title.localeCompare(b.title, 'ro'))
}

/** Actele așteptate pentru felul mașinii care nu au nicio serie (nici măcar una închisă). */
export const missingPapers = (vehicleKind: VehicleKind, series: readonly PaperSeries[]): VehicleDocumentKind[] =>
  EXPECTED_DOCUMENTS[vehicleKind].filter((kind) => !series.some((item) => item.kind === kind))

export type ChipState = PaperState | 'missing'

/** O bulină din listă: „ITP până la 12.03.2027” (verde, galben, roșu) sau „RCA lipsește” (gri). */
export type PaperChip = {
  key: string
  kind: VehicleDocumentKind
  title: string
  state: ChipState
  validUntil: Day | null
  /** Zile până la termen (negativ = a expirat); null la „lipsește”. */
  days: number | null
  /** „ITP până la 12.03.2027”, „RCA lipsește”. */
  text: string
  /** „a expirat de 3 zile”, „încă 12 zile”; gol la „lipsește”. */
  when: string
}

/**
 * Alertele unei mașini: o bulină pentru fiecare serie deschisă și una gri pentru fiecare act așteptat
 * care lipsește. O mașină scoasă din folosință nu are alerte.
 */
export const paperChips = (
  vehicle: { kind: VehicleKind; archived: boolean },
  series: readonly PaperSeries[],
): PaperChip[] => {
  if (vehicle.archived) return []
  const chips: PaperChip[] = series
    .filter((item) => !item.closed && item.deadline)
    .map((item) => ({
      key: item.key,
      kind: item.kind,
      title: item.title,
      state: item.deadline!.state,
      validUntil: item.current.validUntil,
      days: item.deadline!.days,
      text: `${item.title} până la ${formatDay(item.current.validUntil)}`,
      when: item.deadline!.text,
    }))
  for (const kind of missingPapers(vehicle.kind, series)) {
    const title = DOCUMENT_KIND_LABELS[kind].label
    chips.push({ key: kind, kind, title, state: 'missing', validUntil: null, days: null, text: `${title} lipsește`, when: '' })
  }
  return chips.sort((a, b) => kindOrder(a.kind) - kindOrder(b.kind) || a.title.localeCompare(b.title, 'ro'))
}

const STATE_RANK: Record<ChipState, number> = { expired: 0, soon: 1, missing: 2, ok: 3 }

/** Cât de urgentă e o mașină: cea mai rea bulină (a expirat, expiră curând, lipsește, în regulă). */
export type Urgency = { rank: number; days: number }

export const urgencyOf = (chips: readonly PaperChip[]): Urgency =>
  chips.reduce<Urgency>(
    (worst, chip) => {
      const candidate = { rank: STATE_RANK[chip.state], days: chip.days ?? 0 }
      return candidate.rank < worst.rank || (candidate.rank === worst.rank && candidate.days < worst.days) ? candidate : worst
    },
    { rank: 4, days: 0 },
  )

/** Cea mai urgentă întâi; la fel de urgente, cea cu termenul mai aproape. */
export const compareUrgency = (a: Urgency, b: Urgency): number => a.rank - b.rank || a.days - b.days
