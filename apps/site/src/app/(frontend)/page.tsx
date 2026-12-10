import {
  ArrowRight,
  BrickWall,
  Flame,
  MapPin,
  Package,
  PaintRoller,
  Phone,
  Sailboat,
  Truck,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'
import { lineVolumeM3, roundVolume } from '@mateka/core/forms/requests-math'
import Image from 'next/image'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { ContactSection } from '@/components/site/ContactSection'
import { JsonLd } from '@/components/site/JsonLd'
import { Button } from '@/components/ui/button'
import { telHref } from '@/lib/contact'
import { countLabel, formatSection, formatVolume } from '@/lib/lumber'
import { getLumberPricesShown } from '@/lib/lumber-catalog'
import { getHomeBrands, getPhones, getSiteSettings, getTopCategories } from '@/lib/site'
import { imageSrc } from '@/lib/product-display'
import { businessJsonLd } from '@/lib/structured-data'

// Pagina e statică; se regenerează la anunțul adminului (/api/revalidate) și, de siguranță, la 5 minute.
export const revalidate = 300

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
  // Același calcul ca cererea (@mateka/core/forms/requests).
  volume: lineVolumeM3({ kind: 'lumber', ...row }) ?? 0,
}))
const EXAMPLE_PIECES = EXAMPLE_LIST.reduce((sum, row) => sum + row.quantity, 0)
const EXAMPLE_VOLUME = roundVolume(EXAMPLE_LIST.reduce((sum, row) => sum + row.volume, 0))

const container = 'mx-auto max-w-7xl px-4 sm:px-6 lg:px-8'
const sectionTitle = 'display text-4xl sm:text-5xl'

export default async function HomePage() {
  const [settings, categories, brands, lumberPricesShown] = await Promise.all([
    getSiteSettings(),
    getTopCategories(),
    getHomeBrands(),
    getLumberPricesShown(),
  ])
  const phones = getPhones(settings)
  const mainPhone = phones[0]
  const lumberCategory = categories.find((category) => category.slug === 'cherestea')
  const otherCategories = categories.filter((category) => category.slug !== 'cherestea')

  return (
    <>
      <JsonLd data={businessJsonLd(settings, phones)} />

      {/* Hero */}
      {/* Textul începe pe aceeași margine ca logo-ul și secțiunile de dedesubt (containerul de 80rem). */}
      <section className="grid bg-ink text-paper lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="flex min-w-0 flex-col justify-center gap-6 px-4 py-10 sm:px-6 sm:py-14 lg:py-20 lg:pr-12 lg:pl-[max(2rem,calc((100vw-80rem)/2+2rem))]">
          <h1 className="display text-[clamp(2.5rem,4.7vw,4.25rem)] text-balance">
            Cherestea și materiale de construcții în Tulcea
          </h1>
          <p className="max-w-[34em] text-lg text-pretty text-[#d9d3c7] sm:text-xl">
            Faci lista cu tipul, dimensiunile și numărul de bucăți. Noi calculăm volumul și îți trimitem prețul
            pentru cantitatea ta.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 pt-2">
            <Button asChild size="xl">
              <Link href="/oferta">
                Fă lista de cherestea
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
            {/* Pe telefon, a doua acțiune e apelul: în antet butonul cu numărul apare doar de la sm în sus. */}
            {mainPhone && (
              <Button
                asChild
                size="xl"
                variant="outlinePaper"
                className="sm:hidden"
              >
                <a href={telHref(mainPhone)}>
                  <Phone aria-hidden="true" />
                  Sună: {mainPhone}
                </a>
              </Button>
            )}
            <Link
              href="#produse"
              className="font-semibold underline underline-offset-4 hover:text-white max-sm:hidden"
            >
              Vezi produsele
            </Link>
          </div>
        </div>
        <div className="relative aspect-[3/2] bg-ink-soft lg:aspect-auto lg:min-h-[560px]">
          <Image
            src="/images/stiva-cherestea.jpg"
            alt="Stivă de scânduri, dulapi și rigle în curtea depozitului Mateka din Tulcea"
            fill
            priority
            sizes="(min-width: 1024px) 52vw, 100vw"
            className="object-cover lg:object-[100%_50%]"
          />
          <p className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded bg-ink px-3 py-2 text-sm font-medium text-paper">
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
            <article className="flex min-w-0 flex-[1.45_1_480px] flex-col overflow-hidden rounded-lg bg-ink">
              <div className="relative aspect-[2/1] bg-ink-soft">
                <Image
                  src="/images/cherestea-stiva.jpg"
                  alt="Stivă de scânduri legată, în curtea depozitului"
                  fill
                  sizes="(min-width: 1040px) 60vw, 100vw"
                  className="object-cover"
                />
              </div>
              <div className="flex flex-auto flex-col justify-center gap-3 p-6 text-paper sm:p-8">
                <h3 className="display text-[40px]">{lumberCategory.title}</h3>
                <p className="text-[#d9d3c7]">
                  Scândură, riglă, șipcă și dulap. Se vinde la bucată, prețul se face pe&nbsp;m³.
                </p>
                {/* Butonul portocaliu „Fă lista” e deja în hero și în secțiunea listei; aici duce la dimensiuni. */}
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-1">
                  <Button
                    asChild
                    size="lg"
                    variant="outlinePaper"
                  >
                    <Link href={`/catalog/${lumberCategory.slug}`}>
                      Vezi toate dimensiunile
                      <ArrowRight aria-hidden="true" />
                    </Link>
                  </Button>
                  <Link href="/oferta" className="font-semibold underline underline-offset-4 hover:text-white">
                    Fă lista de cherestea
                  </Link>
                </div>
              </div>
            </article>
          )}
          <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-4">
            {otherCategories.map((category) => {
              const Icon = CATEGORY_ICONS[category.slug] ?? Package
              return (
                <Link
                  key={category.id}
                  href={`/catalog/${category.slug}`}
                  className="group flex min-h-24 flex-auto items-center gap-5 rounded-lg border border-line bg-white p-5 hover:border-ink"
                >
                  <span className="shrink-0">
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
            <h2 className={`${sectionTitle} text-balance`}>Spune-ne ce bucăți îți trebuie. Volumul îl calculăm noi.</h2>
            <p className="text-pretty text-[#d9d3c7]">
              {lumberPricesShown
                ? 'Prețul la cherestea se face pe metru cub și depinde de cantitate. Unde e afișat, îl vezi la produs; pentru restul îl primești în ofertă.'
                : 'Prețul la cherestea se face pe metru cub și depinde de cantitate, de aceea nu îl afișăm pe site.'}{' '}
              Faci lista ca pe șantier, vezi volumul pe loc și primești prețul pentru toată comanda.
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
                <Link href="/oferta">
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
          <figure className="flex min-w-0 flex-[1_1_520px] flex-col gap-1 rounded-lg bg-white p-4 text-ink sm:p-6">
            <figcaption className="flex items-center justify-between pb-3">
              <span className="text-lg font-bold">Exemplu de listă</span>
              <span className="text-sm text-muted-foreground">{countLabel(EXAMPLE_LIST.length, 'dimensiune', 'dimensiuni')}</span>
            </figcaption>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto_auto] gap-x-3 gap-y-1 sm:grid-cols-[1.1fr_1.7fr_0.6fr_0.9fr] sm:gap-2 border-b-[1.5px] border-ink py-2 text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">
              <span>Tip</span>
              <span>Dimensiuni</span>
              <span className="text-right">Buc.</span>
              <span className="text-right">Volum</span>
            </div>
            {EXAMPLE_LIST.map((row) => (
              <div
                key={row.type}
                className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto_auto] gap-x-3 gap-y-1 sm:grid-cols-[1.1fr_1.7fr_0.6fr_0.9fr] sm:gap-2 border-b border-[#ece8e0] py-3.5 tabular-nums"
              >
                <span className="font-semibold">{row.type}</span>
                <span>
                  {formatSection(row.thicknessCm, row.widthCm)} · {row.lengthM} m
                </span>
                <span className="text-right whitespace-nowrap">{row.quantity}</span>
                <span className="text-right whitespace-nowrap">{formatVolume(row.volume)}</span>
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
          {/* Un rând de nume, nu căsuțe: fără logo, căsuțele goale arătau ca locuri rezervate pentru imagini. */}
          <ul className="flex flex-wrap items-center gap-x-10 gap-y-3 border-t border-line pt-7">
            {brands.map((brand) => {
              const logo = brand.logo
              return (
                <li key={brand.id} className="flex h-12 items-center">
                  {logo ? (
                    <Image
                      src={imageSrc(logo.id)}
                      alt={brand.name}
                      width={logo.width ?? 160}
                      height={logo.height ?? 60}
                      className="max-h-10 w-auto object-contain grayscale"
                    />
                  ) : (
                    <span className="font-heading text-[28px] font-semibold tracking-[0.04em] text-ink/75 uppercase">
                      {brand.name}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      <ContactSection settings={settings} phones={phones} />
    </>
  )
}

function Benefit({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: ReactNode }) {
  return (
    <li className="flex flex-[1_1_280px] items-start gap-4">
      <span className="mt-0.5 shrink-0">
        <Icon className="size-7" strokeWidth={1.6} aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-[19px] font-bold">{title}</p>
        <p className="text-muted-foreground">{children}</p>
      </div>
    </li>
  )
}
