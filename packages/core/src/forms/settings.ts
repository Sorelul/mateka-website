/**
 * „Date de pe site”: formularul (grupat ca pe ecran), regulile câmpurilor și trecerea dintre rândul
 * din bază (`site_settings`) și formular. Fără nimic de pe server.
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
}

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
})

/** Ce e în bază când rândul 1 nu există încă. */
export const emptySiteSettings: SiteSettingsFields = settingsFromForm(
  siteSettingsFormSchema.parse(emptySiteSettingsForm),
)
