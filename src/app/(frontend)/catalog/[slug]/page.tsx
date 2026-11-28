import { ArrowRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { Button } from '@/components/ui/button'
import { telHref } from '@/lib/contact'
import { formatDecimal } from '@/lib/lumber'
import { getLumberCatalog } from '@/lib/lumber-catalog'
import { getPayloadClient } from '@/lib/payload'
import { getPhones, getSiteSettings } from '@/lib/site'
import type { Category, Product } from '@/payload-types'

export const revalidate = 3600

type Params = { slug: string }

// Paginile de categorie se generează la prima vizită și apoi stau în cache (ISR).
export async function generateStaticParams(): Promise<Params[]> {
  return []
}

const getCategory = cache(async (slug: string) => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'categories',
    where: { slug: { equals: slug } },
    depth: 1,
    limit: 1,
  })
  const category = docs[0]
  if (!category) return null
  const { docs: children } = await payload.find({
    collection: 'categories',
    where: { parent: { equals: category.id } },
    sort: 'order',
    depth: 0,
    limit: 100,
  })
  return { category, children }
})

const AVAILABILITY_LABEL: Record<Product['availability'], string> = {
  in_stock: 'În stoc',
  on_order: 'La comandă',
  on_request: 'La cerere',
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { slug } = await params
  const data = await getCategory(slug)
  if (!data) return {}
  const { category } = data
  return {
    title: category.seo?.metaTitle || `${category.title} în Tulcea`,
    description:
      category.seo?.metaDescription ||
      category.description ||
      `${category.title} la depozitul Mateka Pro Distribution din Tulcea. Cere ofertă online sau sună-ne.`,
    alternates: { canonical: `/catalog/${category.slug}` },
  }
}

export default async function CategoryPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params
  const data = await getCategory(slug)
  if (!data) notFound()
  const { category, children } = data
  const parent = typeof category.parent === 'object' ? (category.parent as Category | null) : null

  const payload = await getPayloadClient()
  const categoryIds = [category.id, ...children.map((child) => child.id)]
  const [{ docs: products }, settings] = await Promise.all([
    payload.find({
      collection: 'products',
      where: { category: { in: categoryIds } },
      sort: 'title',
      depth: 0,
      limit: 200,
      overrideAccess: false,
    }),
    getSiteSettings(),
  ])
  const phones = getPhones(settings)
  const isLumber = category.slug === 'cherestea'
  const lumberCatalog = isLumber ? await getLumberCatalog() : []

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 pt-6 pb-20 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-3.5">
        <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
          <Link href="/" className="hover:underline">
            Acasă
          </Link>
          {parent && (
            <>
              <span aria-hidden="true">/</span>
              <Link href={`/catalog/${parent.slug}`} className="hover:underline">
                {parent.title}
              </Link>
            </>
          )}
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-foreground" aria-current="page">
            {category.title}
          </span>
        </nav>
        <h1 className="display text-[clamp(2.6rem,4.6vw,4.25rem)]">{category.title}</h1>
        {category.description && <p className="max-w-[40em] text-lg text-[#4a453f]">{category.description}</p>}
      </div>

      {children.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {children.map((child) => (
            <li key={child.id}>
              <Link
                href={`/catalog/${child.slug}`}
                className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-line bg-white px-4 font-medium hover:border-ink"
              >
                {child.title}
              </Link>
            </li>
          ))}
        </ul>
      )}

      {isLumber ? (
        <section className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg bg-ink p-6 text-paper">
            <p className="max-w-[38em]">
              Cheresteaua se vinde la bucată, cu preț pe m³ în funcție de cantitate. Alege dimensiunile în listă și
              îți trimitem oferta.
            </p>
            <Button asChild size="lg">
              <Link href="/cherestea/lista">
                Fă lista de cherestea
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          </div>
          {lumberCatalog.map((group) => (
            <div key={group.type} className="overflow-hidden rounded-lg border border-line bg-white">
              <h2 className="display border-b border-line px-5 py-4 text-3xl">{group.label}</h2>
              <ul>
                {group.sections.map((section) => (
                  <li
                    key={section.productId}
                    className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 border-b border-[#ece8e0] px-5 py-3.5 last:border-b-0"
                  >
                    <span className="font-semibold tabular-nums">{section.label}</span>
                    <span className="text-muted-foreground tabular-nums">
                      Lungimi: {section.lengthsM.map((length) => `${formatDecimal(length)} m`).join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : products.length > 0 ? (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(240px,100%),1fr))] gap-4">
          {products.map((product) => (
            <li key={product.id} className="flex flex-col gap-2 rounded-lg border border-line bg-white p-5">
              <h2 className="text-lg font-bold">{product.title}</h2>
              {product.shortDescription && <p className="text-muted-foreground">{product.shortDescription}</p>}
              <p className="mt-auto pt-2 text-sm font-semibold">
                {AVAILABILITY_LABEL[product.availability]}
                {product.availability === 'on_order' && product.leadTimeDays ? ` · ${product.leadTimeDays} zile` : ''}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <section className="flex flex-col items-start gap-4 rounded-lg border border-line bg-white p-6 sm:p-10">
          <h2 className="text-2xl font-bold">Catalogul online pentru {category.title.toLowerCase()} e în lucru</h2>
          <p className="max-w-[40em] text-muted-foreground">
            Spune-ne ce cauți: îți spunem dacă îl avem în depozit sau dacă îl putem aduce de la furnizori, și cu ce
            preț.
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
