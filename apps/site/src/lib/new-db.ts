import 'server-only'

import { getDb, type Db } from '@mateka/db'

/** Baza veche a Payload, păstrată doar local. Site-ul nu o citește niciodată. */
const OLD_PAYLOAD_DATABASE = 'mateka'

/** Numele bazei din adresă, fără `/` la capete și decodat („postgres://…/mateka_app” → „mateka_app”). */
export const databaseNameOf = (url: string): string => decodeURIComponent(new URL(url).pathname).replace(/^\/+|\/+$/g, '')

/** Adresa arată spre baza veche a Payload (de exemplu dintr-un apps/site/.env rămas de dinainte). */
export const isOldPayloadDatabase = (url: string): boolean => databaseNameOf(url) === OLD_PAYLOAD_DATABASE

/**
 * Baza de date a site-ului: aceeași cu a adminului, din DATABASE_URL (vezi apps/site/.env.example).
 * `getDb()` ține un singur Pool pe proces, pe globalThis (în `next dev` modulele se reîncarcă).
 * Refuză baza veche a Payload, ca un `.env` rămas de dinainte să nu facă site-ul să citească din ea.
 */
export const siteDb = (): Db => {
  const url = process.env.DATABASE_URL
  if (url && isOldPayloadDatabase(url)) {
    throw new Error(
      'DATABASE_URL arată spre baza veche a Payload (mateka). Pune în DATABASE_URL baza nouă, aceeași cu a ' +
        'adminului (local: mateka_app), în apps/site/.env sau în mediu.',
    )
  }
  return getDb()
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
