import {
  ArrowRight,
  BrickWall,
  Flame,
  MapPin,
  MessageCircle,
  Navigation,
  Package,
  PaintRoller,
  Sailboat,
  Truck,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { telHref, toE164, whatsappHref } from '@/lib/contact'
import { countLabel, formatSection, formatVolume, pieceVolumeM3 } from '@/lib/lumber'
import { getHomeBrands, getPhones, getSiteSettings, getTopCategories } from '@/lib/site'
import type { Media } from '@/payload-types'

// Pagina e statică; se regenerează la modificări din admin (hook-uri) și, de siguranță, din oră în oră.
export const revalidate = 3600

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  'materiale-de-constructii': BrickWall,
  'finisaje-si-amenajari': PaintRoller,
  ambarcatiuni: Sailboat,
  'lemne-de-foc': Flame,
}

/** Exemplu de listă, cu produse reale din depozit. */
const EXAMPLE_LIST = [
  { type: 'Scândură', thicknessCm: 2.5, widthCm: 15, lengthM: 4, quantity: 20 },
  { type: 'Riglă', thicknessCm: 10, widthCm: 10, lengthM: 4, quantity: 10 },
  { type: 'Dulap', thicknessCm: 5, widthCm: 25, lengthM: 6, quantity: 6 },
].map((row) => ({
  ...row,
  volume: pieceVolumeM3(row.thicknessCm, row.widthCm, row.lengthM) * row.quantity,
}))
const EXAMPLE_PIECES = EXAMPLE_LIST.reduce((sum, row) => sum + row.quantity, 0)
const EXAMPLE_VOLUME = EXAMPLE_LIST.reduce((sum, row) => sum + row.volume, 0)

const container = 'mx-auto max-w-7xl px-4 sm:px-6 lg:px-8'
const sectionTitle = 'display text-4xl sm:text-5xl'

export default async function HomePage() {
  const [settings, categories, brands] = await Promise.all([
    getSiteSettings(),
    getTopCategories(),
    getHomeBrands(),
  ])
  const phones = getPhones(settings)
  const mainPhone = phones[0]
  const lumberCategory = categories.find((category) => category.slug === 'cherestea')
  const otherCategories = categories.filter((category) => category.slug !== 'cherestea')

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'HardwareStore',
    name: 'Mateka Pro Distribution',
    url: process.env.NEXT_PUBLIC_SERVER_URL,
    image: `${process.env.NEXT_PUBLIC_SERVER_URL ?? ''}/images/depozit-curte.jpg`,
    telephone: phones.map(toE164),
    foundingDate: '2014',
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Str. Taberei 47',
      addressLocality: 'Tulcea',
      postalCode: '820237',
      addressCountry: 'RO',
    },
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      {/* Hero */}
      <section className="flex flex-wrap bg-ink text-paper">
        <div className="flex min-w-0 flex-[1_1_520px] flex-col justify-center gap-6 px-4 py-12 sm:px-10 lg:px-16 lg:py-20">
          <p className="eyebrow text-ink-muted">Depozit de cherestea · Tulcea · din 2014</p>
          <h1 className="display text-[clamp(2.75rem,5.6vw,5.25rem)] text-balance">
            Cherestea și materiale de construcții în Tulcea
          </h1>
          <p className="max-w-[34em] text-lg text-pretty text-[#d9d3c7] sm:text-xl">
            Faci lista cu tipul, dimensiunile și numărul de bucăți. Noi calculăm volumul și îți trimitem prețul
            pentru cantitatea ta.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-2">
            <Button asChild size="xl">
              <Link href="/cherestea/lista">
                Fă lista de cherestea
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            <Link href="#produse" className="font-semibold underline underline-offset-4 hover:text-white">
              Vezi produsele
            </Link>
          </div>
        </div>
        <div className="relative min-h-[300px] flex-[1.15_1_520px] bg-ink-soft sm:min-h-[420px]">
          <Image
            src="/images/depozit-curte.jpg"
            alt="Stive de cherestea în curtea depozitului Mateka din Tulcea"
            fill
            priority
            sizes="(min-width: 1040px) 55vw, 100vw"
            className="object-cover object-[60%_50%]"
          />
          <p className="absolute bottom-7 left-4 inline-flex items-center gap-2 rounded bg-ink px-3 py-2 text-sm font-medium text-paper">
            <MapPin className="size-4" aria-hidden="true" />
            Curtea depozitului, Str. Taberei 47
          </p>
        </div>
      </section>
      <div className="ruler" aria-hidden="true" />

      {/* De ce noi */}
      <section className="border-b border-line bg-white">
        <ul className={`${container} flex flex-wrap gap-x-10 gap-y-7 py-9`}>
          <Benefit icon={Warehouse} title="În Tulcea din 2014">
            Depozitul nostru e pe Str. Taberei 47, cu marfă pe stoc.
          </Benefit>
          <Benefit icon={Package} title="Aducem și ce nu e pe stoc">
            Comandăm de la furnizorii noștri.
            {settings.onOrderLeadTime ? ` Termen: ${settings.onOrderLeadTime}.` : ''}
          </Benefit>
          <Benefit icon={Truck} title="Livrăm pe șantier">
            {settings.deliveryInfo || 'Întreabă-ne de zone și costuri de livrare.'}
          </Benefit>
        </ul>
      </section>

      {/* Produse */}
      <section id="produse" className={`${container} flex flex-col gap-7 pt-18 pb-20`}>
        <h2 className={sectionTitle}>Produse</h2>
        <div className="flex flex-wrap gap-4">
          {lumberCategory && (
            <article className="relative flex min-h-[440px] min-w-0 flex-[1.45_1_480px] flex-col justify-end overflow-hidden rounded-lg bg-ink-soft">
              <Image
                src="/images/scanduri.jpg"
                alt="Scânduri de cherestea, văzute de aproape"
                fill
                sizes="(min-width: 1040px) 60vw, 100vw"
                className="object-cover"
              />
              <div className="relative m-4 flex max-w-[560px] flex-col gap-3 rounded-md bg-ink p-6 text-paper">
                <h3 className="display text-[40px]">{lumberCategory.title}</h3>
                <p className="text-[#d9d3c7]">
                  Scândură, riglă, șipcă și dulap. Se vinde la bucată, prețul se face pe m³.
                </p>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
                  <Button asChild size="lg">
                    <Link href="/cherestea/lista">Fă lista de cherestea</Link>
                  </Button>
                  <Link
                    href={`/catalog/${lumberCategory.slug}`}
                    className="font-semibold underline underline-offset-4 hover:text-white"
                  >
                    Vezi toate dimensiunile
                  </Link>
                </div>
              </div>
            </article>
          )}
          <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-4">
            {otherCategories.map((category) => {
              const Icon = CATEGORY_ICONS[category.slug ?? ''] ?? Package
              return (
                <Link
                  key={category.id}
                  href={`/catalog/${category.slug}`}
                  className="group flex min-h-24 flex-auto items-center gap-5 rounded-lg border border-line bg-white p-5 hover:border-ink"
                >
                  <span className="flex size-14 shrink-0 items-center justify-center rounded-md bg-paper">
                    <Icon className="size-7" strokeWidth={1.6} aria-hidden="true" />
                  </span>
                  <span className="display flex-auto text-[26px] leading-[1.05]">{category.title}</span>
                  <ArrowRight className="size-6 transition-transform group-hover:translate-x-1" aria-hidden="true" />
                </Link>
              )
            })}
          </div>
        </div>
      </section>

      {/* Lista de cherestea */}
      <section className="bg-ink text-paper">
        <div className={`${container} flex flex-wrap items-center gap-x-16 gap-y-12 py-20`}>
          <div className="flex min-w-0 flex-[1_1_440px] flex-col gap-5">
            <p className="eyebrow text-ink-muted">Cherestea la bucată</p>
            <h2 className={`${sectionTitle} text-balance`}>Spune-ne ce bucăți îți trebuie. Volumul îl calculăm noi.</h2>
            <p className="text-pretty text-[#d9d3c7]">
              Prețul la cherestea se face pe metru cub și depinde de cantitate, de aceea nu îl afișăm pe site. Faci
              lista ca pe șantier, vezi volumul pe loc și primești prețul pentru toată comanda.
            </p>
            <ol className="flex flex-col gap-3.5">
              {[
                'Alegi tipul, dimensiunile și câte bucăți vrei.',
                'Ne trimiți lista cu numărul tău de telefon.',
                settings.responseTime ? `Te sunăm cu prețul ${settings.responseTime}.` : 'Te sunăm cu prețul.',
              ].map((step, index) => (
                <li key={step} className="flex items-baseline gap-4">
                  <span className="display min-w-6 text-[28px] leading-none">{index + 1}</span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-1.5">
              <Button asChild size="xl">
                <Link href="/cherestea/lista">
                  Fă lista de cherestea
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
              {mainPhone && (
                <a href={telHref(mainPhone)} className="font-semibold underline underline-offset-4 hover:text-white">
                  Sau sună: {mainPhone}
                </a>
              )}
            </div>
          </div>
          <figure className="flex min-w-0 flex-[1_1_520px] flex-col gap-1 rounded-lg bg-white p-6 text-ink">
            <figcaption className="flex items-center justify-between pb-3">
              <span className="text-lg font-bold">Exemplu de listă</span>
              <span className="text-sm text-muted-foreground">{countLabel(EXAMPLE_LIST.length, 'dimensiune', 'dimensiuni')}</span>
            </figcaption>
            <div className="grid grid-cols-[1.1fr_1.7fr_0.6fr_0.9fr] gap-2 border-b-[1.5px] border-ink py-2 text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
              <span>Tip</span>
              <span>Dimensiuni</span>
              <span className="text-right">Buc.</span>
              <span className="text-right">Volum</span>
            </div>
            {EXAMPLE_LIST.map((row) => (
              <div
                key={row.type}
                className="grid grid-cols-[1.1fr_1.7fr_0.6fr_0.9fr] gap-2 border-b border-[#ece8e0] py-3.5 tabular-nums"
              >
                <span className="font-semibold">{row.type}</span>
                <span>
                  {formatSection(row.thicknessCm, row.widthCm)} · {row.lengthM} m
                </span>
                <span className="text-right">{row.quantity}</span>
                <span className="text-right">{formatVolume(row.volume)}</span>
              </div>
            ))}
            <div className="flex flex-wrap items-baseline justify-between gap-2 pt-4">
              <span className="text-muted-foreground">Total: {countLabel(EXAMPLE_PIECES, 'bucată', 'bucăți')}</span>
              <span className="font-heading text-4xl leading-none font-bold tabular-nums">{formatVolume(EXAMPLE_VOLUME)}</span>
            </div>
            <p className="mt-2 rounded-md bg-paper px-3.5 py-3 text-[15px] text-muted-foreground">
              Prețul nu apare aici: îl primești de la noi, pentru toată cantitatea.
            </p>
          </figure>
        </div>
      </section>

      {/* Branduri */}
      {brands.length > 0 && (
        <section id="branduri" className={`${container} flex flex-col gap-7 py-20`}>
          <div className="flex max-w-2xl flex-col gap-2.5">
            <h2 className={sectionTitle}>Furnizori și branduri</h2>
            <p className="text-muted-foreground">
              Lucrăm cu acești furnizori. Dacă un produs de-al lor nu e pe stoc, îl aducem la comandă.
            </p>
          </div>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-8">
            {brands.map((brand) => {
              const logo = typeof brand.logo === 'object' ? (brand.logo as Media | null) : null
              return (
                <li
                  key={brand.id}
                  className="flex h-24 items-center justify-center rounded-lg border border-line bg-white px-4"
                >
                  {logo?.url ? (
                    <Image
                      src={logo.url}
                      alt={brand.name}
                      width={logo.width ?? 160}
                      height={logo.height ?? 60}
                      className="max-h-12 w-auto object-contain grayscale"
                    />
                  ) : (
                    <span className="font-heading text-2xl font-semibold tracking-[0.06em] text-muted-foreground uppercase">
                      {brand.name}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {/* Vino la depozit */}
      <section id="contact" className="border-t border-line bg-white">
        <div className={`${container} flex flex-wrap gap-x-16 gap-y-10 py-20`}>
          <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-6">
            <h2 className={sectionTitle}>Vino la depozit</h2>
            <dl className="flex flex-col gap-4.5">
              {settings.address && <ContactItem label="Adresă">{settings.address}</ContactItem>}
              {phones.length > 0 && (
                <ContactItem label="Telefon">
                  <span className="flex flex-wrap gap-x-5 gap-y-1">
                    {phones.map((phone) => (
                      <a key={phone} href={telHref(phone)} className="hover:underline">
                        {phone}
                      </a>
                    ))}
                  </span>
                </ContactItem>
              )}
              {settings.openingHours && (
                <ContactItem label="Program">
                  <span className="whitespace-pre-line">{settings.openingHours}</span>
                </ContactItem>
              )}
            </dl>
            <div className="flex flex-wrap gap-2.5">
              {settings.wazeUrl && (
                <Button asChild variant="outlineInk" size="lg">
                  <a href={settings.wazeUrl}>
                    <Navigation aria-hidden="true" />
                    Waze
                  </a>
                </Button>
              )}
              {settings.mapsUrl && (
                <Button asChild variant="outlineInk" size="lg">
                  <a href={settings.mapsUrl}>
                    <MapPin aria-hidden="true" />
                    Google Maps
                  </a>
                </Button>
              )}
              {settings.whatsapp && (
                <Button asChild variant="outlineInk" size="lg">
                  <a href={whatsappHref(settings.whatsapp)}>
                    <MessageCircle aria-hidden="true" />
                    WhatsApp
                  </a>
                </Button>
              )}
            </div>
          </div>
          <a
            href={settings.mapsUrl ?? '#contact'}
            className="group relative min-h-[320px] min-w-0 flex-[1.3_1_420px] overflow-hidden rounded-lg bg-ink-soft"
          >
            <Image
              src="/images/depozit-curte.jpg"
              alt=""
              fill
              sizes="(min-width: 1040px) 50vw, 100vw"
              className="object-cover object-[30%_60%] transition-transform duration-500 group-hover:scale-[1.02]"
            />
            <span className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded bg-ink px-3.5 py-2.5 font-semibold text-paper">
              <MapPin className="size-5" aria-hidden="true" />
              Deschide harta
            </span>
          </a>
        </div>
      </section>
    </>
  )
}

function Benefit({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <li className="flex flex-[1_1_280px] items-start gap-4">
      <span className="flex size-12 shrink-0 items-center justify-center rounded-md border-[1.5px] border-ink">
        <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <h3 className="text-[19px] font-bold">{title}</h3>
        <p className="text-muted-foreground">{children}</p>
      </div>
    </li>
  )
}

function ContactItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</dt>
      <dd className="text-xl font-semibold">{children}</dd>
    </div>
  )
}
