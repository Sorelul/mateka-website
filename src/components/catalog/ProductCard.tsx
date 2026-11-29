import { ImageOff } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'

import type { CatalogItem } from '@/lib/catalog-items'

import { QuickAdd } from './QuickAdd'

type Props = {
  item: CatalogItem
  /** Subcategoria sub nume: utilă pe paginile care amestecă tipuri (pavaj, BCA, cămine). */
  showCategory?: boolean
  /** Primele imagini din pagină se încarcă imediat (LCP). */
  priority?: boolean
}

/**
 * Un produs din listare. Pe telefon e un rând compact (poză mică în stânga), de la `sm` în sus
 * e card cu poza mare. Toată suprafața duce la produs; butonul de adăugare stă deasupra linkului.
 */
export function ProductCard({ item, showCategory = false, priority = false }: Props) {
  const meta = [showCategory ? item.categoryTitle : null, item.brand].filter(Boolean).join(' · ')

  return (
    // Focusul de la tastatură pe numele produsului se vede pe tot cardul, fiindcă tot cardul e link.
    <li className="group relative grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3.5 border-b border-line py-3.5 outline-offset-2 has-[.card-link:focus-visible]:outline-[3px] has-[.card-link:focus-visible]:outline-ring/60 sm:flex sm:flex-col sm:overflow-hidden sm:rounded-lg sm:border sm:bg-white sm:py-0 sm:transition-colors sm:duration-200 sm:hover:border-ink">
      <div className="relative aspect-square self-start overflow-hidden rounded-md border border-line bg-white sm:aspect-[4/3] sm:self-auto sm:rounded-none sm:border-0 sm:border-b sm:border-[#ece8e0]">
        {item.image ? (
          <Image
            src={item.image.url}
            alt={item.image.alt}
            fill
            priority={priority}
            sizes="(min-width: 1024px) 300px, (min-width: 640px) 45vw, 88px"
            className="object-contain p-1.5 transition-transform duration-300 ease-out sm:p-4 sm:group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full flex-col items-center justify-center gap-1.5 text-xs text-muted-foreground sm:text-sm">
            <ImageOff className="size-5 sm:size-6" strokeWidth={1.5} aria-hidden="true" />
            <span className="hidden sm:inline">Fără imagine</span>
          </span>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-1 sm:flex-1 sm:p-4">
        <h3 className="text-base leading-snug font-bold text-balance sm:text-[17px]">
          <Link
            href={`/produs/${item.slug}`}
            className="card-link underline-offset-[3px] after:absolute after:inset-0 group-hover:underline focus-visible:outline-none"
          >
            {item.title}
          </Link>
        </h3>
        {meta && <p className="text-sm text-muted-foreground">{meta}</p>}
        {item.lengthsText && <p className="text-sm text-muted-foreground tabular-nums">Lungimi: {item.lengthsText}</p>}
        {item.description && (
          <p className="hidden text-[15px] leading-normal text-[#4a453f] sm:line-clamp-2">{item.description}</p>
        )}
        {item.availability !== 'in_stock' && <p className="text-sm font-semibold text-primary">{item.availabilityText}</p>}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-2">
          {item.priceText ? (
            <strong className="text-[15px] tabular-nums">{item.priceText}</strong>
          ) : (
            <span className="text-sm text-muted-foreground">Preț la cerere</span>
          )}
          <QuickAdd item={item} />
        </div>
      </div>
    </li>
  )
}
