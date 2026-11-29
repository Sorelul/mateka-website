'use client'

/**
 * Cadrul adminului: meniul din stânga (calculator, tabletă) sau bara de sus și meniul de jos (telefon).
 * Ce module apar vine de pe server (`visible`), după drepturile colegului recitite la cerere.
 */
import { Menu } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'

import { SignOutButton } from '@/components/shell/sign-out-button'
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from '@/components/ui/sheet'
import { ADMIN_MODULES, HOME, MODULE_GROUPS, type AdminModule } from '@/lib/modules'
import { cn } from '@/lib/utils'

export type ShellUser = { name: string; roleLabel: string }
export type ShellBadges = Partial<Record<string, number>>

type AppShellProps = {
  user: ShellUser
  /** Id-urile modulelor pe care colegul are voie să le vadă. */
  visible: string[]
  badges: ShellBadges
  children: ReactNode
}

const isActive = (pathname: string, href: string) =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`)

const Badge = ({ count, label }: { count: number; label: string }) => (
  <span
    aria-label={label}
    className="inline-flex h-6 min-w-6 items-center justify-center rounded-full bg-primary px-1.5 text-[13px] font-bold text-white"
  >
    {count}
  </span>
)

const badgeLabel = (moduleId: string, count: number) =>
  moduleId === 'cereri' ? `${count} de sunat` : String(count)

const NavLink = ({
  href,
  label,
  icon: Icon,
  active,
  badge,
  badgeText,
}: {
  href: string
  label: string
  icon: AdminModule['icon']
  active: boolean
  badge?: number
  badgeText?: string
}) => (
  <Link
    href={href}
    aria-current={active ? 'page' : undefined}
    className={cn(
      'flex min-h-11 items-center gap-3 rounded-[10px] px-3 text-base font-medium transition-colors focus-visible:ring-3 focus-visible:ring-primary/60 focus-visible:outline-none',
      active
        ? 'bg-sidebar-active text-sidebar-active-foreground'
        : 'text-sidebar-foreground hover:bg-white/8',
    )}
  >
    <Icon aria-hidden className="size-5 shrink-0" />
    <span className="flex-1">{label}</span>
    {badge ? <Badge count={badge} label={badgeText ?? String(badge)} /> : null}
  </Link>
)

const UserCard = ({ user, tone }: { user: ShellUser; tone: 'dark' | 'light' }) => (
  <div className="flex items-center gap-3">
    <span
      aria-hidden
      className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-primary font-bold text-white"
    >
      {user.name.trim().charAt(0).toUpperCase() || '?'}
    </span>
    <div className="flex min-w-0 flex-col">
      <span className="truncate font-semibold">{user.name}</span>
      <span className={cn('text-sm', tone === 'dark' ? 'text-sidebar-muted' : 'text-muted-foreground')}>
        {user.roleLabel}
      </span>
    </div>
  </div>
)

const Sidebar = ({ user, modules, badges, pathname }: { user: ShellUser; modules: AdminModule[]; badges: ShellBadges; pathname: string }) => (
  <nav
    aria-label="Meniul adminului"
    className="flex h-full w-full flex-col gap-6 overflow-y-auto bg-sidebar px-4 py-6 text-sidebar-foreground"
  >
    <Link href="/" className="flex items-baseline gap-2 rounded-lg px-3 focus-visible:ring-3 focus-visible:ring-primary/60 focus-visible:outline-none">
      <span className="font-display text-[30px] leading-none font-bold tracking-[0.06em] text-paper">MATEKA</span>
      <span className="text-[15px] text-sidebar-muted">admin</span>
    </Link>

    <div className="flex flex-col gap-1">
      <NavLink href={HOME.href} label={HOME.label} icon={HOME.icon} active={isActive(pathname, HOME.href)} />
    </div>

    {MODULE_GROUPS.map((group) => {
      const items = modules.filter((module) => module.group === group)
      if (items.length === 0) return null
      return (
        <div key={group} className="flex flex-col gap-1">
          <p className="mb-1 px-3 text-[13px] font-semibold tracking-[0.08em] text-sidebar-muted uppercase">{group}</p>
          {items.map((module) => (
            <NavLink
              key={module.id}
              href={module.href}
              label={module.label}
              icon={module.icon}
              active={isActive(pathname, module.href)}
              badge={badges[module.id]}
              badgeText={badgeLabel(module.id, badges[module.id] ?? 0)}
            />
          ))}
        </div>
      )
    })}

    <div className="mt-auto flex flex-col gap-3 border-t border-sidebar-border px-3 pt-4">
      <Link
        href="/contul-meu"
        aria-current={isActive(pathname, '/contul-meu') ? 'page' : undefined}
        className="-mx-2 flex flex-col gap-1 rounded-[10px] px-2 py-1.5 hover:bg-white/8 focus-visible:ring-3 focus-visible:ring-primary/60 focus-visible:outline-none"
      >
        <UserCard user={user} tone="dark" />
        <span className="pl-[52px] text-sm text-sidebar-muted underline underline-offset-4">Contul meu</span>
      </Link>
      <SignOutButton className="justify-start px-0 text-[15px] text-sidebar-foreground underline-offset-4 hover:bg-transparent hover:underline" />
    </div>
  </nav>
)

/** Pe telefon: trei module în bara de jos (întâi Cereri, Clienți, Produse), restul la „Mai mult”. */
const BottomNav = ({ user, modules, badges, pathname }: { user: ShellUser; modules: AdminModule[]; badges: ShellBadges; pathname: string }) => {
  const pinned = [...modules.filter((m) => m.phone), ...modules.filter((m) => !m.phone)].slice(0, 3)
  const rest = modules.filter((module) => !pinned.includes(module))
  const moreActive =
    isActive(pathname, HOME.href) ||
    isActive(pathname, '/contul-meu') ||
    rest.some((module) => isActive(pathname, module.href))
  const item = (active: boolean) =>
    cn(
      'flex min-h-[52px] flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-[13px] focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none',
      active ? 'font-bold text-primary' : 'font-semibold text-text-2',
    )

  return (
    <nav
      aria-label="Meniu"
      className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-white px-1 pt-1.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] md:hidden"
    >
      {pinned.map((module) => {
        const active = isActive(pathname, module.href)
        const count = badges[module.id]
        return (
          <Link key={module.id} href={module.href} aria-current={active ? 'page' : undefined} className={item(active)}>
            <span className="relative">
              <module.icon aria-hidden className="size-[22px]" />
              {count ? (
                <span className="absolute -top-1.5 -right-3 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-white">
                  {count}
                </span>
              ) : null}
            </span>
            {module.label}
            {count ? <span className="sr-only">, {badgeLabel(module.id, count)}</span> : null}
          </Link>
        )
      })}
      <Sheet>
        <SheetTrigger className={item(moreActive)}>
          <Menu aria-hidden className="size-[22px]" />
          Mai mult
        </SheetTrigger>
        <SheetContent>
          <SheetTitle>Meniu</SheetTitle>
          <SheetDescription className="sr-only">Restul părților din admin și ieșirea din cont.</SheetDescription>
          <div className="flex flex-col gap-1">
            {[{ id: 'acasa', ...HOME }, ...rest].map((entry) => {
              const active = isActive(pathname, entry.href)
              return (
                <Link
                  key={entry.id}
                  href={entry.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex min-h-12 items-center gap-3 rounded-[10px] px-3 text-base font-semibold',
                    active ? 'bg-paper text-ink' : 'text-text-2 hover:bg-accent',
                  )}
                >
                  <entry.icon aria-hidden className="size-5" />
                  {entry.label}
                </Link>
              )
            })}
          </div>
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <Link
              href="/contul-meu"
              aria-current={isActive(pathname, '/contul-meu') ? 'page' : undefined}
              className="-mx-2 flex flex-col gap-1 rounded-[10px] px-2 py-1.5 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              <UserCard user={user} tone="light" />
              <span className="pl-[52px] text-sm text-text-2 underline underline-offset-4">Contul meu</span>
            </Link>
            <SignOutButton variant="outline" />
          </div>
        </SheetContent>
      </Sheet>
    </nav>
  )
}

export const AppShell = ({ user, visible, badges, children }: AppShellProps) => {
  const pathname = usePathname()
  const modules = ADMIN_MODULES.filter((module) => visible.includes(module.id))

  return (
    <div className="min-h-dvh md:flex">
      <a
        href="#continut"
        className="sr-only z-50 rounded-lg bg-white px-4 py-3 font-semibold focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Sari la conținut
      </a>
      <aside className="sticky top-0 hidden h-dvh w-[248px] shrink-0 md:block">
        <Sidebar user={user} modules={modules} badges={badges} pathname={pathname} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center bg-sidebar px-4 py-3.5 text-paper md:hidden">
          <Link href="/" className="font-display text-2xl font-bold tracking-[0.06em]">
            MATEKA
          </Link>
        </header>
        <main id="continut" className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-5 pb-28 sm:px-6 md:px-10 md:py-8 md:pb-12">
          {children}
        </main>
      </div>
      <BottomNav user={user} modules={modules} badges={badges} pathname={pathname} />
    </div>
  )
}
