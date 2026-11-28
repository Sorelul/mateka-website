import { ArrowRight } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { categoryPath, getAllCategories } from '@/lib/catalog'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'Catalog produse',
  description:
    'Cherestea, materiale de construcții, prefabricate din beton, pavaje, BCA, vopsele și finisaje la depozitul Mateka din Tulcea.',
  alternates: { canonical: '/catalog' },
}

export default async function CatalogPage() {
  const categories = await getAllCategories()
  const topLevel = categories.filter((category) => !category.parent)
  const childrenOf = (id: number) =>
    categories.filter((category) => typeof category.parent === 'object' && category.parent?.id === id)

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-8 px-4 pt-6 pb-20 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-3.5">
        <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
          <Link href="/" className="hover:underline">
            Acasă
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-foreground" aria-current="page">
            Catalog
          </span>
        </nav>
        <h1 className="display text-[clamp(2.6rem,4.6vw,4.25rem)]">Catalog produse</h1>
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(320px,100%),1fr))] gap-4">
        {topLevel.map((category) => {
          const children = childrenOf(category.id)
          return (
            <li key={category.id} className="flex flex-col gap-4 rounded-lg border border-line bg-white p-6">
              <Link href={categoryPath(category)} className="group flex items-center justify-between gap-4">
                <h2 className="display text-3xl group-hover:underline">{category.title}</h2>
                <ArrowRight className="size-6 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" />
              </Link>
              {children.length > 0 && (
                <ul className="flex flex-col">
                  {children.map((child) => (
                    <li key={child.id} className="border-t border-[#ece8e0]">
                      <Link href={categoryPath(child)} className="block py-2.5 hover:underline">
                        {child.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
