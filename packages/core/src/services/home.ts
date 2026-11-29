/**
 * Ce arată meniul și pagina Acasă: numerele de lângă module (cererile „De sunat”).
 * Fiecare număr apare doar dacă omul are voie să vadă modulul.
 */
import { quoteRequests } from '@mateka/db/schema'
import { count, eq } from 'drizzle-orm'

import { ok, requirePermission, type Result, type ServiceContext } from './context'

export type MenuBadges = {
  /** Cereri de pe site sau de la telefon la care încă nu a sunat nimeni. */
  cereri?: number
}

export const menuBadges = async (ctx: ServiceContext): Promise<Result<MenuBadges>> => {
  const allowed = requirePermission(ctx, 'cereri', 'read')
  // Fără dreptul de a vedea cererile, meniul nu are număr: nu e o eroare.
  if (!allowed.ok) return ok({})
  const [row] = await ctx.db.select({ value: count() }).from(quoteRequests).where(eq(quoteRequests.stage, 'sunat'))
  return ok({ cereri: row?.value ?? 0 })
}
