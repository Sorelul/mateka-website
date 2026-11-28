import type { Metadata } from 'next'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import React from 'react'

import { SiteFooter } from '@/components/site/SiteFooter'
import { SiteHeader } from '@/components/site/SiteHeader'
import { getPhones, getSiteSettings, getTopCategories } from '@/lib/site'

import './styles.css'

// latin-ext: fără el, ș, ț, ă, â, î cad pe alt font.
const barlow = Barlow({
  subsets: ['latin', 'latin-ext'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-barlow',
  display: 'swap',
})

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin', 'latin-ext'],
  weight: ['600', '700'],
  variable: '--font-barlow-condensed',
  display: 'swap',
})

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'),
  title: {
    default: 'Cherestea și materiale de construcții în Tulcea · Mateka Pro Distribution',
    template: '%s · Mateka Pro Distribution',
  },
  description:
    'Depozit de cherestea în Tulcea: scândură, riglă, șipcă și dulap la bucată, cu preț pe m³. Materiale de construcții și finisaje. Fă lista online și primești oferta.',
  openGraph: {
    locale: 'ro_RO',
    siteName: 'Mateka Pro Distribution',
    type: 'website',
  },
}

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const [settings, categories] = await Promise.all([getSiteSettings(), getTopCategories()])
  const phones = getPhones(settings)

  return (
    <html lang="ro" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body className="text-[17px] leading-normal">
        <SiteHeader settings={settings} phones={phones} categories={categories} />
        <main id="continut">{children}</main>
        <SiteFooter settings={settings} phones={phones} categories={categories} />
      </body>
    </html>
  )
}
