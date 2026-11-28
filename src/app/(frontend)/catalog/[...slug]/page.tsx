import { ArrowRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'

import { ProductCard } from '@/components/catalog/ProductCard'
import { Button } from '@/components/ui/button'
import { categoryPath, getCategoryBySlug, getProductsInCategories, productPath } from '@/lib/catalog'
import { telHref } from '@/lib/contact'
import { formatDecimal } from '@/lib/lumber'
import { getLumberCatalog } from '@/lib/lumber-catalog'
import { getPhones, getSiteSettings } from '@/lib/site'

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
  const { category, canonical } = data
  return {
    title: category.seo?.metaTitle || `${category.title} în Tulcea`,
    description:
      category.seo?.metaDescription ||
      category.description ||
      `${category.title} la depozitul Mateka Pro Distribution din Tulcea. Cere ofertă online sau sună-ne.`,
    alternates: { canonical },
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
  const [products, settings, lumberCatalog] = await Promise.all([
    isLumber ? Promise.resolve([]) : getProductsInCategories([category.id, ...children.map((child) => child.id)]),
    getSiteSettings(),
    isLumber ? getLumberCatalog() : Promise.resolve([]),
  ])
  const phones = getPhones(settings)

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 pt-6 pb-20 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-3.5">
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
        <h1 className="display text-[clamp(2.6rem,4.6vw,4.25rem)]">{category.title}</h1>
        {category.description && <p className="max-w-[40em] text-lg text-[#4a453f]">{category.description}</p>}
      </div>

      {children.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {children.map((child) => (
            <li key={child.id}>
              <Link
                href={categoryPath(child)}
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
              Cheresteaua se vinde la bucată, cu preț pe m³ în funcție de cantitate. Alege dimensiunile în cererea de
              ofertă și îți trimitem prețul.
            </p>
            <Button asChild size="lg">
              <Link href="/oferta">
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
                  <li key={section.productId} className="border-b border-[#ece8e0] last:border-b-0">
                    <Link
                      href={productPath({ slug: section.slug })}
                      className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-5 py-3.5 hover:bg-paper"
                    >
                      <span className="font-semibold tabular-nums">
                        {group.label} {section.label}
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        Lungimi: {section.lengthsM.map((length) => `${formatDecimal(length)} m`).join(', ')}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : products.length > 0 ? (
        <section aria-label={`Produse din ${category.title}`} className="flex flex-col gap-4">
          <p className="text-muted-foreground">
            {products.length === 1 ? '1 produs' : `${products.length} produse`}. Prețul îl primești pe cerere, pentru
            cantitatea ta.
          </p>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(260px,100%),1fr))] gap-4">
            {products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </ul>
        </section>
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
