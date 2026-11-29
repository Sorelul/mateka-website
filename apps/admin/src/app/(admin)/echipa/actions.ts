'use server'

/**
 * Învelișuri subțiri peste serviciile Echipei din @mateka/core: colegul recitit acum din bază intră în
 * context, iar serviciul verifică dacă e administrator și scrie istoricul. Linkul de parolă îl face
 * Better Auth (`createPasswordLink`, bun 24 de ore); serviciul îl primește ca funcție.
 */
import { ok } from '@mateka/core/services/context'
import {
  createTeamMember,
  deleteTeamMember,
  sendTeamPasswordLink,
  setTeamMemberActive,
  updateTeamMember,
  type PasswordLinkMaker,
} from '@mateka/core/services/team'
import { revalidatePath } from 'next/cache'

import { createPasswordLink } from '@/lib/auth'
import { serviceContext } from '@/lib/session'

/** Linkul pleacă pe email (Resend); fără cheie, nu pleacă și se arată administratorului. */
const createLink: PasswordLinkMaker = (email) => createPasswordLink(email, { deliver: true })

const LINK_FAILED = 'Contul s-a făcut, dar linkul de parolă nu. Apasă „Trimite-i link să-și pună parola” din contul lui.'

export async function createTeamMemberAction(input: unknown) {
  const ctx = await serviceContext()
  const created = await createTeamMember(ctx, input)
  if (!created.ok) return created
  revalidatePath('/echipa', 'layout')

  // Contul e salvat; linkul se face după, cu conexiunea Better Auth. Dacă nu merge, contul rămâne.
  try {
    const link = await sendTeamPasswordLink(ctx, { id: created.data.id }, createLink)
    return ok({ id: created.data.id, link: link.ok ? link.data : null, linkError: link.ok ? null : link.error.message })
  } catch (error) {
    console.error('[echipa] Linkul de parolă n-a mers:', error instanceof Error ? error.message : error)
    return ok({ id: created.data.id, link: null, linkError: LINK_FAILED })
  }
}

export async function updateTeamMemberAction(input: unknown) {
  const result = await updateTeamMember(await serviceContext(), input)
  if (result.ok) revalidatePath('/echipa', 'layout')
  return result
}

export async function setTeamMemberActiveAction(input: unknown) {
  const result = await setTeamMemberActive(await serviceContext(), input)
  if (result.ok) revalidatePath('/echipa', 'layout')
  return result
}

export async function deleteTeamMemberAction(input: unknown) {
  const result = await deleteTeamMember(await serviceContext(), input)
  if (result.ok) revalidatePath('/echipa', 'layout')
  return result
}

export async function sendPasswordLinkAction(input: unknown) {
  try {
    return await sendTeamPasswordLink(await serviceContext(), input, createLink)
  } catch (error) {
    console.error('[echipa] Linkul de parolă n-a mers:', error instanceof Error ? error.message : error)
    return {
      ok: false as const,
      error: { code: 'conflict' as const, message: 'N-am putut face linkul. Încearcă din nou peste puțin timp.' },
    }
  }
}
