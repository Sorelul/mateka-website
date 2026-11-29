'use client'

/**
 * Linkul de parolă, când emailul n-a plecat (fără Resend sau Resend l-a refuzat): administratorul îl
 * copiază și i-l dă colegului (WhatsApp, în persoană). E bun 24 de ore și o singură dată.
 */
import type { PasswordLinkResult } from '@mateka/core/services/team'
import { Check, Copy, Link2 } from 'lucide-react'
import { useState } from 'react'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

export const LinkResult = ({ link }: { link: PasswordLinkResult }) => {
  const [copied, setCopied] = useState(false)
  if (link.delivered || !link.url) return null

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link.url ?? '')
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <Alert variant="warning">
      <Link2 aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <p className="font-semibold">
          {link.emailProblem === 'failed'
            ? 'Emailul n-a plecat. Copiază linkul și trimite-l pe WhatsApp.'
            : 'Serverul nu trimite încă emailuri. Copiază linkul și trimite-l pe WhatsApp.'}
        </p>
        <p className="text-[15px] text-text-2">
          Pentru {link.email}. E bun 24 de ore și merge o singură dată; un link nou îl anulează pe acesta. Nu-l da
          altcuiva: cine are linkul își poate pune parola în contul ăsta.
        </p>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="sr-only" htmlFor="password-link">
            Linkul de parolă
          </label>
          <input
            id="password-link"
            readOnly
            value={link.url}
            onFocus={(event) => event.currentTarget.select()}
            className="h-12 min-w-0 flex-1 rounded-lg border border-input bg-white px-3.5 font-mono text-sm"
          />
          <Button type="button" variant="outline" onClick={copy}>
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
            {copied ? 'Copiat' : 'Copiază linkul'}
          </Button>
        </div>
      </div>
    </Alert>
  )
}
