'use client'

import { Link, NavGroup, useConfig } from '@payloadcms/ui'
import {
  ClipboardList,
  ExternalLink,
  FileText,
  FolderTree,
  Image as ImageIcon,
  LayoutDashboard,
  type LucideIcon,
  Package,
  Paperclip,
  Settings,
  Tag,
  Truck,
  UserCog,
  Users,
} from 'lucide-react'
import { usePathname } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'

export type AdminNavGroup = {
  label: string
  isOpen?: boolean
  links: { slug: string; kind: 'collection' | 'global'; label: string }[]
}

/** Iconița fiecărei pagini din admin, după slug. Una nouă fără iconiță primește o foaie simplă. */
const ICONS: Record<string, LucideIcon> = {
  'quote-requests': ClipboardList,
  customers: Users,
  'quote-attachments': Paperclip,
  products: Package,
  categories: FolderTree,
  brands: Tag,
  suppliers: Truck,
  media: ImageIcon,
  users: UserCog,
  'site-settings': Settings,
}

const isCurrent = (pathname: string, href: string) =>
  pathname.startsWith(href) && ['/', undefined].includes(pathname[href.length])

function NavItem({
  href,
  label,
  Icon,
  active,
  badge,
  external,
}: {
  href: string
  label: string
  Icon: LucideIcon
  active: boolean
  badge?: number
  external?: boolean
}) {
  const content = (
    <>
      {active && <span className="nav__link-indicator" />}
      <Icon className="mateka-nav__icon" aria-hidden="true" strokeWidth={1.75} />
      <span className="nav__link-label">{label}</span>
      {badge ? (
        <span className="mateka-nav__badge" aria-label={`${badge} noi`}>
          {badge}
        </span>
      ) : null}
    </>
  )
  if (external) {
    return (
      <a href={href} target="_blank" rel="noopener" className="nav__link mateka-nav__link">
        {content}
      </a>
    )
  }
  return (
    <Link href={href} prefetch={false} aria-current={active ? 'page' : undefined} className="nav__link mateka-nav__link">
      {content}
    </Link>
  )
}

export function AdminNavLinks({ groups, counts }: { groups: AdminNavGroup[]; counts: Record<string, number> }) {
  const pathname = usePathname()
  const {
    config: {
      routes: { admin: adminRoute },
    },
  } = useConfig()
  const dashboardHref = formatAdminURL({ adminRoute, path: '' })

  return (
    <>
      <div className="mateka-nav__top">
        <NavItem href={dashboardHref} label="Panou" Icon={LayoutDashboard} active={pathname === dashboardHref} />
      </div>
      {groups.map((group) => (
        <NavGroup key={group.label} label={group.label} isOpen={group.isOpen}>
          {group.links.map((link) => {
            const href = formatAdminURL({
              adminRoute,
              path: link.kind === 'global' ? `/globals/${link.slug}` : `/collections/${link.slug}`,
            })
            return (
              <NavItem
                key={link.slug}
                href={href}
                label={link.label}
                Icon={ICONS[link.slug] ?? FileText}
                active={isCurrent(pathname, href)}
                badge={counts[link.slug]}
              />
            )
          })}
        </NavGroup>
      ))}
      <div className="mateka-nav__site">
        <NavItem href="/" label="Vezi site-ul" Icon={ExternalLink} active={false} external />
      </div>
    </>
  )
}
