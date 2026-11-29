/**
 * După copiere, numerotarea tabelelor cu id păstrat merge mai departe de cel mai mare id copiat
 * (altfel primul produs nou din admin ar lua id-ul 1, care există). La prima copiere rămâne o rezervă
 * de 1000 peste cel mai mare id din Payload: ce mai apare în Payload până la trecere are loc dedesubt,
 * fără să se ciocnească de ce se scrie între timp în adminul nou. La furnizori nu: îi ține deja adminul nou.
 * O secvență nu se mută niciodată înapoi.
 */
import type { Db } from '@mateka/db'
import { sql } from 'drizzle-orm'

export const SEQUENCE_RESERVES = {
  categories: 1000,
  brands: 1000,
  suppliers: 0,
  products: 1000,
  customers: 1000,
  quote_requests: 1000,
} as const
export type SequenceTable = keyof typeof SEQUENCE_RESERVES

export type SequenceResult = { table: SequenceTable; maxId: number; next: number; moved: boolean }

/** Următorul id pe care îl dă secvența, fără să-l consume. */
export const nextSequenceValue = async (db: Db, table: SequenceTable): Promise<{ sequence: string; next: number }> => {
  const named = await db.execute<{ name: string }>(sql`select pg_get_serial_sequence(${`"${table}"`}, 'id') as name`)
  const sequence = named.rows[0]!.name
  // Numele vine din Postgres (pg_get_serial_sequence), nu de la om.
  const state = await db.execute<{ last_value: string; is_called: boolean }>(sql`select last_value, is_called from ${sql.raw(sequence)}`)
  const { last_value, is_called } = state.rows[0]!
  return { sequence, next: Number(last_value) + (is_called ? 1 : 0) }
}

export const maxId = async (db: Db, table: SequenceTable): Promise<number> => {
  const result = await db.execute<{ max: number }>(sql`select coalesce(max(id), 0)::int as max from ${sql.identifier(table)}`)
  return result.rows[0]!.max
}

/**
 * Următorul id: peste cel mai mare din tabel. Rezerva se pune o singură dată, la prima copiere a
 * entității (nicio rulare încheiată înainte), peste cel mai mare id din Payload: după aceea, o cerere
 * scrisă în admin (1013) nu mai mută numerotarea cu încă 1000 la fiecare delta.
 */
export const moveSequences = async (
  db: Db,
  tables: SequenceTable[],
  input: { firstCopy: ReadonlySet<SequenceTable>; payloadMax: Partial<Record<SequenceTable, number>> },
): Promise<SequenceResult[]> => {
  const results: SequenceResult[] = []
  for (const table of tables) {
    const { sequence, next: current } = await nextSequenceValue(db, table)
    const highest = await maxId(db, table)
    const reserve = SEQUENCE_RESERVES[table]
    const withReserve =
      reserve > 0 && input.firstCopy.has(table) ? Math.max(highest, input.payloadMax[table] ?? 0) + reserve : 0
    const next = Math.max(current, highest + 1, withReserve)
    if (next !== current) await db.execute(sql`select setval(${sequence}, ${next}, false)`)
    results.push({ table, maxId: highest, next, moved: next !== current })
  }
  return results
}
