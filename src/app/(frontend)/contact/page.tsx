import type { Metadata } from 'next'

import { ContactSection } from '@/components/site/ContactSection'
import { getPhones, getSiteSettings } from '@/lib/site'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Depozitul Mateka Pro Distribution: Str. Taberei 47, Tulcea. Telefon, program și indicații pentru Waze și Google Maps.',
  alternates: { canonical: '/contact' },
}

export default async function ContactPage() {
  const settings = await getSiteSettings()
  return <ContactSection settings={settings} phones={getPhones(settings)} headingLevel="h1" title="Contact" />
}
