/**
 * Ce face copierea cu un document Payload, după rândul din baza nouă și registrul copierii
 * (`legacy_copy_rows`: ce versiune din Payload a ajuns ultima dată, în aceeași tranzacție cu rândul).
 *
 * Rândul e „lucrat în adminul nou” dacă are `version` > 1, un `updatedAt` mai nou decât în Payload,
 * rânduri în istoric (`audit_log`, unde scrie orice schimbare din admin) sau alt semn dat de cel care
 * cheamă (copii adăugați în admin, `updatedById` la datele de pe site).
 *
 * | Baza nouă | Registru | Ce face |
 * |---|---|---|
 * | lipsește | are | „deleted”: șters (sau unit) în adminul nou; nu se adaugă la loc |
 * | lipsește | nu are | „insert” |
 * | alt `createdAt` | – | „collision”: alt lucru cu același id; nu se atinge |
 * | lucrat în admin | Payload ≤ versiunea din registru | „kept”: rămâne cum l-a lăsat echipa |
 * | lucrat în admin | Payload mai nou | „conflict”: registrul nu înaintează, deci apare la fiecare rulare până îl rezolvă un om |
 * | lucrat în admin | nu are | „unlogged”: conflict, copiat înainte de registru |
 * | neatins | – | „same” (același `updatedAt`) sau „update” |
 */
export type Existing = {
  createdAt: Date
  updatedAt: Date
  version?: number | null
  /** Cea mai nouă schimbare din istoric (`audit_log`) pentru rândul ăsta, dacă are. */
  adminChangedAt?: Date | null
  /** Alt semn că rândul a fost lucrat în adminul nou. */
  editedInAdmin?: boolean
}

/** Rândul din registru: unde a ajuns documentul și ce versiune din Payload. */
export type LedgerEntry = { targetId: string; sourceUpdatedAt: Date }

export type Decision = 'insert' | 'update' | 'same' | 'kept' | 'deleted' | 'conflict' | 'unlogged' | 'collision'

export const changedInAdmin = (existing: Existing, sourceUpdatedAt: Date): boolean =>
  Boolean(existing.editedInAdmin) ||
  Boolean(existing.adminChangedAt) ||
  (existing.version ?? 1) > 1 ||
  existing.updatedAt.getTime() > sourceUpdatedAt.getTime()

export const decide = (
  existing: Existing | undefined,
  source: { createdAt: Date; updatedAt: Date },
  ledger: LedgerEntry | undefined,
): Decision => {
  if (!existing) return ledger ? 'deleted' : 'insert'
  if (existing.createdAt.getTime() !== source.createdAt.getTime()) return 'collision'
  if (changedInAdmin(existing, source.updatedAt)) {
    if (!ledger) return 'unlogged'
    return source.updatedAt.getTime() <= ledger.sourceUpdatedAt.getTime() ? 'kept' : 'conflict'
  }
  return existing.updatedAt.getTime() === source.updatedAt.getTime() ? 'same' : 'update'
}

/** Motivele, pentru lista de probleme (fără date personale). */
export const DECISION_REASONS = {
  conflict: 'schimbat în adminul nou, iar în Payload s-a schimbat și el după ultima copiere: nu se suprascrie',
  unlogged: 'copiat înainte de registru; copiază din nou pe o bază goală',
  collision: 'același id e alt lucru în baza nouă (altă dată de creare): nu se atinge',
  live: 'schimbat chiar acum în admin: nu se suprascrie; rulează din nou',
} as const

/** Numărătoarea pentru tabelul de la final. */
export type Tally = {
  payload: number
  insert: number
  update: number
  same: number
  /** Schimbate doar în adminul nou: rămân cum sunt. */
  kept: number
  /** Șterse (sau unite) în adminul nou: nu se adaugă la loc. */
  deleted: number
  conflict: number
  skipped: number
}

export const emptyTally = (): Tally => ({ payload: 0, insert: 0, update: 0, same: 0, kept: 0, deleted: 0, conflict: 0, skipped: 0 })

/** Un rând schimbat în admin între citire și scriere (scrierea e condiționată de versiunea citită). */
export class LiveChange extends Error {
  constructor() {
    super(DECISION_REASONS.live)
    this.name = 'LiveChange'
  }
}
