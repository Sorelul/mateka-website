/**
 * Registrul copierii (`legacy_copy_rows`): pentru fiecare document Payload copiat, unde a ajuns și ce
 * versiune din Payload (`sourceUpdatedAt`). Se scrie în aceeași tranzacție cu rândul copiat.
 * Cheia e colecția Payload (slug-ul) și id-ul de acolo, ca text.
 */
import type { DbOrTx } from '@mateka/db'
import { legacyCopyRows } from '@mateka/db/schema'

import type { Entity } from './options'
import type { LedgerEntry } from './plan'

/** Colecția Payload a fiecărei entități (la fișiere, colecția fișierului). */
export const LEDGER_SLUG: Record<Exclude<Entity, 'files'>, string> = {
  users: 'users',
  categories: 'categories',
  brands: 'brands',
  suppliers: 'suppliers',
  products: 'products',
  customers: 'customers',
  requests: 'quote-requests',
  settings: 'site-settings',
}

export const ledgerKey = (slug: string, legacyId: number | string): string => `${slug}:${legacyId}`

export type Ledger = Map<string, LedgerEntry>

export const loadLedger = async (db: DbOrTx): Promise<Ledger> => {
  const rows = await db.select().from(legacyCopyRows)
  return new Map(
    rows.map((row) => [ledgerKey(row.entity, row.legacyId), { targetId: row.targetId, sourceUpdatedAt: row.sourceUpdatedAt }]),
  )
}

/** Câte rânduri are registrul pentru o colecție (0 = prima copiere a ei). */
export const ledgerCount = (ledger: Ledger, slug: string): number => {
  let count = 0
  for (const key of ledger.keys()) if (key.startsWith(`${slug}:`)) count += 1
  return count
}

/** Scrie (sau mută mai departe) rândul din registru. Cel care cheamă actualizează și harta din memorie după commit. */
export const writeLedger = async (
  db: DbOrTx,
  entry: { slug: string; legacyId: number | string; targetId: number | string; sourceUpdatedAt: Date; copiedAt: Date },
): Promise<void> => {
  const values = {
    entity: entry.slug,
    legacyId: String(entry.legacyId),
    targetId: String(entry.targetId),
    sourceUpdatedAt: entry.sourceUpdatedAt,
    copiedAt: entry.copiedAt,
  }
  await db
    .insert(legacyCopyRows)
    .values(values)
    .onConflictDoUpdate({
      target: [legacyCopyRows.entity, legacyCopyRows.legacyId],
      set: { targetId: values.targetId, sourceUpdatedAt: values.sourceUpdatedAt, copiedAt: values.copiedAt },
    })
}
