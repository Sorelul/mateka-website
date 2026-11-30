import 'server-only'

import { getPublicSiteSettings, type PublicSiteSettings } from '@mateka/core/site/settings'
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

import { CACHE_SECONDS, CACHE_TAGS, siteDb } from './new-db'

export { getHomeBrands, getTopCategories } from './catalog'
export type { PublicSiteSettings } from '@mateka/core/site/settings'

/**
 * „Date de pe site” din baza nouă, fără câmpurile interne (cine primește cererile, confirmarea pentru
 * client). Eticheta `site-settings` o trimite adminul după salvare.
 */
const cachedSettings = unstable_cache(() => getPublicSiteSettings(siteDb()), ['site-settings-v2'], {
  tags: [CACHE_TAGS.settings],
  revalidate: CACHE_SECONDS,
})

export const getSiteSettings = cache((): Promise<PublicSiteSettings> => cachedSettings())

export const getPhones = (settings: PublicSiteSettings): string[] =>
  settings.phones.map((phone) => phone.number).filter(Boolean)

/** Programul pe rânduri, ca înainte (un text cu Enter-uri); null dacă lipsește. */
export const openingHoursText = (settings: PublicSiteSettings): string | null =>
  settings.openingHours.length > 0 ? settings.openingHours.join('\n') : null
