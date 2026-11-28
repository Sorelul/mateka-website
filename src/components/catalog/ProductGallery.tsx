'use client'

import { ImageOff } from 'lucide-react'
import Image from 'next/image'
import { useState } from 'react'

type GalleryImage = { id: number; url: string; alt: string; width?: number | null; height?: number | null }

export function ProductGallery({ images, title }: { images: GalleryImage[]; title: string }) {
  const [active, setActive] = useState(0)
  const current = images[active]

  if (!current) {
    return (
      <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 rounded-lg border border-line bg-white text-muted-foreground">
        <ImageOff className="size-8" strokeWidth={1.5} aria-hidden="true" />
        Imagine în curând
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-line bg-white">
        <Image
          key={current.id}
          src={current.url}
          alt={current.alt || title}
          fill
          priority={active === 0}
          sizes="(min-width: 1024px) 50vw, 100vw"
          className="object-contain"
        />
      </div>
      {images.length > 1 && (
        <ul className="grid grid-cols-5 gap-2 sm:grid-cols-6">
          {images.map((image, index) => (
            <li key={image.id}>
              <button
                type="button"
                onClick={() => setActive(index)}
                aria-label={`Imaginea ${index + 1} din ${images.length}`}
                aria-current={index === active}
                className="relative block aspect-square w-full overflow-hidden rounded-md border-2 border-transparent bg-white aria-[current=true]:border-ink"
              >
                <Image src={image.url} alt="" fill sizes="96px" className="object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
