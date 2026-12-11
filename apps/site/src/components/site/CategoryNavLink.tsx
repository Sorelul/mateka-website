'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useRef, type ReactNode } from 'react'

/** Legătura din bara de categorii; cea în care ești (sau într-o subcategorie a ei) e subliniată. */
export function CategoryNavLink({ href, children }: { href: string; children: ReactNode }) {
  const pathname = usePathname()
  const current = pathname === href || pathname.startsWith(`${href}/`)
  const ref = useRef<HTMLAnchorElement>(null)

  // Pe telefon bara se derulează în lateral: categoria curentă vine la mijloc. Doar bara se mișcă, nu pagina.
  useEffect(() => {
    const link = ref.current
    const strip = link?.closest('ul')
    if (!current || !link || !strip || strip.scrollWidth <= strip.clientWidth) return
    strip.scrollLeft = link.offsetLeft - (strip.clientWidth - link.offsetWidth) / 2
  }, [current])

  return (
    <Link
      ref={ref}
      href={href}
      aria-current={current ? 'page' : undefined}
      className={
        current
          ? 'block border-b-[3px] border-ink px-3.5 py-3 font-semibold'
          : 'block border-b-[3px] border-transparent px-3.5 py-3 font-medium hover:border-ink'
      }
    >
      {children}
    </Link>
  )
}
