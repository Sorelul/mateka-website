import 'server-only'

import { createDb, type Db } from '@mateka/db'

/**
 * Baza nouă, din NEW_DATABASE_URL (ARHITECTURA.md, „Etapa 2, valul 2”). Aici nu se cheamă `getDb()`:
 * în site, DATABASE_URL e încă baza Payload, până la scoaterea lui (atunci variabila se redenumește).
 * Un singur Pool pe proces; în `next dev` modulele se reîncarcă, deci îl ținem pe globalThis, sub o
 * cheie a site-ului (nu cea a lui `getDb`).
 */
const globalForSite = globalThis as typeof globalThis & { __matekaSiteDb?: Db }

export const siteDb = (): Db => {
  if (globalForSite.__matekaSiteDb) return globalForSite.__matekaSiteDb
  const url = process.env.NEW_DATABASE_URL
  if (!url) throw new Error('Lipsește NEW_DATABASE_URL: adresa bazei noi (vezi apps/site/.env.example).')
  globalForSite.__matekaSiteDb = createDb(url)
  return globalForSite.__matekaSiteDb
}

/**
 * Etichetele cache-ului Next pentru citirile din bază. Adminul le trimite la `/api/revalidate`:
 * serviciile catalogului `catalog`, datele de pe site `site-settings`.
 */
export const CACHE_TAGS = { catalog: 'catalog', settings: 'site-settings' } as const

/**
 * Plasa de siguranță: datele se recitesc cel târziu după 5 minute. Etichetele refăcute de
 * `/api/revalidate` stau în memoria procesului care a primit anunțul; un alt proces Passenger (sau unul
 * pornit din nou) nu le știe, deci acolo pagina se reface abia după acest interval. Paginile au același
 * `revalidate = 300`, scris ca număr (Next nu acceptă acolo o constantă importată).
 */
export const CACHE_SECONDS = 300
