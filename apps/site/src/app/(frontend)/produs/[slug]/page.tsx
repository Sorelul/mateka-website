import { ArrowRight, Phone } from 'lucide-react'
import type { Metadata } from 'next'
import Image from 'next/image'
import Link from 'next/link'
import { notFound, permanentRedirect } from 'next/navigation'

import { ProductCard } from '@/components/catalog/ProductCard'
import { ProductGallery } from '@/components/catalog/ProductGallery'
import { AddToQuote } from '@/components/quote/AddToQuote'
import { JsonLd } from '@/components/site/JsonLd'
import { Button } from '@/components/ui/button'
import { getAllCategories, getCategoryBySlug, getProductBySlug, getProductRedirect, productPath } from '@/lib/catalog'
import { getCatalogItems } from '@/lib/catalog-items'
import { telHref } from '@/lib/contact'
import { formatDecimal, formatSection, lumberTypeLabel } from '@/lib/lumber'
import { availabilityText, formatPriceBani, imageSrc, PRICE_UNIT_LABEL } from '@/lib/product-display'
import { getPhones, getSiteSettings } from '@/lib/site'
import { baseOpenGraph, breadcrumbJsonLd, productJsonLd } from '@/lib/structured-data'

// Plasa de siguranță: cel mult 5 minute vechi, chiar dacă anunțul adminului a ajuns la alt proces (CACHE_SECONDS).
export const revalidate = 300

type Params = { slug: string }

export async function generateStaticParams(): Promise<Params[]> {
  return []
}

const plainText = (value: string | null | undefined, max = 160) => {
  if (!value) return undefined
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
}

export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const product = await getProductBySlug((await params).slug)
  if (!product) return {}
  const image = product.gallery[0]
  return {
    title: product.metaTitle || product.title,
    description:
      product.metaDescription ||
      plainText(product.shortDescription) ||
      `${product.title} la depozitul Mateka Pro Distribution din Tulcea. Cere ofertă online sau sună-ne.`,
    alternates: { canonical: productPath(product) },
    openGraph: image
      ? { ...baseOpenGraph, images: [{ url: imageSrc(image.id), alt: image.alt || product.title }] }
      : undefined,
  }
}

export default async function ProductPage({ params }: { params: Promise<Params> }) {
  const { slug } = await params
  const product = await getProductBySlug(slug)
  if (!product) {
    // Adrese de pe site-ul vechi (ex.: „rigla-10cm-x-10cm-x-6m” → „rigla-10-x-10-cm”).
    const replacement = await getProductRedirect(slug)
    if (replacement) permanentRedirect(productPath({ slug: replacement }))
    notFound()
  }

  const categories = await getAllCategories()
  const category = categories.find((item) => item.id === product.categoryId) ?? null
  const categoryData = category ? await getCategoryBySlug(category.slug) : null
  const brand = product.brand
  const settings = await getSiteSettings()
  const phones = getPhones(settings)
  // Doar la „Preț afișat”; la „Cere ofertă” prețul nici nu e citit din bază.
  const price = product.price
  const isLumber = product.kind === 'lumber'
  const lumber = product.lumber
  const lengths = [...(lumber?.lengthsM ?? [])].sort((a, b) => a - b)

  const gallery = product.gallery.map((image) => ({
    id: image.id,
    url: imageSrc(image.id),
    alt: image.alt || product.title,
    width: image.width,
    height: image.height,
  }))
  const extraImages = product.descriptionImages.map((image) => ({
    id: image.id,
    url: imageSrc(image.id),
    alt: image.alt || product.title,
  }))

  const related = category
    ? (await getCatalogItems()).filter((item) => item.categoryId === category.id && item.id !== product.id).slice(0, 4)
    : []

  const path = productPath(product)
  const breadcrumb = [
    { name: 'Acasă', path: '/' },
    { name: 'Catalog', path: '/catalog' },
    ...(categoryData?.parent ? [{ name: categoryData.parent.title, path: categoryData.parent.path }] : []),
    ...(categoryData ? [{ name: categoryData.category.title, path: categoryData.category.path }] : []),
    { name: product.title, path },
  ]

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-12 px-4 pt-6 pb-20 sm:px-6 lg:px-8">
      <JsonLd data={breadcrumbJsonLd(breadcrumb)} />
      <JsonLd
        data={productJsonLd({
          product,
          path,
          imageUrls: gallery.map((image) => image.url),
          categoryTitle: category?.title,
          description: plainText(product.shortDescription, 500),
        })}
      />
      <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
        <Link href="/" className="hover:underline">
          Acasă
        </Link>
        <span aria-hidden="true">/</span>
        <Link href="/catalog" className="hover:underline">
          Catalog
        </Link>
        {categoryData?.parent && (
          <>
            <span aria-hidden="true">/</span>
            <Link href={categoryData.parent.path} className="hover:underline">
              {categoryData.parent.title}
            </Link>
          </>
        )}
        {categoryData && (
          <>
            <span aria-hidden="true">/</span>
            <Link href={categoryData.category.path} className="hover:underline">
              {categoryData.category.title}
            </Link>
          </>
        )}
      </nav>

      <div className="flex flex-wrap gap-x-12 gap-y-8">
        <div className="min-w-0 flex-[1_1_440px]">
          <ProductGallery images={gallery} title={product.title} />
        </div>

        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-5">
          {brand && <p className="eyebrow text-muted-foreground">{brand.name}</p>}
          <h1 className="font-heading text-[clamp(2.2rem,3.6vw,3.25rem)] leading-[1.02] font-bold text-balance">
            {product.title}
          </h1>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border-[1.5px] border-ink px-3 py-1 text-sm font-semibold">
              <span
                aria-hidden="true"
                className={`size-2 rounded-full ${product.availability === 'in_stock' ? 'bg-success' : 'bg-primary'}`}
              />
              {availabilityText(product)}
            </span>
            {price ? (
              <span className="text-2xl font-bold tabular-nums">
                {price.note ? `${price.note} ` : ''}
                {formatPriceBani(price.bani)}
                {price.unit && (
                  <span className="text-base font-medium text-muted-foreground"> / {PRICE_UNIT_LABEL[price.unit]}</span>
                )}
              </span>
            ) : (
              <span className="text-muted-foreground">
                {isLumber ? 'Preț pe m³, în funcție de cantitate' : 'Preț la cerere, pentru cantitatea ta'}
              </span>
            )}
          </p>
          {product.shortDescription && (
            <p className="text-lg whitespace-pre-line text-[#4a453f]">{product.shortDescription}</p>
          )}

          {isLumber && lumber?.thicknessCm && lumber.widthCm ? (
            <div className="flex flex-col gap-4 rounded-lg border border-line bg-white p-5">
              <dl className="grid grid-cols-2 gap-4">
                <div>
                  <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Tip</dt>
                  <dd className="text-lg font-semibold">{lumberTypeLabel(lumber.type)}</dd>
                </div>
                <div>
                  <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Secțiune</dt>
                  <dd className="text-lg font-semibold tabular-nums">{formatSection(lumber.thicknessCm, lumber.widthCm)}</dd>
                </div>
                <div className="col-span-2">
                  <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                    Lungimi disponibile
                  </dt>
                  <dd className="text-lg font-semibold tabular-nums">
                    {lengths.map((length) => `${formatDecimal(length)} m`).join(' · ')}
                  </dd>
                </div>
              </dl>
              <Button asChild size="xl">
                <Link href={`/oferta?produs=${product.id}`}>
                  Adaugă în lista de cherestea
                  <ArrowRight aria-hidden="true" />
                </Link>
              </Button>
            </div>
          ) : (
            <AddToQuote
              productId={product.id}
              title={product.title}
              slug={product.slug}
              imageUrl={gallery[0]?.url}
              unitLabel={price?.unit ? PRICE_UNIT_LABEL[price.unit] : null}
            />
          )}

          {phones[0] && (
            <p className="flex flex-wrap items-center gap-2 text-[15px] text-muted-foreground">
              <Phone className="size-4" aria-hidden="true" />
              Ai întrebări despre produs? Sună la
              <a href={telHref(phones[0])} className="font-semibold text-foreground underline underline-offset-2">
                {phones[0]}
              </a>
            </p>
          )}
        </div>
      </div>

      {(product.descriptionHtml || extraImages.length > 0 || product.specs.length > 0) && (
        <section aria-labelledby="detalii" className="flex flex-col gap-6 border-t border-line pt-10">
          <h2 id="detalii" className="display text-4xl">
            Detalii
          </h2>
          {product.descriptionHtml && (
            // HTML curățat cu sanitizeProductHtml (la salvare și din nou la citire).
            <div
              className="product-description max-w-[48rem]"
              dangerouslySetInnerHTML={{ __html: product.descriptionHtml }}
            />
          )}
          {product.specs.length > 0 && (
            <dl className="grid max-w-[48rem] grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] border-t border-line">
              {product.specs.map((spec, index) => (
                <div key={`${index}-${spec.label}`} className="contents">
                  <dt className="border-b border-line py-3 pr-4 font-semibold">{spec.label}</dt>
                  <dd className="border-b border-line py-3">{spec.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {extraImages.length > 0 && (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(160px,100%),1fr))] gap-3">
              {extraImages.map((image) => (
                <li key={image.id} className="relative aspect-[4/3] overflow-hidden rounded-md border border-line bg-white">
                  <Image src={image.url} alt={image.alt} fill sizes="200px" className="object-contain" />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {related.length > 0 && (
        <section aria-labelledby="similare" className="flex flex-col gap-5 border-t border-line pt-10">
          <h2 id="similare" className="display text-4xl">
            Din aceeași categorie
          </h2>
          <ul className="grid grid-cols-1 border-t border-line sm:grid-cols-2 sm:gap-4 sm:border-t-0 lg:grid-cols-4">
            {related.map((item) => (
              <ProductCard key={item.id} item={item} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
