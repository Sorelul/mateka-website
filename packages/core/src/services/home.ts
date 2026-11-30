/**
 * Ce arată meniul și pagina Acasă: numerele de lângă module (cererile „De sunat”) și „De făcut azi”
 * (câte cereri are fiecare listă de lucru, ce e sub stocul minim, actele mașinilor care expiră).
 * Fiecare parte apare doar dacă omul are voie să vadă modulul ei.
 */
import { quoteRequests } from '@mateka/db/schema'
import { count, eq } from 'drizzle-orm'

import { unsentEmails, type UnsentEmails } from '../outbox'
import { isActive, isAdmin } from '../permissions'
import { ok, requirePermission, type Result, type ServiceContext } from './context'
import { fleetTodo, type FleetTodo } from './fleet-home'
import { countRequestLists, WAITING_TOO_LONG_DAYS } from './requests'
import { stockTodo, type StockTodo } from './stock-home'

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

/** „De făcut azi”, din listele de lucru ale cererilor. */
export type RequestTodo = {
  /** De sunat: au cerut o ofertă și încă nu i-a sunat nimeni. */
  toCall: number
  /** Am vorbit, de trimis oferta. */
  toSendOffer: number
  /** Oferte trimise, care așteaptă răspuns. */
  waiting: number
  /** Dintre ele, cele trimise de cel puțin `waitingTooLongDays` zile: de sunat din nou. */
  waitingTooLong: number
  waitingTooLongDays: number
  /** Fără client sau legate nesigur de un client. */
  toCheck: number
}

export type HomeTodo = {
  /** Null fără „Vede” la Cereri (pagina nu arată partea cu cererile). */
  requests: RequestTodo | null
  /**
   * Emailurile care n-au plecat de peste o jumătate de oră (anunțuri de cereri noi, confirmări), și dacă
   * motivul e cheia Resend lipsă. Doar pentru administrator (ceilalți primesc null): el poate verifica.
   */
  unsentEmails: UnsentEmails | null
  /** Ce e sub stocul minim; null fără „Vede” la Stoc. */
  stock: StockTodo | null
  /** Actele de mașini expirate sau care expiră curând; null fără „Vede” la Mașini. */
  fleet: FleetTodo | null
}

export const homeTodo = async (ctx: ServiceContext): Promise<Result<HomeTodo>> => {
  const unsent = ctx.actor && isActive(ctx.actor) && isAdmin(ctx.actor) ? await unsentEmails(ctx.db, ctx.now) : null
  const [stock, fleet] = await Promise.all([stockTodo(ctx), fleetTodo(ctx)])
  const allowed = requirePermission(ctx, 'cereri', 'read')
  if (!allowed.ok) return ok({ requests: null, unsentEmails: unsent, stock, fleet })
  const counts = await countRequestLists(ctx.db, { now: ctx.now })
  return ok({
    unsentEmails: unsent,
    stock,
    fleet,
    requests: {
      toCall: counts.sunat,
      toSendOffer: counts.oferta,
      waiting: counts.asteapta,
      waitingTooLong: counts.waitingTooLong,
      waitingTooLongDays: WAITING_TOO_LONG_DAYS,
      toCheck: counts.verificat,
    },
  })
}
