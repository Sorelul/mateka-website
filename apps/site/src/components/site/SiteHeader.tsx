import { Clock, MapPin, MessageCircle, Phone, Search } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'

import { QuoteListLink } from '@/components/quote/QuoteListLink'
import { Button } from '@/components/ui/button'
import { telHref, whatsappHref } from '@/lib/contact'
import type { PublicSiteSettings } from '@/lib/site'

type Props = {
  settings: PublicSiteSettings
  phones: string[]
  categories: { id: number; slug: string; title: string }[]
}

export function SiteHeader({ settings, phones, categories }: Props) {
  const mainPhone = phones[0]
  const firstHoursLine = settings.openingHours[0]

  return (
    <>
      <a
        href="#continut"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-white focus:px-4 focus:py-2 focus:font-semibold"
      >
        Sari la conținut
      </a>

      {/* Bara de sus */}
      <div className="bg-ink text-sm text-[#d9d3c7]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 max-sm:py-0 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {settings.address && (
              <span className="inline-flex items-center gap-1.5 max-sm:hidden">
                <MapPin className="size-4" aria-hidden="true" />
                {settings.address}
              </span>
            )}
            {firstHoursLine && (
              <span className="inline-flex items-center gap-1.5">
                <Clock className="size-4" aria-hidden="true" />
                {firstHoursLine}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {phones.map((phone) => (
              <a key={phone} href={telHref(phone)} className="inline-flex items-center font-semibold text-paper hover:underline max-sm:min-h-11">
                {phone}
              </a>
            ))}
            {settings.whatsapp && (
              <a
                href={whatsappHref(settings.whatsapp)}
                className="inline-flex items-center gap-1.5 text-paper hover:underline max-sm:min-h-11"
              >
                <MessageCircle className="size-4" aria-hidden="true" />
                WhatsApp
              </a>
            )}
          </div>
        </div>
      </div>

      {/* Antet */}
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6 lg:px-8">
          <Link href="/" aria-label="Mateka Pro Distribution, prima pagină" className="shrink-0">
            <Image
              src="/images/logo-mateka.png"
              alt="Mateka Pro Distribution"
              width={283}
              height={231}
              priority
              className="h-14 w-auto sm:h-16"
            />
          </Link>
          {/* Un formular obișnuit: merge și fără JavaScript, duce la /catalog?q=… */}
          <form action="/catalog" method="get" role="search" className="relative hidden max-w-xl flex-1 md:block">
            <Search
              className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              type="search"
              name="q"
              aria-label="Caută în catalog"
              placeholder="Caută: BCA, pavele, vopsea, scândură 2,5x15…"
              enterKeyHint="search"
              className="h-12 w-full rounded-lg border-[1.5px] border-input bg-paper pr-4 pl-11 text-base placeholder:text-muted-foreground focus-visible:border-ink focus-visible:bg-white focus-visible:ring-[3px] focus-visible:ring-ring/30 focus-visible:outline-none [&::-webkit-search-cancel-button]:appearance-none"
            />
          </form>
          <div className="flex items-center gap-2">
            <Link
              href="/catalog#cauta"
              aria-label="Caută în catalog"
              className="inline-flex size-12 items-center justify-center rounded-lg border-[1.5px] border-line hover:border-ink md:hidden"
            >
              <Search className="size-5" aria-hidden="true" />
            </Link>
            {mainPhone && (
              <Button asChild variant="outline" size="lg" className="hidden border-[1.5px] sm:inline-flex">
                <a href={telHref(mainPhone)}>
                  <Phone aria-hidden="true" />
                  {mainPhone}
                </a>
              </Button>
            )}
            <QuoteListLink />
          </div>
        </div>
        <nav aria-label="Categorii" className="border-t border-[#ece8e0]">
          <ul className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 whitespace-nowrap max-sm:[mask-image:linear-gradient(90deg,#000_85%,transparent)] sm:px-6 lg:px-8">
            {categories.map((category) => (
              <li key={category.id}>
                <Link
                  href={`/catalog/${category.slug}`}
                  className="block border-b-[3px] border-transparent px-3.5 py-3 font-medium hover:border-ink"
                >
                  {category.title}
                </Link>
              </li>
            ))}
            <li>
              <Link
                href="/contact"
                className="block border-b-[3px] border-transparent px-3.5 py-3 font-medium hover:border-ink"
              >
                Contact
              </Link>
            </li>
          </ul>
        </nav>
      </header>
    </>
  )
}
