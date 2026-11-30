/**
 * Calculele cererii, singurul lor loc (ARHITECTURA.md, „Etapa 2, valul 2”): volumul rândului, eticheta
 * rândului de cherestea, valoarea pe rând, transportul și totalul ofertei, mutate din site (fostele
 * quote-offer.ts și lumber.ts); plus limitele cererii și citirea numerelor scrise de om.
 *
 * Fără zod și fără nimic de pe server, ca site-ul să le poată folosi în browser fără să încarce
 * formularele adminului. `forms/requests` le exportă și el, mai departe.
 *
 * Banii sunt întregi, în bani, cu TVA; valorile se calculează cu numere întregi (fără erori de virgulă
 * mobilă la jumătate de ban). Volumele se rotunjesc la 4 zecimale (ca pe site), ca o cerere copiată din
 * Payload să dea aceleași valori, iar oferta le scrie cu atâtea zecimale câte au.
 */
import type { DeliveryMode, LumberType, PriceBasis, PriceUnit, QuoteItemKind } from '@mateka/db/values'

import { formatDecimal, formatNumber, parseLei } from '../format'
import { buildSearchText } from '../search'

// ——— Limite ———

export const REQUEST_LIMITS = {
  name: 120,
  phone: 40,
  email: 200,
  address: 300,
  message: 2000,
  projectNote: 1500,
  /**
   * Rânduri într-o cerere, oriunde (site: cherestea + produse la un loc, cerere la telefon, adăugate în admin,
   * prețuri trimise deodată).
   */
  lines: 200,
  label: 200,
  note: 5000,
  lostNote: 1000,
  offerNote: 2000,
  maxValidDays: 365,
  /** Bucăți de cherestea pe un rând (și cantitatea maximă din formularul site-ului). */
  maxPieces: 10_000,
  /** Cantitate pe un rând de produs („40,5 m²”, „2.000 kg”). */
  maxQuantity: 1_000_000,
  /** Prețul pe unitate: cel mult un milion de lei. */
  maxUnitPriceBani: 100_000_000,
} as const

/** Cel mai mare număr care încape într-o coloană `integer` (valoarea unui rând, totalul ofertei). */
export const MAX_BANI = 2_147_483_647

/** Cel mai mare volum care încape în coloanele `numeric(12,6)` (un rând sau totalul). */
export const MAX_VOLUME_M3 = 999_999

/** Poza listei sau PDF-ul de la client, cel mult 10 MB (aceleași ca înainte). Formularul site-ului le ia de aici. */
export const QUOTE_ATTACHMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
] as const
export const QUOTE_ATTACHMENT_ACCEPT = QUOTE_ATTACHMENT_TYPES.join(',')
export const QUOTE_ATTACHMENT_MAX_BYTES = 10_000_000
export const QUOTE_ATTACHMENT_TYPES_TEXT = 'o poză (JPG, PNG, WebP, HEIC) sau un PDF'

export const isQuoteAttachmentType = (type: string): boolean =>
  (QUOTE_ATTACHMENT_TYPES as readonly string[]).includes(type.toLowerCase().split(';')[0]!.trim())

/**
 * Limitele formularului de pe site, ca să nu poată fi folosit pentru spam (aceleași ca pe vremea Payload):
 * - de pe același IP (amprenta lui), cel mult `perIpPerHour` cereri pe oră și `perIpPerDay` pe zi;
 * - confirmarea pe email pleacă de cel mult `confirmationsPerAddressPerDay` ori pe zi la aceeași adresă
 *   și, în total, de cel mult `confirmationsPerHour` ori pe oră și `confirmationsPerDay` ori pe zi.
 *   Peste ele, cererea se salvează și depozitul e anunțat; doar confirmarea nu mai pleacă.
 * Se numără doar cererile de pe site (`origin = 'site'`): cele scrise în admin nu consumă din limită.
 */
export const QUOTE_LIMITS = {
  perIpPerHour: 10,
  perIpPerDay: 20,
  confirmationsPerAddressPerDay: 2,
  confirmationsPerHour: 10,
  confirmationsPerDay: 30,
} as const

// ——— Emailul ———

/**
 * Un email care arată ca o singură adresă: fără spații, virgule, „?” sau mai multe „@” (altfel ar putea
 * duce emailul la altcineva sau ar face Resend să-l refuze de fiecare dată).
 */
const EMAIL_PATTERN =
  /^[A-Za-z0-9!#$%&'*+/=^_`{|}~-]+(\.[A-Za-z0-9!#$%&'*+/=^_`{|}~-]+)*@([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z]{2,}$/

export const isValidEmail = (value: string): boolean => value.length <= 254 && EMAIL_PATTERN.test(value)

// ——— Cheresteaua ———

/** Ca `LUMBER_TYPE_LABELS` din forms/products (acolo e cu zod; testele verifică să rămână la fel). */
export const LUMBER_LABELS: Record<LumberType, string> = {
  scandura: 'Scândură',
  rigla: 'Riglă',
  sipca: 'Șipcă',
  dulap: 'Dulap',
  grinda: 'Grindă',
}

/** Volumul unei bucăți, în m³ (ca `pieceVolumeM3` din forms/products). */
const pieceVolume = (thicknessCm: number, widthCm: number, lengthM: number): number => (thicknessCm / 100) * (widthCm / 100) * lengthM

/** Rotunjire la 4 zecimale, ca să nu salvăm erori de virgulă mobilă (0,30000000000000004). */
export const roundVolume = (volumeM3: number): number => Math.round(volumeM3 * 10_000) / 10_000

/** Volumul cu atâtea zecimale câte are (3 sau 4): „0,600 m³”, „0,0225 m³”. Valoarea din ofertă se reface din el. */
export const formatLineVolume = (volumeM3: number): string =>
  `${formatDecimal(volumeM3, Math.round(volumeM3 * 10_000) % 10 === 0 ? 3 : 4)} m³`

/** „5 × 15 cm”, „2,5 × 15 cm”. */
export const formatSection = (thicknessCm: number, widthCm: number): string =>
  `${formatNumber(thicknessCm, 2)} × ${formatNumber(widthCm, 2)} cm`

/** „Dulap”, sau „Cherestea” când tipul nu se știe. */
export const lumberTypeLabel = (type: LumberType | null | undefined): string => (type ? LUMBER_LABELS[type] : undefined) ?? 'Cherestea'

/** Eticheta unui rând de cherestea: „Dulap 5 × 15 cm · 4 m”. Fără lungime: „Dulap 5 × 15 cm”. */
export const lumberLineLabel = (input: {
  lumberType: LumberType | null | undefined
  thicknessCm: number
  widthCm: number
  lengthM: number | null | undefined
}): string =>
  `${lumberTypeLabel(input.lumberType)} ${formatSection(input.thicknessCm, input.widthCm)}${
    input.lengthM ? ` · ${formatNumber(input.lengthM, 2)} m` : ''
  }`

// ——— Calculele ———

/** Câmpurile unui rând de care depinde calculul (din bază, din formular sau din site). */
export type QuoteLineInput = {
  kind: QuoteItemKind
  thicknessCm: number | null
  widthCm: number | null
  lengthM: number | null
  quantity: number
  /** Cu TVA, în bani; null = încă fără preț. */
  unitPriceBani: number | null
  /** Contează doar la cherestea (vezi `pricedPerCubicMeter`). */
  priceBasis: PriceBasis
  /**
   * Prețul standard (tăiat pe ofertă, lângă `unitPriceBani`), pe aceeași bază; null sau lipsă = fără
   * reducere. Îl scrie un om, niciodată catalogul. Site-ul nu-l trimite.
   */
  listUnitPriceBani?: number | null
}

/** Volumul unui rând de cherestea, din dimensiuni și bucăți; null la produse sau dacă lipsește ceva. */
export const lineVolumeM3 = (line: Omit<QuoteLineInput, 'unitPriceBani' | 'priceBasis'>): number | null => {
  if (line.kind !== 'lumber') return null
  const { thicknessCm, widthCm, lengthM, quantity } = line
  if (!thicknessCm || !widthCm || !lengthM || !quantity) return null
  return roundVolume(pieceVolume(thicknessCm, widthCm, lengthM) * quantity)
}

/** Cheresteaua cu prețul pe m³ (implicit). Pe bucată, sau la produse, valoarea e cantitate × preț. */
export const pricedPerCubicMeter = (line: Pick<QuoteLineInput, 'kind' | 'priceBasis'>): boolean =>
  line.kind === 'lumber' && line.priceBasis === 'm3'

/** `a × preț / scară`, rotunjit la ban (jumătatea în sus), cu numere întregi. `a` și prețul sunt ≥ 0. */
const scaledTimes = (amount: number, scale: number, priceBani: number): number => {
  const scaled = BigInt(Math.round(amount * scale))
  const divisor = BigInt(scale)
  return Number((scaled * BigInt(priceBani) * 2n + divisor) / (2n * divisor))
}

/**
 * Valoarea unui rând, în bani: volum × preț la cherestea pe m³, bucăți × preț la cherestea pe bucată,
 * cantitate × preț la produse. Pornește de la volumul rotunjit (cel scris în ofertă), ca clientul să poată
 * reface calculul. Null fără preț (sau fără dimensiuni, la prețul pe m³).
 */
export const lineTotalBani = (line: QuoteLineInput, volumeM3: number | null = lineVolumeM3(line)): number | null => {
  if (line.unitPriceBani === null || line.unitPriceBani === undefined) return null
  if (pricedPerCubicMeter(line)) return volumeM3 ? scaledTimes(volumeM3, 10_000, line.unitPriceBani) : null
  return line.quantity ? scaledTimes(line.quantity, 1000, line.unitPriceBani) : null
}

/**
 * Rândul arată o reducere doar când are și preț, și preț standard, iar standardul e mai mare. Un preț
 * standard egal sau mai mic nu se arată (și oprește trimiterea ofertei, vezi `offerProblems`).
 */
export const hasDiscount = (line: Pick<QuoteLineInput, 'unitPriceBani' | 'listUnitPriceBani'>): boolean =>
  line.unitPriceBani !== null &&
  line.unitPriceBani !== undefined &&
  line.listUnitPriceBani !== null &&
  line.listUnitPriceBani !== undefined &&
  line.listUnitPriceBani > line.unitPriceBani

/**
 * Valoarea rândului la prețul standard, cu aceeași funcție ca valoarea rândului (`lineTotalBani`); null
 * când rândul nu arată reducere (vezi `hasDiscount`).
 */
export const listLineTotalBani = (line: QuoteLineInput, volumeM3: number | null = lineVolumeM3(line)): number | null =>
  hasDiscount(line) ? lineTotalBani({ ...line, unitPriceBani: line.listUnitPriceBani! }, volumeM3) : null

/**
 * Prețul după o reducere în procente, din prețul standard: 1.450 lei cu 10% → 1.305 lei. Rotunjit la ban
 * (jumătatea în sus), cu numere întregi. `percent` între 0 și 100, cu cel mult două zecimale.
 */
export const priceAfterPercent = (listUnitPriceBani: number, percent: number): number => {
  const hundredths = BigInt(Math.round(percent * 100))
  const kept = 10_000n - hundredths
  return Number((BigInt(listUnitPriceBani) * kept * 2n + 10_000n) / 20_000n)
}

/**
 * Transportul care intră în total: doar la livrare. La „ridică de la depozit” nu se pune, chiar dacă a
 * rămas o sumă în câmp (clientul s-a răzgândit). Aceeași regulă o folosesc totalul și textul ofertei.
 */
export const chargedTransportBani = (
  delivery: DeliveryMode | null | undefined,
  deliveryCostBani: number | null | undefined,
): number => (delivery && delivery !== 'pickup' ? (deliveryCostBani ?? 0) : 0)

export type ComputedLine<T extends QuoteLineInput = QuoteLineInput> = T & {
  volumeM3: number | null
  lineTotalBani: number | null
  /** Valoarea la prețul standard, doar la un rând cu reducere (`hasDiscount`); altfel null. */
  listLineTotalBani: number | null
}

/** Totalurile cu reducere: rândurile la prețul standard, reducerea, ce plătește clientul. */
export type DiscountTotals = {
  /** Rândurile la prețul standard (cele fără reducere, la prețul lor), fără transport. */
  standardTotalBani: number
  /** Cât scade din rânduri: standard − rânduri. 0 = fără reducere. Transportul nu are reducere. */
  discountBani: number
}

export type ComputedQuote<T extends QuoteLineInput = QuoteLineInput> = {
  items: ComputedLine<T>[]
  /** Bucățile de cherestea. */
  totalPieces: number
  totalVolumeM3: number
  /** Suma rândurilor, fără transport; null până are preț fiecare rând. */
  linesTotalBani: number | null
  /** Rânduri + transport; null până are preț fiecare rând (sau dacă nu e niciun rând). */
  offerTotalBani: number | null
  /** Rândurile la prețul standard și reducerea; null până are preț fiecare rând. */
  discount: DiscountTotals | null
  /** O valoare sau un volum nu încape în bază (peste 21 de milioane de lei, peste un milion de m³): se refuză salvarea. */
  tooLarge: boolean
}

/**
 * Reducerea din rânduri deja calculate (oferta în lucru sau o trimitere): standardul unui rând fără reducere
 * e chiar valoarea lui. Merge și pe trimiterile vechi, fără câmpurile de reducere (reducere 0).
 */
export const discountTotals = (
  items: readonly { lineTotalBani: number; listLineTotalBani?: number | null }[],
): DiscountTotals => {
  const linesTotal = items.reduce((sum, item) => sum + item.lineTotalBani, 0)
  const standardTotalBani = items.reduce((sum, item) => sum + Math.max(item.listLineTotalBani ?? 0, item.lineTotalBani), 0)
  return { standardTotalBani, discountBani: standardTotalBani - linesTotal }
}

/**
 * Volumele, valoarea pe rând (și la prețul standard, la rândurile cu reducere), totalurile de cherestea,
 * reducerea și totalul ofertei (rânduri + transport; transportul nu are reducere).
 * Totalul rămâne null până are preț fiecare rând. Nu se bazează pe ce vine din formular.
 */
export const computeQuote = <T extends QuoteLineInput>(items: readonly T[], transportBani: number): ComputedQuote<T> => {
  const computed = items.map((item): ComputedLine<T> => {
    const volumeM3 = lineVolumeM3(item)
    return { ...item, volumeM3, lineTotalBani: lineTotalBani(item, volumeM3), listLineTotalBani: listLineTotalBani(item, volumeM3) }
  })
  const lumber = computed.filter((item) => item.kind === 'lumber')
  const allPriced = computed.length > 0 && computed.every((item) => item.lineTotalBani !== null)
  const linesTotalBani = allPriced ? computed.reduce((sum, item) => sum + (item.lineTotalBani ?? 0), 0) : null
  const offerTotalBani = linesTotalBani === null ? null : linesTotalBani + transportBani
  const totalVolumeM3 = roundVolume(lumber.reduce((sum, item) => sum + (item.volumeM3 ?? 0), 0))
  const standardSum = computed.reduce((sum, item) => sum + (item.listLineTotalBani ?? item.lineTotalBani ?? 0), 0)
  return {
    items: computed,
    totalPieces: Math.round(lumber.reduce((sum, item) => sum + item.quantity, 0)),
    totalVolumeM3,
    linesTotalBani,
    offerTotalBani,
    discount: allPriced
      ? discountTotals(computed.map((item) => ({ lineTotalBani: item.lineTotalBani!, listLineTotalBani: item.listLineTotalBani })))
      : null,
    tooLarge:
      computed.some(
        (item) => (item.lineTotalBani ?? 0) > MAX_BANI || (item.listLineTotalBani ?? 0) > MAX_BANI || (item.volumeM3 ?? 0) > MAX_VOLUME_M3,
      ) ||
      computed.reduce((sum, item) => sum + (item.lineTotalBani ?? 0), 0) + transportBani > MAX_BANI ||
      standardSum + transportBani > MAX_BANI ||
      totalVolumeM3 > MAX_VOLUME_M3,
  }
}

/** Un preț standard care nu e mai mare decât prețul din ofertă nu arată nicio reducere: oferta nu pleacă așa. */
export const LIST_PRICE_NOT_HIGHER = 'Prețul standard trebuie să fie mai mare decât prețul din ofertă.'

/** Ce mai trebuie completat ca oferta să poată pleca. Listă goală = gata. */
export const offerProblems = (input: {
  items: readonly (Pick<ComputedLine, 'unitPriceBani' | 'lineTotalBani'> & { label: string; listUnitPriceBani?: number | null })[]
  delivery: DeliveryMode
  address: string | null
  deliveryCostBani: number | null
}): string[] => {
  const problems: string[] = []
  if (input.items.length === 0) {
    problems.push('Cererea nu are niciun rând. Adaugă rândurile (din poză sau de la telefon) și pune prețurile.')
  }
  input.items.forEach((item, index) => {
    const row = `Rândul ${index + 1} (${item.label || 'fără descriere'})`
    if (item.unitPriceBani === null) problems.push(`${row} nu are preț.`)
    else if (item.lineTotalBani === null) problems.push(`${row} nu are dimensiunile complete pentru prețul pe m³.`)
    else if (item.listUnitPriceBani !== null && item.listUnitPriceBani !== undefined && !hasDiscount(item)) {
      problems.push(`${row}: ${LIST_PRICE_NOT_HIGHER.charAt(0).toLowerCase()}${LIST_PRICE_NOT_HIGHER.slice(1)}`)
    }
  })
  if (input.delivery !== 'pickup') {
    if (input.deliveryCostBani === null) problems.push('Completează transportul (pune 0 dacă e gratuit).')
    if (!input.address?.trim()) problems.push('Scrie adresa de livrare.')
  }
  return problems
}

/**
 * Prețul din catalog al produsului unui rând, ca sugestie pentru om (rândurile pornesc fără preț; prețul îl
 * pune un coleg). La cherestea: „buc” = pe bucată, „m3” sau nimic = pe m³; altă unitate (de exemplu „m”)
 * nu se poate calcula, deci nu se sugerează.
 */
export const catalogPriceSuggestion = (
  kind: QuoteItemKind,
  priceUnit: PriceUnit | null,
  priceBani: number | null,
): { suggestedPriceBani: number | null; suggestedBasis: PriceBasis } => {
  if (priceBani === null) return { suggestedPriceBani: null, suggestedBasis: 'm3' }
  if (kind === 'product') return { suggestedPriceBani: priceBani, suggestedBasis: 'm3' }
  if (priceUnit === 'buc') return { suggestedPriceBani: priceBani, suggestedBasis: 'piece' }
  if (priceUnit === null || priceUnit === 'm3') return { suggestedPriceBani: priceBani, suggestedBasis: 'm3' }
  return { suggestedPriceBani: null, suggestedBasis: 'm3' }
}

/**
 * `quote_requests.search_text`: nume, telefon (scris și normalizat), email, rândurile; fără diacritice.
 * Aceeași formă ca la copierea din Payload (scriptul e în istoricul git, la 17281ff).
 */
export const requestSearchText = (input: {
  name: string
  phone: string
  phoneNormalized: string | null
  email: string | null
  itemLabels: string[]
}): string => buildSearchText(input.name, input.phone, input.phoneNormalized, input.email, ...input.itemLabels)

// ——— Ce scrie omul: numere în felul nostru („2,5”, „1.450,50”) ———

/**
 * O cantitate scrisă cu un punct urmat de exact trei cifre („1.250”) poate fi 1250 sau 1,25: nu se ghicește.
 * „0.125” e clar (0,125), la fel „1.000.000” (mii) sau „2.5” (zecimale).
 */
const AMBIGUOUS_QUANTITY = /^[1-9]\d{0,2}\.\d{3}$/

/** Ce e greșit la o cantitate scrisă de om (mesajul de arătat), sau null dacă e bună. */
export const quantityProblem = (value: string | number | null | undefined): string | null => {
  const clean = typeof value === 'string' ? value.trim().replace(/\s/g, '') : ''
  if (AMBIGUOUS_QUANTITY.test(clean)) {
    const [whole, fraction] = clean.split('.')
    const decimals = fraction!.replace(/0+$/, '')
    return `Nu e clar cât e „${clean}”: scrie ${whole}${fraction} sau ${decimals ? `${whole},${decimals}` : whole}.`
  }
  return parseQuantity(value) === null ? 'Scrie cantitatea, de exemplu 20 sau 2,5.' : null
}

/**
 * Cantitatea scrisă de om („20”, „2,5”, „1.000.000”, „0.125”) → număr cu cel mult 3 zecimale, peste 0;
 * altfel null (și pentru „1.250”, care poate fi 1250 sau 1,25: vezi `quantityProblem`).
 */
export const parseQuantity = (value: string | number | null | undefined): number | null => {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    const rounded = Math.round(value * 1000) / 1000
    return rounded > 0 ? rounded : null
  }
  const clean = (value ?? '').trim().replace(/\s/g, '')
  if (!clean || AMBIGUOUS_QUANTITY.test(clean)) return null
  // Cu virgulă: punctele sunt la mii. Fără virgulă: mai multe grupe de câte trei („1.000.000”) sunt mii;
  // altfel punctul e zecimal („2.5”, „0.125”).
  const normalized = clean.includes(',')
    ? clean.replace(/\./g, '').replace(',', '.')
    : /^\d{1,3}(\.\d{3}){2,}$/.test(clean)
      ? clean.replace(/\./g, '')
      : clean
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(normalized)) return null
  const number = Number(normalized)
  return number > 0 ? number : null
}

/** Reducerea în procente scrisă de om („10”, „7,5”, „12.5 %”) → număr între 0,01 și 99,99; altfel null. */
export const parseDiscountPercent = (value: string | number | null | undefined): number | null => {
  const text = typeof value === 'number' ? String(value) : (value ?? '').trim().replace(/\s|%/g, '').replace(',', '.')
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(text)) return null
  const percent = Number(text)
  return percent > 0 && percent < 100 ? percent : null
}

/** Prețul scris de om, în lei („1.450,50”, 1450.5) → bani; '' sau null = fără preț; undefined dacă nu e un preț. */
export const parsePriceBani = (value: string | number | null | undefined): number | null | undefined => {
  if (value === null || value === undefined) return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0) return undefined
    // Prin text, ca 1,005 lei să nu devină 100,49999 bani: cel mult două zecimale, altfel nu e un preț.
    const text = String(value)
    return /^\d+(\.\d{1,2})?$/.test(text) ? (parseLei(text) ?? undefined) : undefined
  }
  if (value.trim() === '') return null
  return parseLei(value) ?? undefined
}
