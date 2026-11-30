/**
 * „Date de pe site”: formularul (grupat ca pe ecran), regulile câmpurilor și trecerea dintre rândul
 * din bază (`site_settings`) și formular. Fără nimic de pe server.
 *
 * Datele firmei (numele, codul fiscal, Registrul Comerțului, sediul social) apar în subsolul site-ului,
 * la contact, în paginile legale și pe oferta în PDF.
 *
 * Listele (telefoane, program, adrese de email) sunt rânduri în formular; în bază sunt jsonb.
 * Câmpurile goale nu apar pe site, deci se salvează ca null (sau listă goală).
 */
import type { SitePhone } from '@mateka/db/values'
import { z } from 'zod'

import { normalizePhone } from '../search'

/** Versiunea veche: altcineva a salvat între timp; ecranul cere reîncărcarea. */
export const SETTINGS_CONFLICT = 'Altcineva a schimbat datele de pe site între timp. Reîncarcă pagina.'

export const SETTINGS_LIMITS = {
  phones: 6,
  phoneNumber: 40,
  phoneLabel: 60,
  openingHours: 7,
  openingHoursLine: 80,
  notificationEmails: 10,
  email: 200,
  address: 300,
  url: 500,
  shortText: 120,
  deliveryInfo: 2000,
  companyName: 200,
  companyCode: 40,
} as const

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** Un link de site: „https://…”, „http://…” sau fără început („maps.app.goo.gl/…”). Altceva (javascript:, mailto:) nu. */
const URL_PATTERN = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]\S*)?$/i

const text = (max: number, tooLong: string) => z.string({ error: 'Trebuie scris ca text.' }).trim().max(max, tooLong)

const phoneText = (label: string) =>
  text(SETTINGS_LIMITS.phoneNumber, `${label} e prea lung.`).refine((value) => value === '' || normalizePhone(value) !== null, {
    error: 'Numărul nu arată bine. Scrie-l ca 0722 523 308.',
  })

const emailText = text(SETTINGS_LIMITS.email, 'Emailul e prea lung.')
  .toLowerCase()
  .refine((value) => value === '' || EMAIL_PATTERN.test(value), { error: 'Emailul nu arată bine. Scrie-l ca nume@exemplu.ro.' })

const urlText = text(SETTINGS_LIMITS.url, 'Linkul e prea lung.').refine((value) => value === '' || URL_PATTERN.test(value), {
  error: 'Linkul nu arată bine. Copiază-l întreg din bara browserului (începe cu https://).',
})

// ——— Datele firmei ———

/** Codul fiscal: cifrele, cu RO în față la plătitorii de TVA (după `normalizeCompanyCode`). */
const CIF_PATTERN = /^(RO)?([1-9][0-9]{1,9})$/
/** Cheia de control a codului fiscal, pentru primele 9 cifre (completate cu zerouri în față). */
const CIF_KEY = [7, 5, 3, 2, 1, 7, 5, 3, 2]

/** Fără spații, cu litere mari: „ro 3326 6263” → „RO33266263”, „j36/218/2014” → „J36/218/2014”. */
export const normalizeCompanyCode = (value: string): string => value.replace(/\s+/g, '').toUpperCase()

/**
 * Codul fiscal are forma bună și cifra de control bună (ultima cifră). Așa o cifră greșită se prinde
 * aici, nu pe subsolul site-ului sau pe ofertă.
 */
export const isValidCif = (value: string): boolean => {
  const digits = CIF_PATTERN.exec(normalizeCompanyCode(value))?.[2]
  if (!digits) return false
  const body = digits.slice(0, -1).padStart(9, '0')
  const sum = [...body].reduce((total, digit, index) => total + Number(digit) * CIF_KEY[index]!, 0)
  return ((sum * 10) % 11) % 10 === Number(digits.at(-1))
}

/**
 * Numărul de la Registrul Comerțului, în una din cele două forme:
 * - cea nouă: litera, anul, apoi 9 cifre („J2014000218361”);
 * - cea veche: litera / județul (1–52) / numărul / anul („J36/218/2014”).
 * Litera: J (firme), F (PFA, întreprinderi individuale), C (cooperative).
 */
const REG_COM_NEW = /^[JFC](19|20)[0-9]{11}$/
const REG_COM_OLD = /^[JFC](0?[1-9]|[1-4][0-9]|5[0-2])\/[0-9]{1,7}\/(19|20)[0-9]{2}$/

export const isValidRegCom = (value: string): boolean => {
  const code = normalizeCompanyCode(value)
  return REG_COM_NEW.test(code) || REG_COM_OLD.test(code)
}

const cifText = text(SETTINGS_LIMITS.companyCode, 'Codul fiscal e prea lung.')
  .overwrite(normalizeCompanyCode)
  .refine((value) => value === '' || CIF_PATTERN.test(value), {
    error: 'Codul fiscal nu arată bine. Scrie-l ca RO33266263 (plătitor de TVA) sau 33266263.',
  })
  .refine((value) => !CIF_PATTERN.test(value) || isValidCif(value), {
    error: 'Codul fiscal nu e corect: o cifră pare greșită. Verifică-l pe certificatul de înregistrare.',
  })

const regComText = text(SETTINGS_LIMITS.companyCode, 'Numărul e prea lung.')
  .overwrite(normalizeCompanyCode)
  .refine((value) => value === '' || isValidRegCom(value), {
    error: 'Numărul nu arată bine. Scrie-l ca J2014000218361 sau, în forma veche, J36/218/2014.',
  })

export const siteSettingsFormSchema = z.object({
  phones: z
    .array(
      z.object({
        number: phoneText('Numărul').refine((value) => value !== '', { error: 'Scrie numărul sau scoate rândul.' }),
        label: text(SETTINGS_LIMITS.phoneLabel, 'Eticheta e prea lungă.'),
      }),
      { error: 'Telefoanele nu arată bine. Reîncarcă pagina.' },
    )
    .max(SETTINGS_LIMITS.phones, `Cel mult ${SETTINGS_LIMITS.phones} telefoane.`),
  whatsapp: phoneText('Numărul de WhatsApp'),
  email: emailText,
  address: text(SETTINGS_LIMITS.address, 'Adresa e prea lungă.'),
  openingHours: z
    .array(z.object({ line: text(SETTINGS_LIMITS.openingHoursLine, 'Rândul e prea lung.') }), {
      error: 'Programul nu arată bine. Reîncarcă pagina.',
    })
    .max(SETTINGS_LIMITS.openingHours, `Cel mult ${SETTINGS_LIMITS.openingHours} rânduri de program.`),
  mapsUrl: urlText,
  wazeUrl: urlText,
  facebookUrl: urlText,
  instagramUrl: urlText,
  responseTime: text(SETTINGS_LIMITS.shortText, 'Textul e prea lung.'),
  onOrderLeadTime: text(SETTINGS_LIMITS.shortText, 'Textul e prea lung.'),
  deliveryInfo: text(SETTINGS_LIMITS.deliveryInfo, `Textul e prea lung: cel mult ${SETTINGS_LIMITS.deliveryInfo} de caractere.`),
  quoteNotificationEmails: z
    .array(
      z.object({
        email: emailText.refine((value) => value !== '', { error: 'Scrie adresa sau scoate rândul.' }),
      }),
      { error: 'Adresele nu arată bine. Reîncarcă pagina.' },
    )
    .max(SETTINGS_LIMITS.notificationEmails, `Cel mult ${SETTINGS_LIMITS.notificationEmails} adrese.`),
  sendClientConfirmation: z.boolean({ error: 'Alege dacă clientul primește confirmarea.' }),
  companyName: text(SETTINGS_LIMITS.companyName, 'Numele e prea lung.'),
  companyCif: cifText,
  companyRegCom: regComText,
  companyRegisteredAddress: text(SETTINGS_LIMITS.address, 'Adresa e prea lungă.'),
  companyShareCapital: text(SETTINGS_LIMITS.shortText, 'Textul e prea lung.'),
})

export type SiteSettingsFormValues = z.input<typeof siteSettingsFormSchema>

export const emptySiteSettingsForm: SiteSettingsFormValues = {
  phones: [],
  whatsapp: '',
  email: '',
  address: '',
  openingHours: [],
  mapsUrl: '',
  wazeUrl: '',
  facebookUrl: '',
  instagramUrl: '',
  responseTime: '',
  onOrderLeadTime: '',
  deliveryInfo: '',
  quoteNotificationEmails: [],
  sendClientConfirmation: true,
  companyName: '',
  companyCif: '',
  companyRegCom: '',
  companyRegisteredAddress: '',
  companyShareCapital: '',
}

/** Câmpurile din `site_settings` pe care le schimbă omul, în forma din bază. */
export type SiteSettingsFields = {
  address: string | null
  phones: SitePhone[]
  whatsapp: string | null
  email: string | null
  openingHours: string[]
  mapsUrl: string | null
  wazeUrl: string | null
  facebookUrl: string | null
  instagramUrl: string | null
  responseTime: string | null
  onOrderLeadTime: string | null
  deliveryInfo: string | null
  quoteNotificationEmails: string[]
  sendClientConfirmation: boolean
  /** Numele din registru: „MATEKA PRO DISTRIBUTION SRL”. */
  companyName: string | null
  /** „RO33266263” (cu RO la plătitorii de TVA). */
  companyCif: string | null
  /** „J2014000218361” sau, în forma veche, „J36/218/2014”. */
  companyRegCom: string | null
  /** Sediul social; poate fi altul decât adresa depozitului. */
  companyRegisteredAddress: string | null
  /** Capitalul social, cum apare pe site și pe oferte: „200 lei”. */
  companyShareCapital: string | null
}

/** Numele fiecărui câmp în istoric („A schimbat datele de pe site: telefoanele, programul.”). */
export const SETTINGS_FIELD_LABELS: Record<keyof SiteSettingsFields, string> = {
  phones: 'telefoanele',
  whatsapp: 'WhatsApp',
  email: 'emailul de contact',
  address: 'adresa',
  openingHours: 'programul',
  mapsUrl: 'linkul Google Maps',
  wazeUrl: 'linkul Waze',
  facebookUrl: 'Facebook',
  instagramUrl: 'Instagram',
  responseTime: 'în cât timp sunați înapoi',
  onOrderLeadTime: 'termenul la comandă',
  deliveryInfo: 'livrarea',
  quoteNotificationEmails: 'cine primește cererile pe email',
  sendClientConfirmation: 'confirmarea pentru client',
  companyName: 'numele firmei',
  companyCif: 'codul fiscal',
  companyRegCom: 'numărul de la Registrul Comerțului',
  companyRegisteredAddress: 'sediul social',
  companyShareCapital: 'capitalul social',
}

/**
 * Datele firmei cerute de lege pe site (subsolul, paginile legale): ce lipsește din ele, cu numele de pe
 * ecran. Capitalul social e opțional.
 */
export const REQUIRED_COMPANY_FIELDS = {
  companyName: 'numele firmei',
  companyCif: 'codul fiscal',
  companyRegCom: 'numărul de la Registrul Comerțului',
  companyRegisteredAddress: 'sediul social',
} as const

export const missingCompanyFields = (
  values: Partial<Record<keyof typeof REQUIRED_COMPANY_FIELDS, string | null | undefined>>,
): string[] =>
  (Object.keys(REQUIRED_COMPANY_FIELDS) as (keyof typeof REQUIRED_COMPANY_FIELDS)[])
    .filter((key) => !values[key]?.trim())
    .map((key) => REQUIRED_COMPANY_FIELDS[key])

/** Linkul salvat: cu https:// în față, ca să meargă pe site; null dacă e gol. */
export const normalizeUrl = (value: string): string | null => {
  const trimmed = value.trim()
  if (!trimmed) return null
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

const orNull = (value: string): string | null => value.trim() || null

/** Formularul verificat → rândul din bază. Rândurile goale de program dispar; adresele se scriu o dată. */
export const settingsFromForm = (form: z.output<typeof siteSettingsFormSchema>): SiteSettingsFields => ({
  address: orNull(form.address),
  phones: form.phones.map((phone) => (phone.label ? { number: phone.number, label: phone.label } : { number: phone.number })),
  whatsapp: orNull(form.whatsapp),
  email: orNull(form.email),
  openingHours: form.openingHours.map((row) => row.line).filter(Boolean),
  mapsUrl: normalizeUrl(form.mapsUrl),
  wazeUrl: normalizeUrl(form.wazeUrl),
  facebookUrl: normalizeUrl(form.facebookUrl),
  instagramUrl: normalizeUrl(form.instagramUrl),
  responseTime: orNull(form.responseTime),
  onOrderLeadTime: orNull(form.onOrderLeadTime),
  deliveryInfo: orNull(form.deliveryInfo),
  quoteNotificationEmails: [...new Set(form.quoteNotificationEmails.map((row) => row.email))],
  sendClientConfirmation: form.sendClientConfirmation,
  companyName: orNull(form.companyName),
  companyCif: orNull(form.companyCif),
  companyRegCom: orNull(form.companyRegCom),
  companyRegisteredAddress: orNull(form.companyRegisteredAddress),
  companyShareCapital: orNull(form.companyShareCapital),
})

/** Rândul din bază → formularul de pe ecran. */
export const settingsToForm = (row: SiteSettingsFields): SiteSettingsFormValues => ({
  phones: row.phones.map((phone) => ({ number: phone.number, label: phone.label ?? '' })),
  whatsapp: row.whatsapp ?? '',
  email: row.email ?? '',
  address: row.address ?? '',
  openingHours: row.openingHours.map((line) => ({ line })),
  mapsUrl: row.mapsUrl ?? '',
  wazeUrl: row.wazeUrl ?? '',
  facebookUrl: row.facebookUrl ?? '',
  instagramUrl: row.instagramUrl ?? '',
  responseTime: row.responseTime ?? '',
  onOrderLeadTime: row.onOrderLeadTime ?? '',
  deliveryInfo: row.deliveryInfo ?? '',
  quoteNotificationEmails: row.quoteNotificationEmails.map((email) => ({ email })),
  sendClientConfirmation: row.sendClientConfirmation,
  companyName: row.companyName ?? '',
  companyCif: row.companyCif ?? '',
  companyRegCom: row.companyRegCom ?? '',
  companyRegisteredAddress: row.companyRegisteredAddress ?? '',
  companyShareCapital: row.companyShareCapital ?? '',
})

/** Ce e în bază când rândul 1 nu există încă. */
export const emptySiteSettings: SiteSettingsFields = settingsFromForm(
  siteSettingsFormSchema.parse(emptySiteSettingsForm),
)
