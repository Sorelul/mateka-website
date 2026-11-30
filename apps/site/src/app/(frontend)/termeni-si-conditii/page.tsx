import type { Metadata } from 'next'

import { JsonLd } from '@/components/site/JsonLd'
import { getPhones, getSiteSettings } from '@/lib/site'
import { breadcrumbJsonLd } from '@/lib/structured-data'

import { TERMS_PATH } from '../_legal/legal'
import { TermsAndConditions } from './TermsAndConditions'

// Textul e o CIORNĂ pentru proprietar: vezi nota de la începutul TermsAndConditions.tsx.

// Plasa de siguranță: cel mult 5 minute vechi, chiar dacă anunțul adminului a ajuns la alt proces (CACHE_SECONDS).
export const revalidate = 300

export const metadata: Metadata = {
  title: 'Termeni și condiții',
  description:
    'Cum lucrăm: site-ul nu vinde online, primești oferta scrisă pe email sau WhatsApp. Prețuri cu TVA, valabilitatea ofertei, livrarea, reclamații și ANPC.',
  alternates: { canonical: TERMS_PATH },
}

export default async function TermsPage() {
  const settings = await getSiteSettings()
  return (
    <>
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Acasă', path: '/' },
          { name: 'Termeni și condiții', path: TERMS_PATH },
        ])}
      />
      <TermsAndConditions settings={settings} phones={getPhones(settings)} />
    </>
  )
}
