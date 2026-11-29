/**
 * Ținta trebuie să fie baza nouă, adusă la zi cu migrările (`npm run db:migrate`), și în niciun caz
 * o bază Payload: verificarea se face pe tabele, nu doar pe nume.
 */
import type { Db } from '@mateka/db'
import { sql } from 'drizzle-orm'

export class TargetError extends Error {}

export const checkTarget = async (db: Db): Promise<void> => {
  const result = await db.execute<{
    payload: string | null
    files: string | null
    runs: string | null
    ledger: string | null
    legacy: number
    needs_help: number
  }>(sql`
    select
      to_regclass('public.payload_migrations')::text as payload,
      to_regclass('public.files')::text as files,
      to_regclass('public.legacy_copy_runs')::text as runs,
      to_regclass('public.legacy_copy_rows')::text as ledger,
      (select count(*)::int from information_schema.columns
        where table_schema = 'public' and table_name = 'files' and column_name = 'legacy_source') as legacy,
      (select count(*)::int from information_schema.columns
        where table_schema = 'public' and table_name = 'quote_requests' and column_name = 'needs_help') as needs_help
  `)
  const row = result.rows[0]!
  if (row.payload) throw new TargetError('Refuz: NEW_DATABASE_URL are tabelul payload_migrations, deci e o bază Payload.')
  if (!row.files || !row.runs || !row.ledger || row.legacy !== 1 || row.needs_help !== 1) {
    throw new TargetError('Baza nouă nu are schema la zi. Rulează întâi `npm run db:migrate` (cu DATABASE_URL spre baza nouă).')
  }
}
