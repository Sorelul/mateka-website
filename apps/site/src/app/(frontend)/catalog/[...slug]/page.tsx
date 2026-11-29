import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'

import { CatalogBrowserFromUrl } from '@/components/catalog/CatalogBrowserFromUrl'
import type { CatalogNavLink } from '@/components/catalog/CatalogBrowser'
import { LumberFinder } from '@/components/catalog/LumberFinder'
import { JsonLd } from '@/components/site/JsonLd'
import { Button } from '@/components/ui/button'
import { categoryPath, getAllCategories, getCategoryBySlug } from '@/lib/catalog'
import { countByCategory, getCatalogItems } from '@/lib/catalog-items'
import { telHref } from '@/lib/contact'
import { getLumberCatalog } from '@/lib/lumber-catalog'
import { getPhones, getSiteSettings } from '@/lib/site'
import { baseOpenGraph, breadcrumbJsonLd } from '@/lib/structured-data'
import type { Category } from '@/payload-types'

export const revalidate = 3600

type Params = { slug: string[] }

// Se generează la prima vizită și apoi stau în cache (ISR).
export async function generateStaticParams(): Promise<Params[]> {
  return []
}

const resolve = async (segments: string[]) => {
  const data = await getCategoryBySlug(segments[segments.length - 1] ?? '')
  if (!data) return null
  return { ...data, canonical: categoryPath(data.category) }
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
    title: category.seo?.metaTitle || `${category.title} în Tulcea`,
    description:
      category.seo?.metaDescription ||
      category.description ||
      `${category.title} la depozitul Mateka Pro Distribution din Tulcea. Cere ofertă online sau sună-ne.`,
    alternates: { canonical },
    openGraph: image ? { ...baseOpenGraph, images: [{ url: image.url, alt: category.title }] } : undefined,
  }
}

const parentIdOf = (category: Category): number | null => {
  const parent = category.parent
  if (parent && typeof parent === 'object') return parent.id
  return typeof parent === 'number' ? parent : null
}

export default async function CategoryPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params
  const data = await resolve(slug)
  if (!data) notFound()
  const { category, parent, children, canonical } = data
  // Aceeași categorie are o singură adresă: /catalog/părinte/copil (ca pe site-ul vechi).
  if (`/catalog/${slug.join('/')}` !== canonical) permanentRedirect(canonical)

  const isLumber = category.slug === 'cherestea'
  const [allItems, categories, settings, lumberCatalog] = await Promise.all([
    getCatalogItems(),
    getAllCategories(),
    getSiteSettings(),
    isLumber ? getLumberCatalog() : Promise.resolve([]),
  ])
  const phones = getPhones(settings)
  const counts = countByCategory(allItems, categories)

  const scope = new Set([category.id, ...children.map((child) => child.id)])
  const items = allItems.filter((item) => item.categoryId !== null && scope.has(item.categoryId))

  // Navigarea arată mereu familia: părintele („Toate”) și subcategoriile lui, cu cea curentă marcată.
  const family = parent ?? category
  const familyChildren = categories.filter((item) => parentIdOf(item) === family.id)
  const nav: CatalogNavLink[] | undefined = familyChildren.length
    ? [
        { title: 'Toate', href: categoryPath(family), count: counts.get(family.id) ?? 0, current: !parent },
        ...familyChildren.map((child) => ({
          title: child.title,
          href: categoryPath(child),
          count: counts.get(child.id) ?? 0,
          current: child.id === category.id,
        })),
      ]
    : undefined

  const breadcrumb = [
    { name: 'Acasă', path: '/' },
    { name: 'Catalog', path: '/catalog' },
    ...(parent ? [{ name: parent.title, path: categoryPath(parent) }] : []),
    { name: category.title, path: canonical },
  ]

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pt-6 pb-20 sm:px-6 lg:gap-8 lg:px-8">
      <JsonLd data={breadcrumbJsonLd(breadcrumb)} />
      <header className="flex flex-col gap-3">
        <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
          <Link href="/" className="hover:underline">
            Acasă
          </Link>
          <span aria-hidden="true">/</span>
          <Link href="/catalog" className="hover:underline">
            Catalog
          </Link>
          {parent && (
            <>
              <span aria-hidden="true">/</span>
              <Link href={categoryPath(parent)} className="hover:underline">
                {parent.title}
              </Link>
            </>
          )}
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-foreground" aria-current="page">
            {category.title}
          </span>
        </nav>
        <h1 className="display text-[clamp(2.25rem,4.6vw,4.25rem)]">{category.title}</h1>
        {category.description && <p className="max-w-[40em] text-lg text-[#4a453f]">{category.description}</p>}
      </header>

      {isLumber ? (
        <LumberFinder types={lumberCatalog} />
      ) : items.length > 0 ? (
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
