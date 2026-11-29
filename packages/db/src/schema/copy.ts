/**
 * Registrul copierii din Payload. Scriptul (apps/site/src/seed/copy-to-new-db.ts) a fost scos în valul 3 și e în
 * istoricul git, la 17281ff. Tabelele rămân ca istoric; se pot scoate cu o migrare separată.
 */
import { pgTable, primaryKey, text } from 'drizzle-orm/pg-core'

import { idColumn, moment } from './columns'

export const COPY_RUN_MODES = ['full', 'delta'] as const
export type CopyRunMode = (typeof COPY_RUN_MODES)[number]

/** Istoricul rulărilor: cine a rulat ce și dacă s-a terminat. */
export const legacyCopyRuns = pgTable('legacy_copy_runs', {
  id: idColumn(),
  mode: text().$type<CopyRunMode>().notNull(),
  /** Ce s-a copiat, ex.: {customers, requests}. */
  entities: text().array().notNull(),
  /** Scris înainte de citirea din Payload. */
  startedAt: moment().notNull(),
  /** Scris la sfârșitul unei rulări care nu a căzut; gol = rulare neterminată. */
  finishedAt: moment(),
})

/**
 * Registrul copierii: un rând pentru fiecare document Payload care a ajuns în baza nouă, scris în aceeași
 * tranzacție cu rândul copiat. De aici știe copierea, la rularea următoare:
 * - ce versiune din Payload a ajuns (`sourceUpdatedAt`): Payload mai nou + rând lucrat în admin = conflict,
 *   și rămâne conflict până îl rezolvă un om (registrul nu înaintează);
 * - ce a fost șters în adminul nou: e în registru, dar rândul lipsește, deci nu se mai adaugă la loc.
 */
export const legacyCopyRows = pgTable(
  'legacy_copy_rows',
  {
    /** Colecția Payload, ex.: „customers”, „quote-requests”, „media”. */
    entity: text().notNull(),
    /** Id-ul din Payload, ca text. */
    legacyId: text().notNull(),
    /** Id-ul rândului din baza nouă, ca text (la conturi e `payload-<id>`, la fișiere e id nou). */
    targetId: text().notNull(),
    /** `updatedAt` din Payload al versiunii copiate ultima dată. */
    sourceUpdatedAt: moment().notNull(),
    copiedAt: moment().notNull(),
  },
  (t) => [primaryKey({ columns: [t.entity, t.legacyId] })],
)
