import Link from 'next/link'

import { cn } from '@/lib/utils'

/** „Categorii” și „Mărci”: două părți ale aceluiași modul („Categorii și mărci”). */
export const CatalogTabs = ({ current }: { current: 'categorii' | 'marci' }) => {
  const tab = (id: 'categorii' | 'marci', href: string, label: string) => (
    <Link
      href={href}
      aria-current={current === id ? 'page' : undefined}
      className={cn(
        'inline-flex min-h-11 items-center rounded-lg px-4 text-base font-semibold focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
        current === id ? 'bg-ink text-white' : 'text-text-2 hover:bg-accent',
      )}
    >
      {label}
    </Link>
  )
  return (
    <nav aria-label="Categorii și mărci" className="flex gap-1.5 self-start rounded-xl border border-line bg-white p-1.5">
      {tab('categorii', '/categorii', 'Categorii')}
      {tab('marci', '/categorii/marci', 'Mărci')}
    </nav>
  )
}
