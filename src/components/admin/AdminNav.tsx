import { NavHamburger, NavWrapper } from '@payloadcms/next/client'
import { getTranslation } from '@payloadcms/translations'
import { Logout } from '@payloadcms/ui'
import { EntityType, groupNavItems } from '@payloadcms/ui/shared'
import type { PayloadRequest, ServerProps } from 'payload'
import { PREFERENCE_KEYS } from 'payload/shared'

import { can } from '@/access'

import { AdminNavLinks, type AdminNavGroup } from './AdminNavLinks'

type Props = ServerProps & { req?: PayloadRequest }

/**
 * Bara din stânga a adminului: aceleași piese ca navigarea standard Payload (grupuri care se strâng,
 * meniul de pe telefon, ieșirea din cont), plus iconițe, „Panou” sus și numărul cererilor noi.
 */
export async function AdminNav({ payload, permissions, i18n, visibleEntities, user }: Props) {
  if (!payload?.config || !visibleEntities || !permissions) return null

  const groups = groupNavItems(
    [
      ...payload.config.collections
        .filter(({ slug }) => visibleEntities.collections.includes(slug))
        .map((collection) => ({ type: EntityType.collection as const, entity: collection })),
      ...payload.config.globals
        .filter(({ slug }) => visibleEntities.globals.includes(slug))
        .map((global) => ({ type: EntityType.global as const, entity: global })),
    ],
    permissions,
    i18n,
  )

  const [newRequests, preferences] = await Promise.all([
    // Numărul cererilor noi apare doar la cine vede cererile.
    can(user, 'cereri', 'read')
      ? payload.count({ collection: 'quote-requests', where: { status: { equals: 'new' } } }).then((result) => result.totalDocs)
      : Promise.resolve(0),
    // Ce grupuri a strâns utilizatorul (Payload le ține în preferințele lui).
    user
      ? payload
          .find({
            collection: 'payload-preferences',
            depth: 0,
            limit: 1,
            pagination: false,
            where: {
              and: [
                { key: { equals: PREFERENCE_KEYS.NAV } },
                { 'user.relationTo': { equals: 'users' } },
                { 'user.value': { equals: user.id } },
              ],
            },
          })
          .then((result) => result.docs[0]?.value as { groups?: Record<string, { open?: boolean }> } | undefined)
      : Promise.resolve(undefined),
  ])

  // Doar text simplu spre browser: etichetele traduse și tipul fiecărei pagini.
  const navGroups: AdminNavGroup[] = groups.map((group) => ({
    label: group.label,
    isOpen: preferences?.groups?.[group.label]?.open,
    links: group.entities.map((entity) => ({
      slug: entity.slug,
      kind: entity.type === EntityType.global ? 'global' : 'collection',
      label: getTranslation(entity.label, i18n),
    })),
  }))

  return (
    <NavWrapper baseClass="nav">
      <nav className="nav__wrap">
        <AdminNavLinks groups={navGroups} counts={{ 'quote-requests': newRequests }} />
        <div className="nav__controls">
          <Logout />
        </div>
      </nav>
      <div className="nav__header">
        <div className="nav__header-content">
          <NavHamburger baseClass="nav" />
        </div>
      </div>
    </NavWrapper>
  )
}
