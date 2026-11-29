/**
 * Formularul unei categorii: ce se poate scrie și mesajele pe câmp.
 * Fără nimic de pe server: același schema zod verifică în browser și în serviciu.
 * Site-ul are două niveluri: categorii principale și subcategorii (/catalog/cherestea/dulap).
 */
import { z } from 'zod'

import { parseId } from '../services/context'

/**
 * Categorii pe care site-ul le caută după adresă (apps/site/…/catalog/[...slug]/page.tsx): adresa lor
 * nu se schimbă și categoria nu se șterge. Valoarea e motivul, arătat lângă câmp.
 */
export const LOCKED_CATEGORY_SLUGS: Readonly<Record<string, string>> = {
  cherestea: 'Site-ul caută după adresa asta pagina cu dimensiunile.',
}

export const lockedSlugReason = (slug: string | null | undefined): string | null =>
  slug && Object.hasOwn(LOCKED_CATEGORY_SLUGS, slug) ? LOCKED_CATEGORY_SLUGS[slug]! : null

export const CATEGORY_LIMITS = { title: 120, slug: 120, description: 2000, metaTitle: 200, metaDescription: 500 } as const

const text = (max: number, tooLong: string) =>
  z.string({ error: 'Scrie aici doar text.' }).trim().max(max, tooLong)

export const categoryFormSchema = z.object({
  title: z
    .string({ error: 'Scrie numele categoriei.' })
    .trim()
    .min(1, 'Scrie numele categoriei.')
    .max(CATEGORY_LIMITS.title, `Numele e prea lung: cel mult ${CATEGORY_LIMITS.title} de caractere.`),
  /** „Adresa pe site”. Gol = se face din nume. */
  slug: text(CATEGORY_LIMITS.slug, 'Adresa e prea lungă.'),
  /** Categoria de deasupra; „” = categorie principală. */
  parentId: z
    .string({ error: 'Alege categoria de deasupra din listă.' })
    .trim()
    .refine((value) => value === '' || parseId(value) !== null, 'Alege categoria de deasupra din listă.'),
  sortOrder: z
    .string({ error: 'Scrie un număr, de exemplu 10.' })
    .trim()
    // Gol = 0. Un „-” singur nu e număr.
    .regex(/^(-?\d{1,6})?$/, 'Scrie un număr întreg, de exemplu 10.'),
  description: text(CATEGORY_LIMITS.description, 'Descrierea e prea lungă.'),
  metaTitle: text(CATEGORY_LIMITS.metaTitle, 'Titlul e prea lung.'),
  metaDescription: text(CATEGORY_LIMITS.metaDescription, 'Descrierea e prea lungă.'),
})

export type CategoryFormValues = z.input<typeof categoryFormSchema>

export const emptyCategoryForm: CategoryFormValues = {
  title: '',
  slug: '',
  parentId: '',
  sortOrder: '0',
  description: '',
  metaTitle: '',
  metaDescription: '',
}

export const CATEGORY_FIELD_WORDS = {
  title: 'numele',
  slug: 'adresa pe site',
  parentId: 'categoria de deasupra',
  sortOrder: 'ordinea',
  description: 'descrierea',
  metaTitle: 'titlul din Google',
  metaDescription: 'descrierea din Google',
  imageId: 'poza',
} as const
