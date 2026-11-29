/**
 * Istoricul: cine ce a schimbat. Serviciile scriu rândul în aceeași tranzacție cu schimbarea
 * (`writeAudit(tx, …)`), ca istoricul să nu mintă: dacă nu se scrie istoricul, nu se scrie nici schimbarea.
 */
import type { DbOrTx } from '@mateka/db'
import { auditLog } from '@mateka/db/schema'
import type { AuditAction, AuditChanges, AuditEntity } from '@mateka/db/values'

export type AuditEntry = {
  /** Null = sistemul (formularul de pe site, importuri, linia de comandă). */
  actorId: string | null
  entity: AuditEntity
  entityId: string | number
  action: AuditAction
  /** Pentru om, în română: „A schimbat prețul.” */
  summary: string
  changes?: AuditChanges | null
  at: Date
}

export const writeAudit = async (db: DbOrTx, entry: AuditEntry): Promise<void> => {
  await db.insert(auditLog).values({
    actorId: entry.actorId,
    entity: entry.entity,
    entityId: String(entry.entityId),
    action: entry.action,
    summary: entry.summary,
    changes: entry.changes ?? null,
    at: entry.at,
  })
}

/**
 * JSON cu cheile obiectelor sortate, la orice adâncime: Postgres întoarce jsonb cu cheile în altă ordine
 * decât le-am scris ({number,label} → {label,number}), iar asta nu e o schimbare.
 */
const canonicalJson = (value: unknown): string =>
  JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner) && !(inner instanceof Date)
      ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  )

export const sameValue = (a: unknown, b: unknown): boolean => {
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  if (a === b) return true
  if ((a ?? null) === null && (b ?? null) === null) return true
  if (typeof a === 'object' && typeof b === 'object') return canonicalJson(a) === canonicalJson(b)
  return false
}

/** Câmpurile din `after` care diferă de `before`: { câmp: { from, to } }; null dacă nu s-a schimbat nimic. */
export const diffChanges = <T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): AuditChanges | null => {
  const changes: AuditChanges = {}
  for (const key of Object.keys(after) as (keyof T & string)[]) {
    if (!sameValue(before[key], after[key])) changes[key] = { from: before[key] ?? null, to: after[key] ?? null }
  }
  return Object.keys(changes).length > 0 ? changes : null
}
