/**
 * Mașinile pe Acasă („De făcut azi”): actele care au expirat și cele care expiră în cel mult 30 de zile,
 * la mașinile în folosință, socotite pe ziua din București. O serie oprită („Nu se mai reînnoiește”) nu
 * apare. Fără „Vede” la Mașini, `null`: pagina nu arată partea cu mașinile.
 * Totul se face în Postgres (actul de acum al fiecărei serii, apoi doar cele cu termen apropiat), cu
 * numărătoarea separată și cel mult FLEET_TODO_LIMIT rânduri citite.
 */
import { vehicleDocuments, vehicles } from '@mateka/db/schema'
import { and, asc, count, desc, eq, isNull, lte, sql } from 'drizzle-orm'

import { documentTitle, vehicleLabel } from '../forms/fleet'
import { addDays, bucharestDay, paperDeadline, SOON_DAYS, type Day } from '../forms/fleet-dates'
import { requirePermission, type ServiceContext } from './context'

export type FleetTodoItem = {
  vehicleId: number
  /** „TL 12 ABC · Duba mare”. */
  vehicleLabel: string
  /** „ITP”, „Rovinietă”, „Verificare extinctor”. */
  paper: string
  /** Ultima zi în care e valabil, „AAAA-LL-ZZ” (pe ecran cu `formatDay`: „12.03.2027”). */
  validUntil: Day
  /** Zile până la termen: 0 = azi e ultima zi, negativ = a expirat. */
  days: number
  state: 'expired' | 'soon'
  /** „a expirat de 3 zile”, „expiră azi”, „încă 12 zile”. */
  text: string
  /** Pagina mașinii: `/masini/<id>`. */
  href: string
}

export type FleetTodo = {
  /** Toate actele de făcut (expirate + expiră curând), chiar dacă `items` are mai puține. */
  count: number
  expired: number
  soon: number
  /** Câte zile înainte intră un act la „expiră curând” (30). */
  soonDays: number
  /** Cele mai urgente primele (cel expirat de cel mai mult timp), cel mult `FLEET_TODO_LIMIT`. */
  items: FleetTodoItem[]
}

export const FLEET_TODO_LIMIT = 50

export const fleetTodo = async (ctx: ServiceContext): Promise<FleetTodo | null> => {
  if (!requirePermission(ctx, 'flota', 'read').ok) return null

  const today = bucharestDay(ctx.now)
  const cutoff = addDays(today, SOON_DAYS)

  // Actul de acum al fiecărei serii (mașină, fel, etichetă), doar la mașinile în folosință.
  const current = ctx.db
    .selectDistinctOn([vehicleDocuments.vehicleId, vehicleDocuments.kind, vehicleDocuments.labelKey], {
      documentId: vehicleDocuments.id,
      vehicleId: vehicleDocuments.vehicleId,
      kind: vehicleDocuments.kind,
      label: vehicleDocuments.label,
      validUntil: vehicleDocuments.validUntil,
      closedAt: vehicleDocuments.closedAt,
      plate: vehicles.plate,
      name: vehicles.name,
    })
    .from(vehicleDocuments)
    .innerJoin(vehicles, and(eq(vehicles.id, vehicleDocuments.vehicleId), isNull(vehicles.archivedAt)))
    .orderBy(
      vehicleDocuments.vehicleId,
      vehicleDocuments.kind,
      vehicleDocuments.labelKey,
      desc(vehicleDocuments.validUntil),
      desc(vehicleDocuments.id),
    )
    .as('current_papers')

  const due = and(isNull(current.closedAt), lte(current.validUntil, cutoff))
  const [rows, totals] = await Promise.all([
    ctx.db
      .select()
      .from(current)
      .where(due)
      .orderBy(asc(current.validUntil), asc(current.vehicleId), asc(current.documentId))
      .limit(FLEET_TODO_LIMIT),
    ctx.db
      .select({
        count: count(),
        expired: sql<number>`count(*) filter (where ${current.validUntil} < ${today})`.mapWith(Number),
      })
      .from(current)
      .where(due),
  ])

  const items = rows.map((row): FleetTodoItem => {
    const deadline = paperDeadline(row.validUntil, today)
    return {
      vehicleId: row.vehicleId,
      vehicleLabel: vehicleLabel(row),
      paper: documentTitle(row),
      validUntil: row.validUntil,
      days: deadline.days,
      state: deadline.state === 'expired' ? 'expired' : 'soon',
      text: deadline.text,
      href: `/masini/${row.vehicleId}`,
    }
  })
  const total = totals[0]?.count ?? 0
  const expired = totals[0]?.expired ?? 0
  return { count: total, expired, soon: total - expired, soonDays: SOON_DAYS, items }
}
