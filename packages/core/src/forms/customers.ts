/**
 * Formularul unui client, nota și fișierul: ce se poate scrie, mesajele pe câmp și etichetele de pe ecran.
 * Fără nimic de pe server: același schema zod verifică în browser (react-hook-form) și în serviciu.
 */
import {
  CUSTOMER_KINDS,
  type CustomerKind,
  type CustomerSource,
  type QuoteStage,
} from '@mateka/db/values'
import { z } from 'zod'

export { CUSTOMER_KINDS, type CustomerKind, type CustomerSource }

/** Felul clientului, în cuvinte de depozit. */
export const CUSTOMER_KIND_LABELS: Record<CustomerKind, string> = {
  person: 'Persoană fizică',
  company: 'Firmă',
  tradesman: 'Meseriaș / constructor',
}

/** De unde a apărut clientul. */
export const CUSTOMER_SOURCE_LABELS: Record<CustomerSource, string> = {
  site: 'Din cererea de pe site',
  telefon: 'Din cererea primită la telefon',
  manual: 'Adăugat în admin',
}

/** „Unde am rămas” cu o cerere, ca pe ecranul cererilor (pentru istoricul clientului). */
export const REQUEST_STAGE_LABELS: Record<QuoteStage, string> = {
  sunat: 'De sunat',
  oferta: 'Am vorbit, trimit oferta',
  asteapta: 'Așteaptă răspuns',
  castigata: 'A cumpărat',
  pierduta: 'N-a mai vrut',
}

export const CUSTOMER_LIMITS = {
  name: 120,
  company: 160,
  cui: 20,
  address: 500,
  phone: 40,
  phones: 10,
  email: 254,
  emails: 10,
  tagsText: 500,
  tag: 40,
  tags: 20,
  note: 5000,
  fileTitle: 120,
  fileNote: 1000,
} as const

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Etichetele scrise într-un singur câmp, despărțite prin virgulă (sau rând nou): fără goluri și fără dubluri. */
export const parseTags = (text: string | null | undefined): string[] => {
  const seen = new Set<string>()
  const tags: string[] = []
  for (const part of (text ?? '').split(/[,;\n]/)) {
    const tag = part.trim().replace(/\s+/g, ' ')
    if (!tag || seen.has(tag.toLowerCase())) continue
    seen.add(tag.toLowerCase())
    tags.push(tag)
  }
  return tags
}

export const tagsToText = (tags: readonly string[]): string => tags.join(', ')

const optionalText = (label: string, max: number) =>
  z
    .string({ error: `${label} trebuie scris ca text.` })
    .trim()
    .max(max, `${label} e prea lung: cel mult ${max} de caractere.`)

export const customerFormSchema = z.object({
  name: z
    .string({ error: 'Scrie numele clientului.' })
    .trim()
    .min(1, 'Scrie numele clientului.')
    .max(CUSTOMER_LIMITS.name, `Numele e prea lung: cel mult ${CUSTOMER_LIMITS.name} de caractere.`),
  kind: z.enum(CUSTOMER_KINDS, { error: 'Alege ce fel de client e.' }),
  company: optionalText('Numele firmei', CUSTOMER_LIMITS.company),
  cui: optionalText('CUI-ul', CUSTOMER_LIMITS.cui),
  address: z
    .string({ error: 'Adresa trebuie scrisă ca text.' })
    .trim()
    .max(CUSTOMER_LIMITS.address, `Adresa e prea lungă: cel mult ${CUSTOMER_LIMITS.address} de caractere.`),
  phones: z
    .array(
      z.object({
        number: z
          .string({ error: 'Scrie numărul ca text.' })
          .trim()
          .max(CUSTOMER_LIMITS.phone, 'Numărul e prea lung.')
          .refine((value) => value === '' || /\d/.test(value), { error: 'Numărul trebuie să aibă cifre.' }),
      }),
      { error: 'Telefoanele nu au venit bine. Reîncarcă pagina.' },
    )
    .max(CUSTOMER_LIMITS.phones, `Cel mult ${CUSTOMER_LIMITS.phones} telefoane.`),
  emails: z
    .array(
      z.object({
        email: z
          .string({ error: 'Scrie emailul ca text.' })
          .trim()
          .max(CUSTOMER_LIMITS.email, 'Emailul e prea lung.')
          .refine((value) => value === '' || EMAIL_PATTERN.test(value), {
            error: 'Emailul nu arată bine. Scrie-l ca nume@exemplu.ro.',
          }),
      }),
      { error: 'Emailurile nu au venit bine. Reîncarcă pagina.' },
    )
    .max(CUSTOMER_LIMITS.emails, `Cel mult ${CUSTOMER_LIMITS.emails} emailuri.`),
  tags: z
    .string({ error: 'Etichetele trebuie scrise ca text.' })
    .trim()
    .max(CUSTOMER_LIMITS.tagsText, 'Etichetele sunt prea lungi.')
    .refine((value) => parseTags(value).every((tag) => tag.length <= CUSTOMER_LIMITS.tag), {
      error: `O etichetă are cel mult ${CUSTOMER_LIMITS.tag} de caractere. Desparte-le prin virgulă.`,
    })
    .refine((value) => parseTags(value).length <= CUSTOMER_LIMITS.tags, {
      error: `Cel mult ${CUSTOMER_LIMITS.tags} de etichete.`,
    }),
})

export type CustomerFormValues = z.input<typeof customerFormSchema>

export const emptyCustomerForm: CustomerFormValues = {
  name: '',
  kind: 'person',
  company: '',
  cui: '',
  address: '',
  phones: [{ number: '' }],
  emails: [{ email: '' }],
  tags: '',
}

export const customerNoteSchema = z.object({
  text: z
    .string({ error: 'Scrie nota.' })
    .trim()
    .min(1, 'Scrie nota.')
    .max(CUSTOMER_LIMITS.note, `Nota e prea lungă: cel mult ${CUSTOMER_LIMITS.note} de caractere.`),
})

/** Titlul și nota unui fișier încărcat (fișierul în sine îl verifică `checkUpload`). */
export const customerFileMetaSchema = z.object({
  title: z
    .string({ error: 'Titlul trebuie scris ca text.' })
    .trim()
    .max(CUSTOMER_LIMITS.fileTitle, `Titlul e prea lung: cel mult ${CUSTOMER_LIMITS.fileTitle} de caractere.`),
  note: z
    .string({ error: 'Nota trebuie scrisă ca text.' })
    .trim()
    .max(CUSTOMER_LIMITS.fileNote, `Nota e prea lungă: cel mult ${CUSTOMER_LIMITS.fileNote} de caractere.`),
})

/** Pentru butoanele „Sună” și „WhatsApp”: numărul fără spații, cu + la cele internaționale. */
export const telHref = (phone: string): string => `tel:${phone.replace(/[^\d+]/g, '')}`

/** Linkul de WhatsApp pentru un telefon normalizat („40722523308”). */
export const whatsappHref = (normalized: string): string => `https://wa.me/${normalized}`
