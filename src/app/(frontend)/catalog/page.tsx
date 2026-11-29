import { ArrowRight, ImageOff } from 'lucide-react'
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'

import { CatalogBrowserFromUrl } from '@/components/catalog/CatalogBrowserFromUrl'
import { JsonLd } from '@/components/site/JsonLd'
import { asMedia, categoryPath, getAllCategories } from '@/lib/catalog'
import { countByCategory, getCatalogItems } from '@/lib/catalog-items'
import { countLabel } from '@/lib/lumber'
import { getPhones, getSiteSettings } from '@/lib/site'
import { breadcrumbJsonLd } from '@/lib/structured-data'
import type { Category } from '@/payload-types'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'Catalog produse',
  description:
    'Cherestea, materiale de construcții, prefabricate din beton, pavaje, BCA, vopsele și finisaje la depozitul Mateka din Tulcea.',
  alternates: { canonical: '/catalog' },
}

const parentIdOf = (category: Category): number | null => {
  const parent = category.parent
  if (parent && typeof parent === 'object') return parent.id
  return typeof parent === 'number' ? parent : null
}

/** Câte subcategorii apar pe card; restul se văd pe pagina categoriei. */
const VISIBLE_CHILDREN = 5

export default async function CatalogPage() {
  const [categories, items, settings] = await Promise.all([getAllCategories(), getCatalogItems(), getSiteSettings()])
  const counts = countByCategory(items, categories)
  const topLevel = categories.filter((category) => parentIdOf(category) === null)
  const childrenOf = (id: number) => categories.filter((category) => parentIdOf(category) === id)

  /** Imaginea cardului: cea a categoriei, altfel prima poză de produs din ea sau din subcategorii. */
  const imageOf = (category: Category) => {
    const own = asMedia(category.image)
    if (own?.url) return { url: own.url, alt: own.alt || category.title }
    const scope = new Set([category.id, ...childrenOf(category.id).map((child) => child.id)])
    const product = items.find((item) => item.image && item.categoryId !== null && scope.has(item.categoryId))
    return product?.image ?? null
  }

  const categoryCards = (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {topLevel.map((category, index) => {
        const children = childrenOf(category.id)
        const count = counts.get(category.id) ?? 0
        const image = imageOf(category)
        const extra = children.length - VISIBLE_CHILDREN
        return (
          <li
            key={category.id}
            className="group relative flex flex-col overflow-hidden rounded-lg border border-line bg-white transition-colors duration-200 hover:border-ink"
          >
            <div className="relative aspect-[16/9] border-b border-[#ece8e0] bg-white">
              {image ? (
                <Image
                  src={image.url}
                  alt=""
                  fill
                  priority={index < 3}
                  sizes="(min-width: 1280px) 380px, (min-width: 640px) 45vw, 100vw"
                  className="object-contain p-5 transition-transform duration-300 ease-out group-hover:scale-[1.03]"
                />
              ) : (
                <span className="flex h-full items-center justify-center text-muted-foreground">
                  <ImageOff className="size-7" strokeWidth={1.5} aria-hidden="true" />
                </span>
              )}
            </div>
            <div className="flex flex-1 flex-col gap-3 p-5">
              <div className="flex items-baseline justify-between gap-4">
                <h2 className="display text-[2rem] leading-none">
                  <Link
                    href={categoryPath(category)}
                    className="underline-offset-4 after:absolute after:inset-0 group-hover:underline"
                  >
                    {category.title}
                  </Link>
                </h2>
                <ArrowRight
                  className="size-6 shrink-0 transition-transform duration-200 group-hover:translate-x-1"
                  aria-hidden="true"
                />
              </div>
              <p className="text-[15px] text-muted-foreground">
                {count > 0
                  ? category.slug === 'cherestea'
                    ? `${countLabel(count, 'dimensiune', 'dimensiuni')}, la bucată`
                    : countLabel(count, 'produs', 'produse')
                  : 'Catalog în lucru: întreabă-ne'}
              </p>
              {children.length > 0 && (
                <ul className="relative z-10 flex flex-wrap gap-x-1 gap-y-1.5 pt-1">
                  {children.slice(0, VISIBLE_CHILDREN).map((child) => (
                    <li key={child.id}>
                      <Link
                        href={categoryPath(child)}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-paper px-3 text-sm hover:bg-ink hover:text-white"
                      >
                        {child.title}
                        <span className="tabular-nums opacity-70">{counts.get(child.id) ?? 0}</span>
                      </Link>
                    </li>
                  ))}
                  {extra > 0 && (
                    <li className="inline-flex h-8 items-center px-2 text-sm text-muted-foreground">
                      și încă {extra}
                    </li>
                  )}
                </ul>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 pt-6 pb-20 sm:px-6 lg:gap-8 lg:px-8">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: 'Acasă', path: '/' },
          { name: 'Catalog', path: '/catalog' },
        ])}
      />
      <header className="flex flex-col gap-3">
        <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
          <Link href="/" className="hover:underline">
            Acasă
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-foreground" aria-current="page">
            Catalog
          </span>
        </nav>
        <h1 className="display text-[clamp(2.25rem,4.6vw,4.25rem)]">Catalog produse</h1>
        <p className="max-w-[40em] text-lg text-[#4a453f]">
          {countLabel(items.length, 'produs', 'produse')} în depozitul din Tulcea. Caută după nume, tip sau dimensiune,
          sau alege o categorie.
        </p>
      </header>

      <CatalogBrowserFromUrl
        items={items}
        scopeLabel="tot catalogul"
        showCategory
        phone={getPhones(settings)[0] ?? null}
        idleContent={categoryCards}
      />
    </div>
  )
}
