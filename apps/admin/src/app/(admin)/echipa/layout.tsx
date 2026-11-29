/**
 * Echipa: lista colegilor în stânga, colegul ales (sau „Adaugă un coleg”) în dreapta, ca în ecranele
 * aprobate. Doar pentru administratori: altcuiva adresa îi răspunde 404 (și serviciile `forbidden`).
 * Pe telefon și tabletă, lista e pagina `/echipa`; colegul ales ocupă tot ecranul (lista și cardul stau
 * alături doar de la lățimea unui laptop, ca tabelul cu bife să aibă loc).
 */
import { formatAgo } from '@mateka/core/format'
import { isAdmin } from '@mateka/core/permissions'
import { listTeam } from '@mateka/core/services/team'
import { Plus } from 'lucide-react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'

import { PageHeader } from '@/components/shell/page-header'
import { Button } from '@/components/ui/button'
import { requireActor, serviceContext } from '@/lib/session'

import { TeamList, type TeamListRow } from './team-list'

export default async function TeamLayout({ children }: { children: ReactNode }) {
  const actor = await requireActor()
  if (!isAdmin(actor)) notFound()

  const ctx = await serviceContext()
  const result = await listTeam(ctx)
  if (!result.ok) notFound()
  const { items, total, limit } = result.data

  const rows: TeamListRow[] = items.map((member) => ({
    id: member.id,
    name: member.name,
    email: member.email,
    role: member.role,
    isAdmin: member.isAdmin,
    active: member.active,
    hasPassword: member.hasPassword,
    isSelf: member.isSelf,
    lastSeen: member.lastSeenAt ? formatAgo(member.lastSeenAt, ctx.now) : null,
  }))

  return (
    <>
      <PageHeader
        title="Echipa"
        description="Cine intră în admin și ce poate face fiecare."
        actions={
          <Button asChild>
            <Link href="/echipa/nou">
              <Plus aria-hidden />
              Adaugă un coleg
            </Link>
          </Button>
        }
      />
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <TeamList rows={rows} truncatedAt={total > rows.length ? limit : null} />
        <div className="min-w-0 flex-[3_1_0%]">{children}</div>
      </div>
    </>
  )
}
