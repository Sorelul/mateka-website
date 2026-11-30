import Link from 'next/link'

import { telHref } from '@/lib/contact'
import type { PublicSiteSettings } from '@/lib/site'

import { postalAddress } from './legal'

/**
 * Pe unde ne găsește omul, din „Date de pe site”: emailul, telefoanele, adresa pentru scrisori.
 * Ce nu e completat nu apare; dacă nu e completat nimic, trimitem la pagina de contact.
 */
export function ContactWays({ settings, phones }: { settings: PublicSiteSettings; phones: string[] }) {
  const email = settings.email?.trim()
  const postal = postalAddress(settings)

  if (!email && phones.length === 0 && !postal) {
    return (
      <p>
        Datele de contact sunt pe pagina <Link href="/contact">Contact</Link>.
      </p>
    )
  }

  return (
    <ul>
      {email && (
        <li>
          Email: <a href={`mailto:${email}`}>{email}</a>
        </li>
      )}
      {phones.length > 0 && (
        <li>
          Telefon:{' '}
          {phones.map((phone, index) => (
            <span key={phone}>
              {index > 0 && ', '}
              <a href={telHref(phone)}>{phone}</a>
            </span>
          ))}
        </li>
      )}
      {postal && <li>Prin poștă: {postal}</li>}
    </ul>
  )
}
