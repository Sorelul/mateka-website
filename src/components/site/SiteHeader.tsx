import { Clock, MapPin, MessageCircle, Phone, Ruler } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'

import { Button } from '@/components/ui/button'
import { telHref, whatsappHref } from '@/lib/contact'
import type { Category, SiteSetting } from '@/payload-types'

type Props = {
  settings: SiteSetting
  phones: string[]
  categories: Category[]
}

export function SiteHeader({ settings, phones, categories }: Props) {
  const mainPhone = phones[0]
  const firstHoursLine = settings.openingHours?.split('\n')[0]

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
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-x-6 gap-y-1 px-4 py-2 sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            {settings.address && (
              <span className="inline-flex items-center gap-1.5">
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
              <a key={phone} href={telHref(phone)} className="font-semibold text-paper hover:underline">
                {phone}
              </a>
            ))}
            {settings.whatsapp && (
              <a
                href={whatsappHref(settings.whatsapp)}
                className="inline-flex items-center gap-1.5 text-paper hover:underline"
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
          <div className="flex items-center gap-2">
            {mainPhone && (
              <Button asChild variant="outline" size="lg" className="hidden border-[1.5px] sm:inline-flex">
                <a href={telHref(mainPhone)}>
                  <Phone aria-hidden="true" />
                  {mainPhone}
                </a>
              </Button>
            )}
            <Button asChild variant="ink" size="lg">
              <Link href="/cherestea/lista">
                <Ruler aria-hidden="true" />
                Lista de cherestea
              </Link>
            </Button>
          </div>
        </div>
        <nav aria-label="Categorii" className="border-t border-[#ece8e0]">
          <ul className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 whitespace-nowrap sm:px-6 lg:px-8">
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
                href="/#contact"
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
