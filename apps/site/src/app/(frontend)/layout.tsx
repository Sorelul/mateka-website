import type { Metadata } from 'next'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import React from 'react'

import { Analytics } from '@/components/site/Analytics'
import { CookieBanner } from '@/components/site/CookieBanner'
import { SiteFooter } from '@/components/site/SiteFooter'
import { SiteHeader } from '@/components/site/SiteHeader'
import { getPhones, getSiteSettings, getTopCategories } from '@/lib/site'
import { baseOpenGraph, DEFAULT_SHARE_IMAGE } from '@/lib/structured-data'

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
  openGraph: { ...baseOpenGraph, images: [DEFAULT_SHARE_IMAGE] },
  // O adresă fixă, fără hash (public/favicon.svg). `?v=` se schimbă odată cu desenul: browserele țin
  // iconița în cache mult timp și altfel ar arăta-o pe cea veche.
  icons: {
    icon: [{ url: '/favicon.svg?v=2', type: 'image/svg+xml' }],
    apple: [{ url: '/apple-touch-icon.png?v=2', sizes: '180x180' }],
  },
}

// Statisticile pornesc doar dacă au ID în .env și doar după acordul vizitatorului.
const GA_ID = process.env.NEXT_PUBLIC_GA_ID?.trim() || undefined
const CLARITY_ID = process.env.NEXT_PUBLIC_CLARITY_ID?.trim() || undefined
const TRACKING_TOOLS = [GA_ID && 'Google Analytics', CLARITY_ID && 'Microsoft Clarity'].filter(
  (tool): tool is string => Boolean(tool),
)
const HAS_TRACKING = TRACKING_TOOLS.length > 0

export default async function FrontendLayout({ children }: { children: React.ReactNode }) {
  const [settings, categories] = await Promise.all([getSiteSettings(), getTopCategories()])
  const phones = getPhones(settings)

  return (
    <html lang="ro" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body className="text-[17px] leading-normal">
        <SiteHeader settings={settings} phones={phones} categories={categories} />
        <main id="continut">{children}</main>
        <SiteFooter settings={settings} phones={phones} categories={categories} showCookieSettings={HAS_TRACKING} />
        <Analytics gaId={GA_ID} clarityId={CLARITY_ID} />
        {HAS_TRACKING && <CookieBanner tools={TRACKING_TOOLS} />}
      </body>
    </html>
  )
}
