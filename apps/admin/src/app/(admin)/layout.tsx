import { ROLE_PRESETS } from '@mateka/core/permissions'
import { menuBadges } from '@mateka/core/services/home'
import type { ReactNode } from 'react'

import { AppShell } from '@/components/shell/app-shell'
import { visibleModules } from '@/lib/modules'
import { requireActor, serviceContext } from '@/lib/session'

// Fiecare pagină se face la cerere: depinde de cine e în cont.
export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor()
  const badges = await menuBadges(await serviceContext())

  return (
    <AppShell
      user={{ name: actor.name, roleLabel: actor.isAdmin ? ROLE_PRESETS.admin.shortLabel : ROLE_PRESETS[actor.role].shortLabel }}
      visible={visibleModules(actor).map((module) => module.id)}
      badges={badges.ok ? badges.data : {}}
    >
      {children}
    </AppShell>
  )
}
