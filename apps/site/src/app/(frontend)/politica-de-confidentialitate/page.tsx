import type { Metadata } from 'next'

import { JsonLd } from '@/components/site/JsonLd'
import { getPhones, getSiteSettings } from '@/lib/site'
import { breadcrumbJsonLd } from '@/lib/structured-data'

import { configuredTrackingTools, PRIVACY_PATH } from '../_legal/legal'
import { PrivacyPolicy } from './PrivacyPolicy'

// Textul e o CIORNĂ pentru proprietar: vezi nota de la începutul PrivacyPolicy.tsx.

// Plasa de siguranță: cel mult 5 minute vechi, chiar dacă anunțul adminului a ajuns la alt proces (CACHE_SECONDS).
export const revalidate = 300

export const metadata: Metadata = {
  title: 'Politica de confidențialitate',
  description:
    'Ce date folosim din cererea de ofertă, de ce, cât timp le păstrăm, cine le mai vede, drepturile tale și cookie-urile de pe site.',
  alternates: { canonical: PRIVACY_PATH },
}

export default async function PrivacyPage() {
  const settings = await getSiteSettings()
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Acasă', path: '/' },
          { name: 'Politica de confidențialitate', path: PRIVACY_PATH },
        ])}
      />
      <PrivacyPolicy settings={settings} phones={getPhones(settings)} tracking={configuredTrackingTools()} />
    </>
  )
}
