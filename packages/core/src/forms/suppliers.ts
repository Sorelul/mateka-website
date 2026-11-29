/**
 * Formularul unui furnizor: ce se poate scrie, mesajele pe câmp și etichetele de pe ecran.
 * Fără nimic de pe server: același schema zod verifică în browser (react-hook-form) și în serviciu.
 */
import { SUPPLIER_IMPORT_SOURCES, type SupplierImportSource } from '@mateka/db/values'
import { z } from 'zod'

export { SUPPLIER_IMPORT_SOURCES, type SupplierImportSource }

/** De unde vin produsele furnizorului, în cuvinte de depozit. */
export const IMPORT_SOURCE_LABELS: Record<SupplierImportSource, { label: string; hint: string }> = {
  none: { label: 'Le adăugăm de mână', hint: 'Produsele lor le scriem noi în catalog.' },
  file: { label: 'Din fișierul lor', hint: 'Ne trimit liste de produse și prețuri (Excel, CSV).' },
  feed: { label: 'Din lista lor online', hint: 'Au o adresă cu toate produsele, pe care o citim noi.' },
  scraper: { label: 'De pe site-ul lor', hint: 'Citim produsele direct de pe site-ul lor.' },
}

/** „www.exemplu.ro”, „exemplu.ro/produse”, „https://exemplu.ro”. */
const WEBSITE_PATTERN = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i

export const SUPPLIER_LIMITS = { name: 120, website: 300, contact: 1000, notes: 5000 } as const

export const supplierFormSchema = z.object({
  name: z
    .string({ error: 'Scrie numele furnizorului.' })
    .trim()
    .min(1, 'Scrie numele furnizorului.')
    .max(SUPPLIER_LIMITS.name, `Numele e prea lung: cel mult ${SUPPLIER_LIMITS.name} de caractere.`),
  website: z
    .string({ error: 'Adresa site-ului nu arată bine. Scrie-o ca www.exemplu.ro.' })
    .trim()
    .max(SUPPLIER_LIMITS.website, 'Adresa site-ului e prea lungă.')
    .refine((value) => value === '' || WEBSITE_PATTERN.test(value), {
      error: 'Adresa site-ului nu arată bine. Scrie-o ca www.exemplu.ro.',
    }),
  importSource: z.enum(SUPPLIER_IMPORT_SOURCES, { error: 'Alege de unde vin produsele lor.' }),
  contact: z
    .string({ error: 'Contactul trebuie scris ca text.' })
    .trim()
    .max(SUPPLIER_LIMITS.contact, `Contactul e prea lung: cel mult ${SUPPLIER_LIMITS.contact} de caractere.`),
  notes: z
    .string({ error: 'Notele trebuie scrise ca text.' })
    .trim()
    .max(SUPPLIER_LIMITS.notes, `Notele sunt prea lungi: cel mult ${SUPPLIER_LIMITS.notes} de caractere.`),
})

export type SupplierFormValues = z.input<typeof supplierFormSchema>

export const emptySupplierForm: SupplierFormValues = {
  name: '',
  website: '',
  importSource: 'none',
  contact: '',
  notes: '',
}

/** Adresa salvată: cu https:// în față, ca linkul să meargă; null dacă e goală. */
export const normalizeWebsite = (value: string): string | null => {
  const trimmed = value.trim()
  if (!trimmed) return null
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

/** Pe ecran, fără https:// și fără bara de la sfârșit: „www.exemplu.ro”. */
export const displayWebsite = (value: string | null | undefined): string =>
  (value ?? '').replace(/^https?:\/\//i, '').replace(/\/$/, '')
