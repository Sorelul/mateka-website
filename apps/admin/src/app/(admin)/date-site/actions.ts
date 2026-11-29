'use server'

/**
 * Înveliș subțire peste serviciul „Date de pe site”: drepturile, versiunea și istoricul sunt acolo.
 * Anunțul către site se face după răspuns (`after`), ca un site care nu răspunde (până la 5 secunde)
 * să nu țină salvarea în loc. `revalidateSite` nu aruncă: dacă nu merge, intră în coada `outbox`.
 */
import { revalidateSite } from '@mateka/core/outbox'
import { ok } from '@mateka/core/services/context'
import { updateSiteSettings } from '@mateka/core/services/settings'
import { getDb } from '@mateka/db'
import { revalidatePath } from 'next/cache'
import { after } from 'next/server'

import { serviceContext } from '@/lib/session'

export async function updateSiteSettingsAction(input: unknown) {
  const result = await updateSiteSettings(await serviceContext(), input)
  if (!result.ok) return result
  const { version, changed, revalidate } = result.data
  if (revalidate) {
    after(async () => {
      await revalidateSite(getDb(), revalidate)
    })
  }
  if (changed) revalidatePath('/date-site')
  return ok({ version, changed })
}
