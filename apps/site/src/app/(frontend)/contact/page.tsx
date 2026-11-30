import type { Metadata } from 'next'

import { ContactSection } from '@/components/site/ContactSection'
import { JsonLd } from '@/components/site/JsonLd'
import { getPhones, getSiteSettings } from '@/lib/site'
import { breadcrumbJsonLd, businessJsonLd } from '@/lib/structured-data'

import { CompanyDetails } from './CompanyDetails'

// Plasa de siguranță: cel mult 5 minute vechi, chiar dacă anunțul adminului a ajuns la alt proces (CACHE_SECONDS).
export const revalidate = 300

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Depozitul Mateka Pro Distribution: Str. Taberei 47, Tulcea. Telefon, program și indicații pentru Waze și Google Maps.',
  alternates: { canonical: '/contact' },
}

export default async function ContactPage() {
  const settings = await getSiteSettings()
  const phones = getPhones(settings)
  return (
    <>
      <JsonLd data={businessJsonLd(settings, phones)} />
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Acasă', path: '/' },
          { name: 'Contact', path: '/contact' },
        ])}
      />
      <ContactSection settings={settings} phones={phones} headingLevel="h1" title="Contact" />
      <CompanyDetails settings={settings} />
    </>
  )
}
