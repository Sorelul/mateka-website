/**
 * Formularul unui produs: ce se poate scrie, mesajele pe câmp, etichetele de pe ecran și cuvintele
 * cu care se spune ce s-a schimbat („A schimbat prețul.”), folosite și de istoric și de bara de salvare.
 * Fără nimic de pe server: același schema zod verifică în browser (react-hook-form) și în serviciu.
 *
 * Câmpurile sunt texte, așa cum le scrie omul („2,5”, „1.450,50”); serviciul le transformă în numere
 * și bani. Schema nu transformă nimic (doar `trim`), deci ce iese din ea poate intra din nou la fel.
 */
import {
  AVAILABILITIES,
  LOCKABLE_FIELDS,
  LUMBER_TYPES,
  PRICE_UNITS,
  PRODUCT_IMAGE_PLACEMENTS,
  PRODUCT_KINDS,
  SALE_MODES,
  type Availability,
  type LockableField,
  type LumberType,
  type PriceUnit,
  type ProductImagePlacement,
  type ProductKind,
  type SaleMode,
} from '@mateka/db/values'
import { z } from 'zod'

import { formatDecimal, formatNumber, parseLei } from '../format'
import { parseId } from '../services/context'

export {
  AVAILABILITIES,
  LOCKABLE_FIELDS,
  LUMBER_TYPES,
  PRICE_UNITS,
  PRODUCT_IMAGE_PLACEMENTS,
  PRODUCT_KINDS,
  SALE_MODES,
  type Availability,
  type LockableField,
  type LumberType,
  type PriceUnit,
  type ProductImagePlacement,
  type ProductKind,
  type SaleMode,
}

// ——— Etichetele de pe ecran ———

export const PRODUCT_KIND_LABELS: Record<ProductKind, { label: string; hint: string }> = {
  product: { label: 'Produs obișnuit', hint: 'Se vinde la bucată, sac, palet, m², kg…' },
  lumber: { label: 'Cherestea', hint: 'Pe dimensiuni: grosime, lățime și lungimile pe care le aveți.' },
}

export const LUMBER_TYPE_LABELS: Record<LumberType, string> = {
  scandura: 'Scândură',
  rigla: 'Riglă',
  sipca: 'Șipcă',
  dulap: 'Dulap',
  grinda: 'Grindă',
}

export const PRICE_UNIT_LABELS: Record<PriceUnit, string> = {
  buc: 'bucată',
  sac: 'sac',
  m: 'metru',
  m2: 'm²',
  m3: 'm³',
  kg: 'kg',
  l: 'litru',
  set: 'set',
  palet: 'palet',
}

/** Cum răspunde formularul la „Îl aveți?”. */
export const AVAILABILITY_LABELS: Record<Availability, string> = {
  in_stock: 'Da, e în depozit',
  on_order: 'Îl aducem în câteva zile',
  on_request: 'Doar la cerere',
}

/** În listă: scurt, cu numărul de zile când îl știm. */
export const availabilityText = (availability: Availability, leadTimeDays: number | null | undefined): string => {
  if (availability === 'in_stock') return 'În depozit'
  if (availability === 'on_request') return 'Doar la cerere'
  return leadTimeDays ? `Îl aducem în ${leadTimeDays} ${leadTimeDays === 1 ? 'zi' : 'zile'}` : 'La comandă'
}

export const SALE_MODE_LABELS: Record<SaleMode, string> = {
  price: 'Prețul',
  quote: '„Cere ofertă” (fără preț)',
}

export const LOCKABLE_FIELD_LABELS: Record<LockableField, string> = {
  title: 'Numele',
  description: 'Descrierea',
  images: 'Pozele',
  specs: 'Caracteristicile',
  price: 'Prețul',
  availability: 'Disponibilitatea',
}

export const PLACEMENT_LABELS: Record<ProductImagePlacement, { title: string; hint: string }> = {
  gallery: { title: 'Poze', hint: 'Prima poză apare în catalog. Le muți cu săgețile.' },
  description: { title: 'Poze sub descriere', hint: 'De exemplu culorile sau detaliile tehnice. Apar într-o grilă sub text.' },
}

/**
 * Câmpurile produsului în cuvinte, pentru istoric („A schimbat prețul.”) și pentru bara de salvare.
 * Cheile sunt cele din bază (`priceBani`); `price` e câmpul din formular.
 */
export const PRODUCT_FIELD_WORDS = {
  title: 'numele',
  slug: 'adresa pe site',
  kind: 'felul produsului',
  categoryId: 'categoria',
  brandId: 'marca',
  shortDescription: 'textul scurt',
  descriptionHtml: 'descrierea',
  specs: 'caracteristicile',
  lumberType: 'tipul de cherestea',
  thicknessCm: 'grosimea',
  widthCm: 'lățimea',
  species: 'esența',
  lengthsM: 'lungimile',
  saleMode: 'ce vede clientul la preț',
  priceBani: 'prețul',
  price: 'prețul',
  priceUnit: 'unitatea prețului',
  priceNote: 'nota de la preț',
  availability: 'disponibilitatea',
  leadTimeDays: 'termenul de aducere',
  supplierId: 'furnizorul',
  supplierCode: 'codul de la furnizor',
  sku: 'codul intern',
  lockedFields: 'ce nu schimbă importul',
  metaTitle: 'titlul din Google',
  metaDescription: 'descrierea din Google',
  published: 'dacă se vede pe site',
  archivedAt: 'dacă e în vânzare',
  images: 'pozele',
  redirects: 'adresele vechi',
} as const

export type ProductFieldWord = keyof typeof PRODUCT_FIELD_WORDS

/** „a”, „a și b”, „a, b și c”. */
export const joinRo = (words: string[]): string => {
  if (words.length <= 1) return words[0] ?? ''
  return `${words.slice(0, -1).join(', ')} și ${words.at(-1)}`
}

/** „Ai schimbat prețul și disponibilitatea.” pentru câmpurile din formular atinse de om. */
export const changedFieldsSentence = (fields: string[]): string => {
  const words = [
    ...new Set(fields.map((field) => PRODUCT_FIELD_WORDS[field as ProductFieldWord]).filter(Boolean)),
  ] as string[]
  if (words.length === 0) return 'Ai schimbat produsul.'
  if (words.length > 4) return `Ai schimbat ${words.length} lucruri.`
  return `Ai schimbat ${joinRo(words)}.`
}

// ——— Numere scrise de om ———

/** „2,5”, „2.5”, „ 15 ” → număr, cu cel mult două zecimale; null dacă nu e un număr pozitiv. */
export const parseDecimal = (value: string | number | null | undefined): number | null => {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null
  const clean = (value ?? '').trim().replace(/\s/g, '').replace(',', '.')
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(clean)) return null
  const number = Number(clean)
  return number > 0 ? number : null
}

/** Lungimea scrisă de om („4”, „4,5 m”) → metri; null dacă nu e o lungime bună. */
export const parseLength = (value: string): number | null => {
  const number = parseDecimal(value.replace(/m$/i, ''))
  return number !== null && number >= PRODUCT_LIMITS.minLengthM && number <= PRODUCT_LIMITS.maxLengthM ? number : null
}

/** Bani → „1.450,50”, cum se scrie în căsuța de preț. */
export const priceInput = (bani: number | null | undefined): string =>
  bani === null || bani === undefined ? '' : formatDecimal(bani / 100, 2)

/** „4 m”, „4,5 m”. */
export const formatLength = (meters: number): string => `${formatNumber(meters, 2)} m`

/** Volumul unei bucăți, în m³: grosimea și lățimea în cm, lungimea în m. */
export const pieceVolumeM3 = (thicknessCm: number, widthCm: number, lengthM: number): number =>
  (thicknessCm / 100) * (widthCm / 100) * lengthM

// ——— Formularul ———

export const PRODUCT_LIMITS = {
  title: 200,
  slug: 200,
  shortDescription: 1000,
  descriptionHtml: 200_000,
  specs: 50,
  specLabel: 100,
  specValue: 300,
  species: 100,
  priceNote: 60,
  supplierCode: 100,
  sku: 100,
  metaTitle: 200,
  metaDescription: 500,
  lengths: 40,
  minLengthM: 0.1,
  maxLengthM: 30,
  maxCm: 500,
  maxLeadTimeDays: 365,
  /** Cel mai mare preț care încape în coloana `price_bani` (integer): 21.474.836,47 lei. */
  maxPriceBani: 2_147_483_647,
  alt: 300,
} as const

const text = (max: number, tooLong: string) =>
  z.string({ error: 'Scrie aici doar text.' }).trim().max(max, tooLong)

/** Un id ales dintr-o listă, ca text: „” = nimic ales. */
const optionalId = (message: string) =>
  z
    .string({ error: message })
    .trim()
    // Peste cel mai mare id posibil e refuzat aici, cu mesaj, nu în Postgres („integer out of range”).
    .refine((value) => value === '' || parseId(value) !== null, message)

const decimalText = (message: string) =>
  z
    .string({ error: message })
    .trim()
    .refine((value) => {
      if (value === '') return true
      const number = parseDecimal(value)
      return number !== null && number <= PRODUCT_LIMITS.maxCm
    }, message)

export const productFormSchema = z
  .object({
    title: z
      .string({ error: 'Scrie numele produsului.' })
      .trim()
      .min(1, 'Scrie numele produsului.')
      .max(PRODUCT_LIMITS.title, `Numele e prea lung: cel mult ${PRODUCT_LIMITS.title} de caractere.`),
    /** „Adresa pe site”. Gol = se face din nume. */
    slug: text(PRODUCT_LIMITS.slug, 'Adresa e prea lungă.'),
    kind: z.enum(PRODUCT_KINDS, { error: 'Alege ce fel de produs e.' }),
    categoryId: optionalId('Alege categoria din listă.'),
    brandId: optionalId('Alege marca din listă.'),
    shortDescription: text(
      PRODUCT_LIMITS.shortDescription,
      `Textul scurt e prea lung: cel mult ${PRODUCT_LIMITS.shortDescription} de caractere.`,
    ),
    /** HTML din editor; serviciul îl curăță (sanitizeProductHtml) înainte de salvare. */
    descriptionHtml: z
      .string({ error: 'Descrierea trebuie să fie text.' })
      .max(PRODUCT_LIMITS.descriptionHtml, 'Descrierea e prea lungă. Împarte-o sau scurteaz-o.'),
    specs: z
      .array(
        z.object({
          label: text(PRODUCT_LIMITS.specLabel, 'Numele caracteristicii e prea lung.').min(1, 'Scrie ce caracteristică e.'),
          value: text(PRODUCT_LIMITS.specValue, 'Valoarea e prea lungă.').min(1, 'Scrie valoarea.'),
        }),
        { error: 'Caracteristicile nu arată bine. Reîncarcă pagina.' },
      )
      .max(PRODUCT_LIMITS.specs, `Cel mult ${PRODUCT_LIMITS.specs} de caracteristici.`),
    lumberType: z.union([z.enum(LUMBER_TYPES), z.literal('')], {
      error: 'Alege tipul: scândură, riglă, șipcă, dulap sau grindă.',
    }),
    thicknessCm: decimalText('Scrie grosimea în cm, de exemplu 2,5.'),
    widthCm: decimalText('Scrie lățimea în cm, de exemplu 15.'),
    species: text(PRODUCT_LIMITS.species, 'Esența e prea lungă.'),
    lengthsM: z
      .array(
        z
          .number({ error: 'O lungime nu arată bine.' })
          .min(PRODUCT_LIMITS.minLengthM, 'O lungime e prea mică.')
          .max(PRODUCT_LIMITS.maxLengthM, `O lungime e prea mare: cel mult ${PRODUCT_LIMITS.maxLengthM} m.`),
        { error: 'Lungimile nu arată bine. Reîncarcă pagina.' },
      )
      .max(PRODUCT_LIMITS.lengths, `Cel mult ${PRODUCT_LIMITS.lengths} de lungimi.`),
    saleMode: z.enum(SALE_MODES, { error: 'Alege ce vede clientul pe site: prețul sau „Cere ofertă”.' }),
    /** Lei cu TVA, cum îi scrie omul („1.450,50”). */
    price: z
      .string({ error: 'Prețul nu arată bine. Scrie-l ca 1.450,50.' })
      .trim()
      .refine((value) => {
        if (value === '') return true
        const bani = parseLei(value)
        return bani !== null && bani <= PRODUCT_LIMITS.maxPriceBani
      }, 'Prețul nu arată bine. Scrie-l ca 1.450,50.'),
    priceUnit: z.union([z.enum(PRICE_UNITS), z.literal('')], { error: 'Alege pe ce e prețul.' }),
    priceNote: text(PRODUCT_LIMITS.priceNote, 'Nota e prea lungă.'),
    availability: z.enum(AVAILABILITIES, { error: 'Alege dacă îl aveți.' }),
    leadTimeDays: z
      .string({ error: 'Scrie numărul de zile, de exemplu 3.' })
      .trim()
      .regex(/^\d{0,3}$/, 'Scrie numărul de zile, de exemplu 3.'),
    supplierId: optionalId('Alege furnizorul din listă.'),
    supplierCode: text(PRODUCT_LIMITS.supplierCode, 'Codul e prea lung.'),
    sku: text(PRODUCT_LIMITS.sku, 'Codul e prea lung.'),
    lockedFields: z.array(z.enum(LOCKABLE_FIELDS), { error: 'Alege din listă ce nu schimbă importul.' }),
    metaTitle: text(PRODUCT_LIMITS.metaTitle, 'Titlul e prea lung.'),
    metaDescription: text(PRODUCT_LIMITS.metaDescription, 'Descrierea e prea lungă.'),
    /** „Se vede pe site”. */
    published: z.boolean({ error: 'Alege dacă se vede pe site.' }),
  })
  .superRefine((form, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message })
    if (form.kind === 'lumber') {
      if (!form.lumberType) issue('lumberType', 'Alege tipul: scândură, riglă, șipcă, dulap sau grindă.')
      if (!form.thicknessCm) issue('thicknessCm', 'Scrie grosimea în cm.')
      if (!form.widthCm) issue('widthCm', 'Scrie lățimea în cm.')
      if (form.lengthsM.length === 0) issue('lengthsM', 'Adaugă cel puțin o lungime pe care o aveți.')
    }
    if (form.saleMode === 'price') {
      if (!((parseLei(form.price) ?? 0) > 0)) issue('price', 'Scrie prețul sau alege „Cere ofertă”.')
      if (!form.priceUnit) issue('priceUnit', 'Alege la ce se vinde prețul: bucată, m³, sac…')
    }
    // Zilele sunt opționale: fără ele, site-ul scrie „La comandă” (ca în Payload).
    if (form.availability === 'on_order' && form.leadTimeDays) {
      const days = Number(form.leadTimeDays)
      if (days < 1 || days > PRODUCT_LIMITS.maxLeadTimeDays) {
        issue(
          'leadTimeDays',
          `Zilele sunt de la 1 la ${PRODUCT_LIMITS.maxLeadTimeDays}. Sau lasă gol: pe site apare „La comandă”.`,
        )
      }
    }
    if (form.published && !form.categoryId) {
      issue('categoryId', 'Alege categoria: fără ea, produsul nu poate apărea pe site.')
      issue('published', 'Ca să se vadă pe site, alege întâi categoria.')
    }
  })

export type ProductFormValues = z.input<typeof productFormSchema>

export const emptyProductForm: ProductFormValues = {
  title: '',
  slug: '',
  kind: 'product',
  categoryId: '',
  brandId: '',
  shortDescription: '',
  descriptionHtml: '',
  specs: [],
  lumberType: '',
  thicknessCm: '',
  widthCm: '',
  species: '',
  lengthsM: [],
  saleMode: 'quote',
  price: '',
  // Un produs obișnuit nou se vinde de obicei la bucată (la cherestea, formularul pune m³).
  priceUnit: 'buc',
  priceNote: '',
  availability: 'in_stock',
  leadTimeDays: '',
  supplierId: '',
  supplierCode: '',
  sku: '',
  lockedFields: [],
  metaTitle: '',
  metaDescription: '',
  published: false,
}

export const PRODUCT_FORM_FIELDS = Object.keys(emptyProductForm) as (keyof ProductFormValues)[]

/** Ce are un produs din bază, cât trebuie ca să se completeze formularul. */
export type ProductFormSource = {
  title: string
  slug: string
  kind: ProductKind
  categoryId: number | null
  brandId: number | null
  shortDescription: string | null
  descriptionHtml: string | null
  specs: { label: string; value: string }[]
  lumberType: LumberType | null
  thicknessCm: number | null
  widthCm: number | null
  species: string | null
  lengthsM: number[]
  saleMode: SaleMode
  priceBani: number | null
  priceUnit: PriceUnit | null
  priceNote: string | null
  availability: Availability
  leadTimeDays: number | null
  supplierId: number | null
  supplierCode: string | null
  sku: string | null
  lockedFields: LockableField[]
  metaTitle: string | null
  metaDescription: string | null
  published: boolean
}

const idText = (value: number | null) => (value === null ? '' : String(value))
const decimalInput = (value: number | null) => (value === null ? '' : formatNumber(value, 2))

/** Produsul din bază, ca valori de formular (texte, cum le-ar scrie omul). */
export const productToForm = (product: ProductFormSource): ProductFormValues => ({
  title: product.title,
  slug: product.slug,
  kind: product.kind,
  categoryId: idText(product.categoryId),
  brandId: idText(product.brandId),
  shortDescription: product.shortDescription ?? '',
  descriptionHtml: product.descriptionHtml ?? '',
  specs: product.specs.map((spec) => ({ label: spec.label, value: spec.value })),
  lumberType: product.lumberType ?? '',
  thicknessCm: decimalInput(product.thicknessCm),
  widthCm: decimalInput(product.widthCm),
  species: product.species ?? '',
  lengthsM: [...product.lengthsM],
  saleMode: product.saleMode,
  price: priceInput(product.priceBani),
  priceUnit: product.priceUnit ?? '',
  priceNote: product.priceNote ?? '',
  availability: product.availability,
  leadTimeDays: product.leadTimeDays === null ? '' : String(product.leadTimeDays),
  supplierId: idText(product.supplierId),
  supplierCode: product.supplierCode ?? '',
  sku: product.sku ?? '',
  lockedFields: [...product.lockedFields],
  metaTitle: product.metaTitle ?? '',
  metaDescription: product.metaDescription ?? '',
  published: product.published,
})

/** Ce scrie la preț în listă: „1.450,00 lei / m³”, „de la 12,00 lei / sac” sau „Cere ofertă”. */
export const priceText = (product: {
  saleMode: SaleMode
  priceBani: number | null
  priceUnit: PriceUnit | null
  priceNote: string | null
}): string | null => {
  if (product.saleMode !== 'price' || !product.priceBani) return null
  const lei = `${formatDecimal(product.priceBani / 100, 2)} lei`
  const unit = product.priceUnit ? ` / ${PRICE_UNIT_LABELS[product.priceUnit]}` : ''
  return `${product.priceNote ? `${product.priceNote} ` : ''}${lei}${unit}`
}

/** Textul alternativ al unei poze. */
export const altSchema = z
  .string({ error: 'Scrie ce se vede în poză.' })
  .trim()
  .max(PRODUCT_LIMITS.alt, `Textul e prea lung: cel mult ${PRODUCT_LIMITS.alt} de caractere.`)
