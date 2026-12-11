import { MessageCircle, Phone } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'

import { CatalogBrowserFromUrl } from '@/components/catalog/CatalogBrowserFromUrl'
import type { CatalogNavLink } from '@/components/catalog/CatalogBrowser'
import { LumberFinder } from '@/components/catalog/LumberFinder'
import { JsonLd } from '@/components/site/JsonLd'
import { Button } from '@/components/ui/button'
import { getAllCategories, getCategoryBySlug } from '@/lib/catalog'
import { countByCategory, getCatalogItems } from '@/lib/catalog-items'
import { telHref, whatsappHref } from '@/lib/contact'
import { getLumberCatalog, getLumberPricesShown } from '@/lib/lumber-catalog'
import { getPhones, getSiteSettings, openingHoursText } from '@/lib/site'
import { baseOpenGraph, breadcrumbJsonLd } from '@/lib/structured-data'

// Plasa de siguranță: cel mult 5 minute vechi, chiar dacă anunțul adminului a ajuns la alt proces (CACHE_SECONDS).
export const revalidate = 300

type Params = { slug: string[] }

// Se generează la prima vizită și apoi stau în cache (ISR).
export async function generateStaticParams(): Promise<Params[]> {
  return []
}

const resolve = async (segments: string[]) => {
  const data = await getCategoryBySlug(segments[segments.length - 1] ?? '')
  if (!data) return null
  return { ...data, canonical: data.category.path }
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const data = await resolve((await params).slug)
  if (!data) return {}
  const { category, children, canonical } = data
  // Previzualizarea linkului folosește prima poză de produs din categorie.
  const scope = new Set([category.id, ...children.map((child) => child.id)])
  const image = (await getCatalogItems()).find(
    (item) => item.image && item.categoryId !== null && scope.has(item.categoryId),
  )?.image
  return {
    title: category.metaTitle || `${category.title} în Tulcea`,
    description:
      category.metaDescription ||
      category.description ||
      `${category.title} la depozitul Mateka Pro Distribution din Tulcea. Cere ofertă online sau sună-ne.`,
    alternates: { canonical },
    openGraph: image ? { ...baseOpenGraph, images: [{ url: image.url, alt: category.title }] } : undefined,
  }
}

export default async function CategoryPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params
  const data = await resolve(slug)
  if (!data) notFound()
  const { category, parent, children, canonical } = data
  // Aceeași categorie are o singură adresă: /catalog/părinte/copil (ca pe site-ul vechi).
  if (`/catalog/${slug.join('/')}` !== canonical) permanentRedirect(canonical)

  const isLumber = category.slug === 'cherestea'
  const [allItems, categories, settings, lumberCatalog, lumberPricesShown] = await Promise.all([
    getCatalogItems(),
    getAllCategories(),
    getSiteSettings(),
    isLumber ? getLumberCatalog() : Promise.resolve([]),
    isLumber ? getLumberPricesShown() : Promise.resolve(false),
  ])
  const phones = getPhones(settings)
  const counts = countByCategory(allItems, categories)

  const scope = new Set([category.id, ...children.map((child) => child.id)])
  const items = allItems.filter((item) => item.categoryId !== null && scope.has(item.categoryId))

  // Navigarea arată mereu familia: părintele („Toate”) și subcategoriile lui, cu cea curentă marcată.
  const family = parent ?? category
  const familyChildren = categories.filter((item) => item.parentId === family.id)
  const nav: CatalogNavLink[] | undefined = familyChildren.length
    ? [
        { title: 'Toate', href: family.path, count: counts.get(family.id) ?? 0, current: !parent },
        ...familyChildren.map((child) => ({
          title: child.title,
          href: child.path,
          count: counts.get(child.id) ?? 0,
          current: child.id === category.id,
        })),
      ]
    : undefined

  const breadcrumb = [
    { name: 'Acasă', path: '/' },
    { name: 'Catalog', path: '/catalog' },
    ...(parent ? [{ name: parent.title, path: parent.path }] : []),
    { name: category.title, path: canonical },
  ]

  // Cheresteaua are pagina ei: dimensiuni și lungimi, nu produse cu poze (fără nicio dimensiune pe site,
  // rămâne pagina obișnuită, cu mesajul de mai jos).
  if (isLumber && lumberCatalog.length > 0) {
    const mainPhone = phones[0]
    return (
      <>
        <JsonLd data={breadcrumbJsonLd(breadcrumb)} />
        <div className="mx-auto flex max-w-7xl flex-col gap-3 px-4 pt-6 pb-6 sm:px-6 lg:px-8 lg:pb-8">
          <Breadcrumbs items={breadcrumb} />
          <h1 className="display text-[clamp(2.5rem,4.6vw,4.25rem)]">{category.title}</h1>
          {category.description && <p className="max-w-[42em] text-lg text-[#4a453f]">{category.description}</p>}
          <p className="max-w-[42em] text-[17px] leading-relaxed text-pretty text-[#4a453f] sm:text-lg">
            {lumberPricesShown
              ? 'Cheresteaua se vinde la bucată. Unde prețul pe m³ e afișat, îl vezi pe rând; pentru restul, apasă pe lungimea care‑ți trebuie, scrie câte bucăți și cere prețul.'
              : 'Cheresteaua se vinde la bucată, cu preț pe m³ după cantitate. Apasă pe lungimea care‑ți trebuie, scrie câte bucăți și cere prețul.'}
          </p>
          {mainPhone && (
            <Button asChild variant="outlineInk" size="lg" className="mt-1 w-fit sm:hidden">
              <a href={telHref(mainPhone)}>
                <Phone aria-hidden="true" />
                Sună: {mainPhone}
              </a>
            </Button>
          )}
        </div>
        <div className="ruler h-3.5 bg-[length:100%_14px,100%_7px]" aria-hidden="true" />
        <div className="mx-auto max-w-7xl px-4 pt-5 pb-20 sm:px-6 lg:px-8 lg:pt-8">
          <LumberFinder
            types={lumberCatalog}
            after={
              <LumberHelp phone={mainPhone ?? null} whatsapp={settings.whatsapp ?? null} openingHours={openingHoursText(settings)} />
            }
          />
        </div>
      </>
    )
  }

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pt-6 pb-20 sm:px-6 lg:gap-8 lg:px-8">
      <JsonLd data={breadcrumbJsonLd(breadcrumb)} />
      <header className="flex flex-col gap-3">
        <Breadcrumbs items={breadcrumb} />
        <h1 className="display text-[clamp(2.25rem,4.6vw,4.25rem)]">{category.title}</h1>
        {category.description && <p className="max-w-[40em] text-lg text-[#4a453f]">{category.description}</p>}
      </header>

      {items.length > 0 ? (
        <CatalogBrowserFromUrl
          key={canonical}
          items={items}
          scopeLabel={category.title}
          nav={nav}
          showCategory={children.length > 0}
          searchAllHref="/catalog"
          phone={phones[0] ?? null}
        />
      ) : (
        <section className="flex flex-col items-start gap-4 rounded-lg border border-line bg-white p-6 sm:p-10">
          <h2 className="text-2xl font-bold">Catalogul online pentru {category.title.toLowerCase()} e în lucru</h2>
          <p className="max-w-[40em] text-muted-foreground">
            Spune-ne ce cauți: îți spunem dacă îl avem în depozit sau dacă îl putem aduce de la furnizori, și cu ce preț.
          </p>
          {phones[0] && (
            <Button asChild variant="ink" size="lg">
              <a href={telHref(phones[0])}>Sună: {phones[0]}</a>
            </Button>
          )}
        </section>
      )}
    </div>
  )
}

/** Ultimul element e pagina curentă; legăturile au zonă de apăsare mai înaltă decât textul. */
function Breadcrumbs({ items }: { items: { name: string; path: string }[] }) {
  return (
    <nav aria-label="Navigare" className="flex flex-wrap items-center gap-x-1.5 text-[15px] text-muted-foreground">
      {items.map((item, index) =>
        index === items.length - 1 ? (
          <span key={item.path} className="font-semibold text-foreground" aria-current="page">
            {item.name}
          </span>
        ) : (
          <span key={item.path} className="inline-flex items-center gap-x-1.5">
            <Link href={item.path} className="-my-2 py-2 hover:underline">
              {item.name}
            </Link>
            <span aria-hidden="true">/</span>
          </span>
        ),
      )}
    </nav>
  )
}

/** Sfârșitul listei de cherestea: ce faci când dimensiunea ta nu e pe site. */
function LumberHelp({ phone, whatsapp, openingHours }: { phone: string | null; whatsapp: string | null; openingHours: string | null }) {
  return (
    <section aria-labelledby="nu-gasesti" className="flex flex-col gap-3 rounded-lg bg-ink p-5 text-paper sm:p-7">
      <h2 id="nu-gasesti" className="display text-[28px] sm:text-[34px]">
        Nu găsești dimensiunea?
      </h2>
      <p className="max-w-[38em] text-[17px] leading-relaxed text-[#e7e2d8]">
        Spune-ne ce-ți trebuie: aducem și ce nu e pe stoc, de la furnizorii noștri.
      </p>
      {openingHours && (
        <p className="text-[15px] whitespace-pre-line text-ink-muted">
          <span className="font-semibold text-paper">Program: </span>
          {openingHours}
        </p>
      )}
      {(phone || whatsapp) && (
        <div className="mt-1 flex flex-wrap gap-3">
          {phone && (
            <Button asChild size="lg">
              <a href={telHref(phone)}>
                <Phone aria-hidden="true" />
                Sună: {phone}
              </a>
            </Button>
          )}
          {whatsapp && (
            <Button asChild variant="outlinePaper" size="lg">
              <a href={whatsappHref(whatsapp)}>
                <MessageCircle aria-hidden="true" />
                Scrie pe WhatsApp
              </a>
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
