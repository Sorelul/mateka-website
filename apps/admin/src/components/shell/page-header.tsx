import { ArrowLeft } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

/** Capul paginii: titlul mare (Barlow Condensed), un rând despre ce e aici și butoanele principale. */
export const PageHeader = ({
  title,
  description,
  actions,
  back,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
  back?: { href: string; label: string }
}) => (
  <header className="flex flex-col gap-3">
    {back ? (
      <Link
        href={back.href}
        className="-ml-1 inline-flex min-h-11 w-fit items-center gap-2 rounded-lg px-1 text-base font-semibold text-text-2 hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        <ArrowLeft aria-hidden className="size-5" />
        {back.label}
      </Link>
    ) : null}
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="flex min-w-0 flex-col gap-1">
        <h1 className="font-display text-[34px] leading-[1.05] font-bold md:text-[44px]">{title}</h1>
        {description ? <div className="max-w-3xl text-base text-muted-foreground">{description}</div> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  </header>
)
