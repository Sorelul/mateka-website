'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'

import { COOKIES_ANCHOR, PRIVACY_PATH } from '@/app/(frontend)/_legal/legal'
import { Button } from '@/components/ui/button'
import { onConsentSettingsOpen, openConsentSettings, saveConsent, useConsent } from '@/lib/consent'

/**
 * Bannerul de cookie-uri: o bară jos, nu o fereastră care blochează pagina. „Refuz” e la fel de
 * ușor de apăsat ca „Accept” (cerință GDPR). Apare doar dacă site-ul are statistici configurate.
 */
export function CookieBanner({ tools }: { tools: string[] }) {
  const consent = useConsent()
  const [reopened, setReopened] = useState(false)

  const bannerRef = useRef<HTMLElement>(null)

  useEffect(() => onConsentSettingsOpen(() => setReopened(true)), [])

  // Deschis din „Setări cookie-uri” (jos în pagină): focusul trece pe banner, ca tastatura și cititorul
  // de ecran să ajungă la butoane fără să caute bannerul.
  useEffect(() => {
    if (reopened) bannerRef.current?.focus()
  }, [reopened])

  if (consent === 'unknown' || (consent !== null && !reopened)) return null

  const choose = (choice: 'granted' | 'denied') => {
    setReopened(false)
    saveConsent(choice)
  }

  return (
    <section
      ref={bannerRef}
      tabIndex={-1}
      aria-label="Cookie-uri"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-[#3a3631] bg-ink text-paper shadow-[0_-8px_24px_rgb(28_26_23/0.25)] sm:inset-x-auto sm:right-4 sm:bottom-4 sm:max-w-md sm:rounded-lg sm:border"
    >
      <div className="flex flex-col gap-4 p-4 sm:p-5">
        <p className="text-[15px] leading-relaxed text-[#e6e0d5]">
          <strong className="text-paper">Statistici, nu reclame.</strong> Cu acordul tău, folosim {tools.join(' și ')} ca
          să vedem cum e folosit site-ul: ce pagini se citesc și ce se caută. Așa îl facem mai bun. Poți schimba oricând
          din „Setări cookie-uri”, jos în pagină.{' '}
          <Link
            href={`${PRIVACY_PATH}#${COOKIES_ANCHOR}`}
            className="font-semibold text-paper underline underline-offset-2 hover:text-white"
          >
            Ce cookie-uri folosim
          </Link>
        </p>
        <div className="grid grid-cols-2 gap-2.5">
          <Button type="button" size="lg" onClick={() => choose('granted')}>
            Accept
          </Button>
          <Button
            type="button"
            size="lg"
            variant="outline"
            onClick={() => choose('denied')}
            className="border-[1.5px] border-[#6b645b] bg-transparent text-paper hover:bg-ink-soft hover:text-paper"
          >
            Refuz
          </Button>
        </div>
      </div>
    </section>
  )
}

/** Linkul din subsol care redeschide bannerul. */
export function CookieSettingsLink({ className }: { className?: string }) {
  return (
    <button type="button" onClick={openConsentSettings} className={className}>
      Setări cookie-uri
    </button>
  )
}
