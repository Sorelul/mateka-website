'use client'

/**
 * Lista colegilor (stânga). Colegul deschis e marcat; pe telefon și tabletă, lista se vede doar pe `/echipa`
 * (când e deschis un coleg, ecranul e al lui).
 */
import { roleLabel, type TeamRole } from '@mateka/core/forms/team'
import Link from 'next/link'
import { usePathname } from 'next/navigation'

import { cn } from '@/lib/utils'

export type TeamListRow = {
  id: string
  name: string
  email: string
  role: TeamRole
  isAdmin: boolean
  active: boolean
  hasPassword: boolean
  isSelf: boolean
  /** „acum 5 minute”, deja scris pe server; null = n-a intrat încă. */
  lastSeen: string | null
}

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const Chip = ({ children, tone }: { children: string; tone: 'muted' | 'warn' }) => (
  <span
    className={cn(
      'rounded-full px-2 py-0.5 text-[13px] font-semibold',
      tone === 'warn' ? 'bg-destructive-soft text-destructive' : 'bg-paper text-text-2',
    )}
  >
    {children}
  </span>
)

export const TeamList = ({ rows, truncatedAt }: { rows: TeamListRow[]; truncatedAt: number | null }) => {
  const pathname = usePathname()
  const segment = pathname.split('/')[2]
  const openId = segment ? safeDecode(segment) : null

  return (
    <nav aria-label="Colegii" className={cn('flex-[1_1_0%] flex-col gap-2 lg:max-w-[320px] lg:min-w-[240px]', openId ? 'hidden lg:flex' : 'flex')}>
      {truncatedAt ? <p className="text-[15px] text-text-2">Se văd primii {truncatedAt} colegi, în ordinea numelui.</p> : null}
      <ul className="flex flex-col gap-2">
        {rows.map((row) => {
          const open = row.id === openId
          return (
            <li key={row.id}>
              <Link
                href={`/echipa/${encodeURIComponent(row.id)}`}
                aria-current={open ? 'page' : undefined}
                className={cn(
                  'flex min-h-16 items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
                  open ? 'border-2 border-ink bg-white' : 'border border-line-strong hover:bg-white',
                  !row.active && 'opacity-80',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'inline-flex size-10 shrink-0 items-center justify-center rounded-full font-bold text-white',
                    row.active ? 'bg-ink' : 'bg-muted-foreground',
                  )}
                >
                  {row.name.trim().charAt(0).toUpperCase() || '?'}
                </span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-[17px] font-semibold">{row.name}</span>
                    {row.isSelf ? <Chip tone="muted">Tu</Chip> : null}
                  </span>
                  <span className="truncate text-sm text-muted-foreground">{row.email}</span>
                  <span className="text-sm text-text-2">
                    {roleLabel(row)}
                    {row.active ? ` · ${row.lastSeen ? `a intrat ${row.lastSeen}` : 'n-a intrat încă'}` : ''}
                  </span>
                  {!row.active || !row.hasPassword ? (
                    <span className="mt-1 flex flex-wrap gap-1.5">
                      {!row.active ? <Chip tone="warn">Nu poate intra</Chip> : null}
                      {row.active && !row.hasPassword ? <Chip tone="muted">Fără parolă încă</Chip> : null}
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
