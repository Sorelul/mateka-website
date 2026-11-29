import { isAdmin } from '@mateka/core/permissions'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { requireActor } from '@/lib/session'

import { NewMemberForm } from './new-member-form'

export const metadata: Metadata = { title: 'Coleg nou · Echipa' }

export default async function NewTeamMemberPage() {
  const actor = await requireActor()
  if (!isAdmin(actor)) notFound()
  // Fără cheia Resend, linkul nu pleacă pe email: butonul spune „fă linkul”, iar linkul apare pe ecran.
  return <NewMemberForm emailConfigured={Boolean(process.env.RESEND_API_KEY)} />
}
