/**
 * Formularul unei mărci: ce se poate scrie și mesajele pe câmp.
 * Fără nimic de pe server: același schema zod verifică în browser și în serviciu.
 */
import { z } from 'zod'

export { displayWebsite, normalizeWebsite } from './suppliers'

export const BRAND_LIMITS = { name: 120, slug: 120, website: 300, description: 2000 } as const

/** „www.exemplu.ro”, „exemplu.ro/produse”, „https://exemplu.ro”. */
const WEBSITE_PATTERN = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?(\/\S*)?$/i

export const brandFormSchema = z.object({
  name: z
    .string({ error: 'Scrie numele mărcii.' })
    .trim()
    .min(1, 'Scrie numele mărcii.')
    .max(BRAND_LIMITS.name, `Numele e prea lung: cel mult ${BRAND_LIMITS.name} de caractere.`),
  slug: z.string({ error: 'Scrie aici doar text.' }).trim().max(BRAND_LIMITS.slug, 'Adresa e prea lungă.'),
  website: z
    .string({ error: 'Adresa site-ului nu arată bine. Scrie-o ca www.exemplu.ro.' })
    .trim()
    .max(BRAND_LIMITS.website, 'Adresa site-ului e prea lungă.')
    .refine((value) => value === '' || WEBSITE_PATTERN.test(value), {
      error: 'Adresa site-ului nu arată bine. Scrie-o ca www.exemplu.ro.',
    }),
  description: z
    .string({ error: 'Scrie aici doar text.' })
    .trim()
    .max(BRAND_LIMITS.description, 'Descrierea e prea lungă.'),
  showOnHome: z.boolean({ error: 'Alege dacă apare pe prima pagină.' }),
  sortOrder: z
    .string({ error: 'Scrie un număr, de exemplu 10.' })
    .trim()
    // Gol = 0. Un „-” singur nu e număr.
    .regex(/^(-?\d{1,6})?$/, 'Scrie un număr întreg, de exemplu 10.'),
})

export type BrandFormValues = z.input<typeof brandFormSchema>

export const emptyBrandForm: BrandFormValues = {
  name: '',
  slug: '',
  website: '',
  description: '',
  showOnHome: true,
  sortOrder: '0',
}

export const BRAND_FIELD_WORDS = {
  name: 'numele',
  slug: 'adresa pe site',
  website: 'site-ul',
  description: 'descrierea',
  showOnHome: 'dacă apare pe prima pagină',
  sortOrder: 'ordinea',
  logoId: 'sigla',
} as const
