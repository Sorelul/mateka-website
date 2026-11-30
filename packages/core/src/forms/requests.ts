/**
 * Cererile de ofertă: etichetele de pe ecran și formularele (zod), pentru admin.
 *
 * Calculele (volumul rândului, eticheta rândului de cherestea, valoarea pe rând, transportul, totalul
 * ofertei, limitele) sunt în `forms/requests-math`, fără zod, ca site-ul să le folosească în browser; de
 * aici se exportă și ele, mai departe. Nimeni nu le scrie a doua oară.
 * Fără nimic de pe server: se folosește și în browser.
 */
import {
  DELIVERY_MODES,
  LOST_REASONS,
  OFFER_CHANNELS,
  PRICE_BASES,
  QUOTE_ITEM_KINDS,
  QUOTE_ORIGINS,
  QUOTE_STAGES,
  type DeliveryMode,
  type LostReason,
  type OfferChannel,
  type PriceBasis,
  type PriceUnit,
  type QuoteItemKind,
  type QuoteOrigin,
  type QuoteStage,
} from '@mateka/db/values'
import { z } from 'zod'

import { idSchema } from '../services/context'
import { PRICE_UNITS, PRICE_UNIT_LABELS, PRODUCT_LIMITS, parseLength } from './products'
import { isValidEmail, parseDiscountPercent, parsePriceBani, parseQuantity, quantityProblem, REQUEST_LIMITS } from './requests-math'

// Calculele (fără zod), aici și ele: cine are deja formularele nu mai importă din două locuri.
export * from './requests-math'

export {
  DELIVERY_MODES,
  LOST_REASONS,
  OFFER_CHANNELS,
  PRICE_BASES,
  QUOTE_ITEM_KINDS,
  QUOTE_ORIGINS,
  QUOTE_STAGES,
  type DeliveryMode,
  type LostReason,
  type OfferChannel,
  type PriceBasis,
  type QuoteItemKind,
  type QuoteOrigin,
  type QuoteStage,
}

// ——— Etichetele de pe ecran ———

/** „Unde am rămas”, exact pașii de pe ecran. */
export const QUOTE_STAGE_LABELS: Record<QuoteStage, string> = {
  sunat: 'De sunat',
  oferta: 'Am vorbit, trimit oferta',
  asteapta: 'Așteaptă răspuns',
  castigata: 'A cumpărat',
  pierduta: 'N-a mai vrut',
}

/** Listele de lucru (filele de sus). „Încheiate” = a cumpărat + n-a mai vrut. */
export const REQUEST_LISTS = ['sunat', 'oferta', 'asteapta', 'incheiate', 'verificat', 'toate'] as const
export type RequestList = (typeof REQUEST_LISTS)[number]

export const REQUEST_LIST_INFO: Record<RequestList, { label: string; hint: string }> = {
  sunat: {
    label: 'De sunat',
    hint: 'Oameni care au cerut o ofertă și încă nu i-a sunat nimeni. Cel mai vechi e primul: nu-l lăsa să aștepte.',
  },
  oferta: { label: 'De trimis oferta', hint: 'Ați vorbit cu ei. Pune prețurile și trimite oferta pe WhatsApp sau pe email.' },
  asteapta: { label: 'Așteaptă răspuns', hint: 'Oferte trimise. Sună-i dacă n-au răspuns în 2–3 zile.' },
  incheiate: { label: 'Încheiate', hint: 'Cereri închise: au cumpărat sau n-au mai vrut.' },
  verificat: {
    label: 'De verificat',
    hint: 'Cereri fără client sau legate nesigur de un client. Alege clientul sau confirmă-l.',
  },
  toate: { label: 'Toate', hint: 'Toate cererile, cele mai noi primele.' },
}

/** De ce „N-a mai vrut” (opțional). */
export const LOST_REASON_LABELS: Record<LostReason, string> = {
  pret: 'Prețul',
  termen: 'Termenul',
  alt_furnizor: 'A luat de la alt furnizor',
  nu_mai_are_nevoie: 'Nu mai are nevoie',
  altul: 'Altceva',
}

/** „Cum ajunge marfa”. */
export const DELIVERY_LABELS: Record<DeliveryMode, string> = {
  pickup: 'Ridică de la depozit',
  city: 'Livrare în Tulcea',
  county: 'Livrare în județ',
}

export const OFFER_CHANNEL_LABELS: Record<OfferChannel, string> = { email: 'pe email', whatsapp: 'pe WhatsApp' }

export const QUOTE_ORIGIN_LABELS: Record<QuoteOrigin, string> = {
  site: 'Cerere de pe site',
  telefon: 'Primită la telefon',
}

/** Pe ce e prețul unui rând de cherestea. */
export const PRICE_BASIS_LABELS: Record<PriceBasis, string> = { m3: 'lei / m³', piece: 'lei / buc.' }

/** Unitatea scurtă, după cantitate („2 kg”, „40 m²”, „20 buc.”). */
export const UNIT_SHORT_LABELS: Record<PriceUnit, string> = {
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

/**
 * Răspunsul serviciilor când cererea s-a schimbat între timp (alt coleg, altă filă). Aici, nu în
 * services/requests-shared, ca ecranul să-l poată recunoaște („Reîncarcă pagina”).
 */
export const REQUEST_CONFLICT = 'Altcineva a schimbat cererea între timp. Reîncarcă pagina și uită-te din nou.'

/** Pe ce e prețul unui rând, pentru ofertă: „m³”, „buc.” (cherestea) sau unitatea produsului („kg”). */
export const linePriceUnitLabel = (line: { kind: QuoteItemKind; priceBasis: PriceBasis; unit: PriceUnit | null }): string => {
  if (line.kind === 'lumber') return line.priceBasis === 'm3' ? 'm³' : 'buc.'
  return line.unit ? PRICE_UNIT_LABELS[line.unit] : 'buc.'
}


/** Un text scris de om, fără spații la capete; gol = null. */
const optionalText = (label: string, max: number) =>
  z
    .string({ error: `${label} trebuie scris ca text.` })
    .trim()
    .max(max, `${label} e prea lung: cel mult ${max} de caractere.`)
    .transform((value) => value || null)

/** Pe un singur rând (nume, telefon): fără Enter-uri, care ar ajunge și în subiectul emailului. */
const oneLine = (value: string) => value.replace(/\s+/g, ' ').trim()

const QUANTITY_MESSAGE = 'Scrie cantitatea, de exemplu 20 sau 2,5.'
const PRICE_MESSAGE = 'Prețul nu arată bine. Scrie-l ca 1.450,50 (sau lasă gol).'
const LIST_PRICE_MESSAGE = 'Prețul standard nu arată bine. Scrie-l ca 1.450,50 (sau lasă gol, fără reducere).'
const PERCENT_MESSAGE = 'Scrie reducerea în procente, de exemplu 10 sau 7,5 (mai puțin de 100).'
const LENGTH_MESSAGE = `Scrie lungimea în metri, de exemplu 4 sau 4,5 (cel mult ${PRODUCT_LIMITS.maxLengthM} m).`
const SECTION_MESSAGE = 'Scrie grosimea și lățimea în cm, de exemplu 2,5 și 15.'

/** Cantitatea (număr sau text). Bucățile de cherestea trebuie să fie întregi: le verifică serviciul, care știe felul rândului. */
export const quantityField = z
  .union([z.number(), z.string()], { error: QUANTITY_MESSAGE })
  .transform((value, ctx) => {
    const quantity = parseQuantity(value)
    if (quantity === null || quantity > REQUEST_LIMITS.maxQuantity) {
      // „1.250” poate fi 1250 sau 1,25: mesajul spune cum să se scrie.
      ctx.addIssue({ code: 'custom', message: quantityProblem(value) ?? QUANTITY_MESSAGE })
      return z.NEVER
    }
    return quantity
  })

/** Prețul pe unitate, în lei (număr sau text) → bani; gol = fără preț. */
export const priceField = z
  .union([z.number(), z.string(), z.null()], { error: PRICE_MESSAGE })
  .transform((value, ctx) => {
    const bani = parsePriceBani(value)
    if (bani === undefined || (bani !== null && bani > REQUEST_LIMITS.maxUnitPriceBani)) {
      ctx.addIssue({ code: 'custom', message: PRICE_MESSAGE })
      return z.NEVER
    }
    return bani
  })

/** Lungimea, în metri (număr sau text, „4,5 m”). */
export const lengthField = z
  .union([z.number(), z.string()], { error: LENGTH_MESSAGE })
  .transform((value, ctx) => {
    const length = parseLength(typeof value === 'number' ? String(value) : value.trim())
    if (length === null) {
      ctx.addIssue({ code: 'custom', message: LENGTH_MESSAGE })
      return z.NEVER
    }
    return length
  })

/** Grosimea sau lățimea, în cm. */
const centimetersField = z
  .union([z.number(), z.string()], { error: SECTION_MESSAGE })
  .transform((value, ctx) => {
    const raw = typeof value === 'number' ? value : value.trim().replace(/\s/g, '').replace(',', '.')
    const number = typeof raw === 'number' ? raw : /^\d{1,3}(\.\d{1,2})?$/.test(raw) ? Number(raw) : NaN
    if (!Number.isFinite(number) || number <= 0 || number > PRODUCT_LIMITS.maxCm) {
      ctx.addIssue({ code: 'custom', message: SECTION_MESSAGE })
      return z.NEVER
    }
    return Math.round(number * 100) / 100
  })

// ——— Formularele ———

/** Contactul și livrarea, la cererea primită la telefon și la schimbarea unei cereri. */
export const requestContactSchema = z.object({
  name: z
    .string({ error: 'Scrie numele clientului.' })
    .transform(oneLine)
    .pipe(
      z
        .string()
        .min(1, 'Scrie numele clientului.')
        .max(REQUEST_LIMITS.name, `Numele e prea lung: cel mult ${REQUEST_LIMITS.name} de caractere.`),
    ),
  /** Poate rămâne gol (număr ascuns): atunci cererea ajunge la „De verificat”, dacă nu are nici email. */
  phone: z
    .string({ error: 'Scrie telefonul ca text.' })
    .transform(oneLine)
    .pipe(z.string().max(REQUEST_LIMITS.phone, 'Telefonul e prea lung. Scrie doar numărul.')),
  email: z
    .string({ error: 'Scrie emailul ca text.' })
    .trim()
    .toLowerCase()
    .max(REQUEST_LIMITS.email, 'Emailul e prea lung.')
    .refine((value) => value === '' || isValidEmail(value), 'Emailul nu arată bine (de exemplu nume@exemplu.ro). Sau lasă-l gol.')
    .transform((value) => value || null),
  delivery: z.enum(DELIVERY_MODES, { error: 'Alege cum ajunge marfa.' }),
  address: optionalText('Adresa', REQUEST_LIMITS.address),
  message: optionalText('Mesajul', REQUEST_LIMITS.message),
  /** „Nu știu exact ce-mi trebuie”: ce construiește clientul. */
  projectNote: optionalText('Descrierea lucrării', REQUEST_LIMITS.projectNote),
  needsHelp: z.boolean({ error: 'Alege dacă vrea ajutor cu lista.' }),
})
export type RequestContact = z.output<typeof requestContactSchema>

/** Ce poate primi formularul gol (cerere nouă la telefon). */
export const emptyRequestContact: z.input<typeof requestContactSchema> = {
  name: '',
  phone: '',
  email: '',
  delivery: 'pickup',
  address: '',
  message: '',
  projectNote: '',
  needsHelp: false,
}

/**
 * Un rând nou:
 * - `product`: un produs ales din căutare (`searchProductsForPicker`); la cherestea cu lungimea aleasă și
 *   bucățile, la produse cu cantitatea. Fără preț dacă nu e scris unul (cel din catalog e doar o sugestie);
 * - `manual`: scris de mână („Cuie 100 mm”, 2 kg), fără produs; la cherestea cu dimensiunile.
 */
export const requestLineSchema = z.discriminatedUnion(
  'source',
  [
    z.object({
      source: z.literal('product'),
      productId: idSchema,
      lengthM: lengthField.optional(),
      quantity: quantityField,
      unitPrice: priceField.optional(),
      priceBasis: z.enum(PRICE_BASES, { error: 'Alege pe ce e prețul: m³ sau bucată.' }).optional(),
    }),
    z.object({
      source: z.literal('manual'),
      kind: z.enum(QUOTE_ITEM_KINDS, { error: 'Alege dacă e cherestea sau alt produs.' }),
      /** Obligatorie la produse; la cherestea, goală = se face din dimensiuni („Cherestea 5 × 15 cm · 4 m”). */
      label: z
        .string({ error: 'Scrie ce produs e.' })
        .transform(oneLine)
        .pipe(z.string().max(REQUEST_LIMITS.label, `Descrierea e prea lungă: cel mult ${REQUEST_LIMITS.label} de caractere.`))
        .optional(),
      unit: z.enum(PRICE_UNITS, { error: 'Alege unitatea: bucată, kg, sac…' }).nullable().optional(),
      thicknessCm: centimetersField.optional(),
      widthCm: centimetersField.optional(),
      lengthM: lengthField.optional(),
      quantity: quantityField,
      unitPrice: priceField.optional(),
      priceBasis: z.enum(PRICE_BASES, { error: 'Alege pe ce e prețul: m³ sau bucată.' }).optional(),
    }),
  ],
  { error: 'Alege produsul din listă sau scrie-l de mână.' },
)
export type RequestLineInput = z.output<typeof requestLineSchema>

/** Prețul standard (reducerea), în lei; gol = fără reducere pe rând. */
const listPriceField = z
  .union([z.number(), z.string(), z.null()], { error: LIST_PRICE_MESSAGE })
  .transform((value, ctx) => {
    const bani = parsePriceBani(value)
    if (bani === undefined || (bani !== null && bani > REQUEST_LIMITS.maxUnitPriceBani)) {
      ctx.addIssue({ code: 'custom', message: LIST_PRICE_MESSAGE })
      return z.NEVER
    }
    return bani
  })

/** Reducerea în procente pusă pe toate rândurile cu preț standard: între 0,01 și 99,99, cel mult două zecimale. */
export const discountPercentField = z
  .union([z.number(), z.string()], { error: PERCENT_MESSAGE })
  .transform((value, ctx) => {
    const percent = parseDiscountPercent(value)
    if (percent === null) {
      ctx.addIssue({ code: 'custom', message: PERCENT_MESSAGE })
      return z.NEVER
    }
    return percent
  })

/** Schimbarea unui rând: doar ce s-a trimis se schimbă. */
export const requestLineChangeSchema = z.object({
  quantity: quantityField.optional(),
  unitPrice: priceField.optional(),
  /** Prețul standard (tăiat pe ofertă); gol = fără reducere. Nu se ia niciodată din catalog. */
  listUnitPrice: listPriceField.optional(),
  priceBasis: z.enum(PRICE_BASES, { error: 'Alege pe ce e prețul: m³ sau bucată.' }).optional(),
  lengthM: lengthField.optional(),
  label: z
    .string({ error: 'Scrie ce produs e.' })
    .transform(oneLine)
    .pipe(
      z
        .string()
        .min(1, 'Scrie ce produs e.')
        .max(REQUEST_LIMITS.label, `Descrierea e prea lungă: cel mult ${REQUEST_LIMITS.label} de caractere.`),
    )
    .optional(),
})
export type RequestLineChange = z.output<typeof requestLineChangeSchema>

/** Oferta în lucru: transportul, câte zile e bună, mesajul pentru client și (opțional) prețurile pe rânduri. */
export const offerFieldsSchema = z.object({
  /** Lei; gol = încă necompletat (0 = gratuit). */
  deliveryCost: priceField.optional(),
  validDays: z
    .union([z.number(), z.string()], { error: 'Scrie câte zile e bună oferta, de exemplu 7.' })
    .transform((value) => (typeof value === 'number' ? value : Number(value.trim())))
    .pipe(
      z
        .number({ error: 'Scrie câte zile e bună oferta, de exemplu 7.' })
        .int('Scrie câte zile e bună oferta, de exemplu 7.')
        .min(1, 'Oferta e bună cel puțin o zi.')
        .max(REQUEST_LIMITS.maxValidDays, `Oferta e bună cel mult ${REQUEST_LIMITS.maxValidDays} de zile.`),
    )
    .optional(),
  note: optionalText('Mesajul pentru client', REQUEST_LIMITS.offerNote).optional(),
  /** Pe rânduri: doar ce s-a trimis se schimbă (prețul, felul lui, prețul standard). */
  prices: z
    .array(
      z.object({
        itemId: idSchema,
        unitPrice: priceField.optional(),
        priceBasis: z.enum(PRICE_BASES, { error: 'Alege pe ce e prețul: m³ sau bucată.' }).optional(),
        listUnitPrice: listPriceField.optional(),
      }),
      { error: 'Prețurile nu arată bine. Reîncarcă pagina.' },
    )
    .max(REQUEST_LIMITS.lines, 'Prea multe rânduri deodată.')
    .optional(),
  /**
   * „Pune reducerea”: pe fiecare rând cu preț standard, prețul devine standardul minus atâtea procente
   * (`priceAfterPercent`). Rândurile fără preț standard rămân cum sunt.
   */
  discountPercent: discountPercentField.optional(),
})
export type OfferFields = z.output<typeof offerFieldsSchema>

/** „Unde am rămas”, cu motivul și nota la „N-a mai vrut” și, opțional, o notiță pentru colegi. */
export const stageChangeSchema = z.object({
  stage: z.enum(QUOTE_STAGES, { error: 'Alege unde ați rămas cu cererea.' }),
  /** Doar la „N-a mai vrut”; altfel se ignoră (și se golește). */
  lostReason: z.enum(LOST_REASONS, { error: 'Alege motivul din listă.' }).nullable().optional(),
  lostNote: optionalText('Nota', REQUEST_LIMITS.lostNote).optional(),
  /** O notiță pentru colegi, scrisă odată cu mutarea („Am vorbit, vrea livrare joi.”). */
  note: optionalText('Notița', REQUEST_LIMITS.note).optional(),
})
export type StageChange = z.output<typeof stageChangeSchema>

/** O notiță („Le văd doar colegii, nu și clientul”). */
export const requestNoteSchema = z.object({
  text: z
    .string({ error: 'Scrie notița.' })
    .trim()
    .min(1, 'Scrie notița.')
    .max(REQUEST_LIMITS.note, `Notița e prea lungă: cel mult ${REQUEST_LIMITS.note} de caractere.`),
})

/** Pașii din care poate porni o cerere primită la telefon. */
export const PHONE_REQUEST_STAGES = ['sunat', 'oferta'] as const

/** „Cerere primită la telefon”: contactul, livrarea, rândurile (opțional) și o notiță. */
export const phoneRequestSchema = requestContactSchema.extend({
  /** Implicit „Am vorbit, trimit oferta”: omul e chiar la telefon. „De sunat” = să-l sune cineva înapoi. */
  stage: z.enum(PHONE_REQUEST_STAGES, { error: 'Alege unde ați rămas: de sunat sau de trimis oferta.' }).default('oferta'),
  lines: z
    .array(requestLineSchema, { error: 'Rândurile nu arată bine. Reîncarcă pagina.' })
    .max(REQUEST_LIMITS.lines, `Cel mult ${REQUEST_LIMITS.lines} de rânduri.`)
    .default([]),
  note: optionalText('Notița', REQUEST_LIMITS.note).optional(),
})
export type PhoneRequestInput = z.output<typeof phoneRequestSchema>
