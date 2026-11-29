import type { Metadata, Viewport } from 'next'
import { Barlow, Barlow_Condensed } from 'next/font/google'
import type { ReactNode } from 'react'

import { Toaster } from '@/components/ui/sonner'

import './globals.css'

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
  title: { default: 'Admin Mateka', template: '%s · Admin Mateka' },
  // Adminul nu apare în Google.
  robots: { index: false, follow: false },
}

export const viewport: Viewport = {
  themeColor: '#1C1A17',
}

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ro" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body className="min-h-dvh">
        {children}
        <Toaster />
      </body>
    </html>
  )
}
