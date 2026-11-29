import Image from 'next/image'
import Link from 'next/link'

import { CookieSettingsLink } from '@/components/site/CookieBanner'
import { telHref } from '@/lib/contact'
import type { PublicSiteSettings } from '@/lib/site'

type Props = {
  settings: PublicSiteSettings
  phones: string[]
  categories: { id: number; slug: string; title: string }[]
  /** Linkul care redeschide bannerul de cookie-uri, doar dacă site-ul are statistici. */
  showCookieSettings?: boolean
}

const headingClass = 'mb-1 text-[13px] font-bold tracking-[0.1em] text-paper uppercase'
const linkClass = 'text-[#d9d3c7] hover:text-white hover:underline'

export function SiteFooter({ settings, phones, categories, showCookieSettings = false }: Props) {
  const year = new Date().getFullYear()

  return (
    <footer className="bg-ink text-[15px] text-[#d9d3c7]">
      <div className="ruler" aria-hidden="true" />
      <div className="mx-auto flex max-w-7xl flex-wrap gap-x-14 gap-y-9 px-4 pt-12 pb-8 sm:px-6 lg:px-8">
        <div className="flex min-w-60 flex-[1.4] flex-col gap-3.5">
          <Image
            src="/images/logo-mateka.png"
            alt="Mateka Pro Distribution"
            width={283}
            height={231}
            className="h-20 w-auto self-start invert"
          />
          <p className="max-w-[28em]">
            Depozit de cherestea și materiale de construcții
            {settings.address ? `. ${settings.address}.` : '.'}
          </p>
        </div>
        <nav aria-label="Produse" className="flex min-w-44 flex-1 flex-col gap-2">
          <h2 className={headingClass}>Produse</h2>
          {categories.map((category) => (
            <Link key={category.id} href={`/catalog/${category.slug}`} className={linkClass}>
              {category.title}
            </Link>
          ))}
        </nav>
        <nav aria-label="Firmă" className="flex min-w-44 flex-1 flex-col gap-2">
          <h2 className={headingClass}>Firmă</h2>
          <Link href="/oferta" className={linkClass}>
            Cerere de ofertă
          </Link>
          <Link href="/catalog" className={linkClass}>
            Catalog
          </Link>
          <Link href="/#branduri" className={linkClass}>
            Branduri
          </Link>
          <Link href="/contact" className={linkClass}>
            Contact
          </Link>
        </nav>
        {phones.length > 0 && (
          <div className="flex min-w-48 flex-1 flex-col gap-2">
            <h2 className={headingClass}>Telefon</h2>
            {phones.map((phone) => (
              <a key={phone} href={telHref(phone)} className="text-lg font-semibold text-paper hover:underline">
                {phone}
              </a>
            ))}
          </div>
        )}
      </div>
      <div className="mx-auto flex max-w-7xl flex-wrap justify-between gap-x-6 gap-y-2 border-t border-[#3a3631] px-4 pt-5 pb-7 text-sm text-ink-muted sm:px-6 lg:px-8">
        <span>© {year} Mateka Pro Distribution SRL</span>
        <span className="flex gap-4">
          {showCookieSettings && <CookieSettingsLink className="hover:text-white hover:underline" />}
          {settings.facebookUrl && (
            <a href={settings.facebookUrl} className="hover:text-white">
              Facebook
            </a>
          )}
          {settings.instagramUrl && (
            <a href={settings.instagramUrl} className="hover:text-white">
              Instagram
            </a>
          )}
        </span>
      </div>
    </footer>
  )
}
