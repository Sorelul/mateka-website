import { ImageOff } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'

import { firstImage, productPath } from '@/lib/catalog'
import { availabilityText, formatPrice, PRICE_UNIT_LABEL, visiblePrice } from '@/lib/product-labels'
import type { Product } from '@/payload-types'

export function ProductCard({ product }: { product: Product }) {
  const image = firstImage(product)
  const price = visiblePrice(product)

  return (
    <li className="group relative flex flex-col overflow-hidden rounded-lg border border-line bg-white hover:border-ink">
      <div className="relative aspect-[4/3] bg-paper">
        {image?.url ? (
          <Image
            src={image.url}
            alt={image.alt}
            fill
            sizes="(min-width: 1280px) 300px, (min-width: 640px) 45vw, 100vw"
            className="object-cover"
          />
        ) : (
          <span className="flex h-full flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
            <ImageOff className="size-6" strokeWidth={1.5} aria-hidden="true" />
            Fără imagine
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-4">
        <h3 className="text-[17px] leading-snug font-bold">
          <Link href={productPath(product)} className="after:absolute after:inset-0 group-hover:underline">
            {product.title}
          </Link>
        </h3>
        <p className="mt-auto flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 pt-1 text-sm">
          <span className="font-semibold">{availabilityText(product)}</span>
          <span className="text-muted-foreground">
            {price !== null ? (
              <strong className="text-base text-foreground">
                {product.priceNote ? `${product.priceNote} ` : ''}
                {formatPrice(price)}
                {product.priceUnit ? ` / ${PRICE_UNIT_LABEL[product.priceUnit]}` : ''}
              </strong>
            ) : (
              'Preț la cerere'
            )}
          </span>
        </p>
      </div>
    </li>
  )
}
