/**
 * Partea comună a scrierii unui rând copiat: ce există în baza nouă, istoricul adminului, hotărârea
 * (plan.ts), `--keep-admin`, registrul și scrierea condiționată de versiunea citită.
 */
import type { DbOrTx } from '@mateka/db'
import type { AuditEntity } from '@mateka/db/values'
import { and, eq, sql, type SQL } from 'drizzle-orm'
import type { PgColumn } from 'drizzle-orm/pg-core'

import { auditKey, type CopyContext } from './context'
import { LEDGER_SLUG, ledgerKey, writeLedger } from './ledger'
import type { Entity } from './options'
import { DECISION_REASONS, decide, LiveChange, type Decision, type Existing } from './plan'

/** Ultima schimbare din istoric pentru fiecare rând (orice schimbare din adminul nou scrie acolo). */
export const loadAdminChanges = async (db: DbOrTx): Promise<Map<string, Date>> => {
  const result = await db.execute<{ entity: AuditEntity; entity_id: string; at_ms: number }>(
    sql`select entity, entity_id, (extract(epoch from max(at)) * 1000)::float8 as at_ms from audit_log group by entity, entity_id`,
  )
  return new Map(result.rows.map((row) => [auditKey(row.entity, row.entity_id), new Date(Math.round(row.at_ms))]))
}

/**
 * Rândurile existente ale unui tabel: id, momentele, versiunea și ultima schimbare din istoricul
 * adminului (`audit_log`, entitatea dată). Timpii vin ca milisecunde: Drizzle face ca `pg` să
 * întoarcă textul timestamp-urilor, nu Date.
 */
export const loadExisting = async <K extends number | string = number>(
  ctx: CopyContext,
  table: string,
  auditEntity: AuditEntity,
): Promise<Map<K, Existing>> => {
  const result = await ctx.db.execute<{ id: K; created_ms: number; updated_ms: number; version: number }>(
    sql`select id, version,
          (extract(epoch from created_at) * 1000)::float8 as created_ms,
          (extract(epoch from updated_at) * 1000)::float8 as updated_ms
        from ${sql.identifier(table)}`,
  )
  return new Map(
    result.rows.map((row) => [
      row.id,
      {
        createdAt: new Date(Math.round(row.created_ms)),
        updatedAt: new Date(Math.round(row.updated_ms)),
        version: row.version,
        adminChangedAt: ctx.adminChanges.get(auditKey(auditEntity, row.id)) ?? null,
      },
    ]),
  )
}

/**
 * Scrierea peste un rând existent merge doar dacă e încă versiunea citită (aceeași `version` și același
 * `updatedAt`); la un rând nou, doar dacă nu a apărut între timp. Altfel `returning` e gol → `LiveChange`.
 */
export const guardFor = (table: { version: PgColumn; updatedAt: PgColumn }, snapshot: Existing | undefined): SQL =>
  snapshot ? and(eq(table.version, snapshot.version ?? 1), eq(table.updatedAt, snapshot.updatedAt))! : sql`false`

export const assertWritten = (rows: unknown[]): void => {
  if (rows.length === 0) throw new LiveChange()
}

export type RowInput = {
  entity: Exclude<Entity, 'files'>
  legacyId: number
  targetId: number | string
  existing: Existing | undefined
  source: { createdAt: Date; updatedAt: Date }
}

/**
 * Hotărăște ce se face cu un document, îl numără și pune problema în listă. Întoarce hotărârea dacă
 * rândul trebuie scris acum, altfel null. Tratează `--keep-admin` (registrul trece la versiunea de acum
 * din Payload, fără copiere) și registrul lipsă la un rând neschimbat.
 */
export const resolveRow = async (ctx: CopyContext, input: RowInput): Promise<Decision | null> => {
  const { entity, legacyId } = input
  const tally = ctx.tallies[entity]
  const slug = LEDGER_SLUG[entity]
  const key = ledgerKey(slug, legacyId)
  const ledger = ctx.ledger.get(key)
  const decision = decide(input.existing, input.source, ledger)

  if (ctx.keepAdmin.get(entity)?.has(String(legacyId))) {
    ctx.keepAdminSeen.add(`${entity}:${legacyId}`)
    if (decision === 'conflict' || decision === 'unlogged' || decision === 'kept') {
      await advanceLedger(ctx, slug, legacyId, input.targetId, input.source.updatedAt)
      ctx.problems.warn(entity, legacyId, '--keep-admin: rămâne varianta din adminul nou; registrul a trecut la versiunea de acum din Payload')
      tally.kept += 1
      return null
    }
    ctx.problems.warn(entity, legacyId, `--keep-admin: rândul nu era în conflict („${decision}”), nu s-a schimbat nimic din cauza lui`)
  }

  switch (decision) {
    case 'conflict':
    case 'unlogged':
      ctx.problems.conflict(entity, legacyId, DECISION_REASONS[decision])
      tally.conflict += 1
      return null
    case 'collision':
      ctx.problems.error(entity, legacyId, DECISION_REASONS.collision)
      tally.skipped += 1
      return null
    case 'deleted':
      tally.deleted += 1
      return null
    case 'kept':
      tally.kept += 1
      return null
    case 'same':
      tally.same += 1
      // La delta, un rând neschimbat nu se rescrie; registrul se completează dacă lipsește.
      if (ctx.delta) {
        if (!ledger) await advanceLedger(ctx, slug, legacyId, input.targetId, input.source.updatedAt)
        return null
      }
      return decision
    default:
      tally[decision] += 1
      return decision
  }
}

/** Mută registrul la o versiune din Payload, fără să copieze rândul (`--keep-admin`, registru lipsă). */
const advanceLedger = async (ctx: CopyContext, slug: string, legacyId: number, targetId: number | string, sourceUpdatedAt: Date) => {
  if (ctx.dryRun) return
  await writeLedger(ctx.db, { slug, legacyId, targetId, sourceUpdatedAt, copiedAt: ctx.now })
  ctx.ledger.set(ledgerKey(slug, legacyId), { targetId: String(targetId), sourceUpdatedAt })
}

/** Registrul pentru un rând scris acum, în tranzacția lui; harta din memorie se pune la zi după commit. */
export const ledgerWrite = (ctx: CopyContext, entity: Exclude<Entity, 'files'>, legacyId: number, targetId: number | string, sourceUpdatedAt: Date) => ({
  inTx: (tx: DbOrTx) => writeLedger(tx, { slug: LEDGER_SLUG[entity], legacyId, targetId, sourceUpdatedAt, copiedAt: ctx.now }),
  committed: () => ctx.ledger.set(ledgerKey(LEDGER_SLUG[entity], legacyId), { targetId: String(targetId), sourceUpdatedAt }),
})

/** Un rând hotărât pentru scriere, dar sărit la verificarea legăturilor: eroare, se reîncearcă la rularea următoare. */
export const skipRow = (ctx: CopyContext, entity: Entity, legacyId: number | string, decision: Decision, reason: string) => {
  const tally = ctx.tallies[entity]
  if (decision === 'insert' || decision === 'update' || decision === 'same') tally[decision] -= 1
  tally.skipped += 1
  ctx.problems.error(entity, legacyId, reason)
}

/** Numără un rând a cărui scriere a căzut și pune motivul în listă (conflict la o schimbare din admin chiar acum). */
export const failedWrite = (ctx: CopyContext, entity: Entity, legacyId: number | string, decision: Decision, error: unknown, describe: (error: unknown) => string) => {
  const tally = ctx.tallies[entity]
  if (decision === 'insert' || decision === 'update' || decision === 'same') tally[decision] -= 1
  if (error instanceof LiveChange) {
    ctx.problems.conflict(entity, legacyId, DECISION_REASONS.live)
    tally.conflict += 1
  } else {
    ctx.problems.error(entity, legacyId, describe(error))
    tally.skipped += 1
  }
}
