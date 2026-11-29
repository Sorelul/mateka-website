/**
 * Conexiunea la baza nouă: un Pool `pg` și clientul Drizzle, cu schema și relațiile (pentru `db.query`).
 * `casing: 'snake_case'` trebuie să fie la fel ca în drizzle.config.ts.
 */
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool, type PoolConfig } from 'pg'

import * as schema from './schema'

export type Schema = typeof schema
export type Db = NodePgDatabase<Schema> & { $client: Pool }
/** O tranzacție deschisă cu `db.transaction(async (tx) => …)`. */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
/** Baza sau o tranzacție: helperele care scriu (istoric, coadă) merg cu oricare. */
export type DbOrTx = Db | Tx

export const createDb = (url: string, pool: Omit<PoolConfig, 'connectionString'> = {}): Db => {
  const client = new Pool({ connectionString: url, max: 10, ...pool })
  // O conexiune liberă închisă de server (repornirea Postgres) nu trebuie să oprească aplicația:
  // fără ascultător, `pg` aruncă eroarea mai departe și procesul cade. Pool-ul deschide alta la nevoie.
  client.on('error', (error) => console.error('[db] O conexiune s-a închis:', error.message))
  return drizzle({ client, schema, casing: 'snake_case' })
}

// Un singur Pool pe proces. În `next dev` modulele se reîncarcă la fiecare schimbare, deci îl ținem pe globalThis.
const globalForDb = globalThis as typeof globalThis & { __matekaDb?: Db }

/** Clientul comun al aplicației, din DATABASE_URL. */
export const getDb = (): Db => {
  if (globalForDb.__matekaDb) return globalForDb.__matekaDb
  const url = process.env.DATABASE_URL
  if (!url) throw new Error('Lipsește DATABASE_URL: adresa bazei noi (vezi .env.example).')
  globalForDb.__matekaDb = createDb(url)
  return globalForDb.__matekaDb
}
