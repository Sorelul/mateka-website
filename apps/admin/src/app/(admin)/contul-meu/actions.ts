'use server'

/** Înveliș subțire peste „Contul meu” din @mateka/core: colegul e cel din sesiune, recitit acum din bază. */
import { updateMyName } from '@mateka/core/services/account'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

export async function updateMyNameAction(input: unknown) {
  const result = await updateMyName(await serviceContext(), input)
  // Numele apare și în meniu, deci se reface tot adminul.
  if (result.ok) revalidatePath('/', 'layout')
  return result
}
