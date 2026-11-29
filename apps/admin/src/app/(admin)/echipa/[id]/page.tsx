import { formatAgo } from '@mateka/core/format'
import { isAdmin } from '@mateka/core/permissions'
import { getTeamMember } from '@mateka/core/services/team'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { requireActor, serviceContext } from '@/lib/session'

import { MemberCard } from '../member-card'

type Props = { params: Promise<{ id: string }> }

/** Id-ul din adresă; unul ciudat (`%zz`) nu dă eroare, ci „nu există”. */
const memberId = async (params: Props['params']): Promise<string> => {
  const raw = (await params).id
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const result = await getTeamMember(await serviceContext(), await memberId(params))
  return { title: result.ok ? `${result.data.name} · Echipa` : 'Echipa' }
}

export default async function TeamMemberPage({ params }: Props) {
  const actor = await requireActor()
  if (!isAdmin(actor)) notFound()

  const ctx = await serviceContext()
  const result = await getTeamMember(ctx, await memberId(params))
  if (!result.ok) notFound()
  const member = result.data

  return (
    <MemberCard
      // Alt coleg = card nou (fără starea celui de dinainte).
      key={member.id}
      emailConfigured={Boolean(process.env.RESEND_API_KEY)}
      member={{
        id: member.id,
        name: member.name,
        email: member.email,
        role: member.role,
        isAdmin: member.isAdmin,
        active: member.active,
        permissions: member.permissions,
        version: member.version,
        hasPassword: member.hasPassword,
        isSelf: member.isSelf,
        isLastActiveAdmin: member.isLastActiveAdmin,
        hasWork: member.hasWork,
        lastSeen: member.lastSeenAt ? formatAgo(member.lastSeenAt, ctx.now) : null,
      }}
    />
  )
}
