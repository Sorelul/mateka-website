/**
 * Plasele de siguranță din timpul rulării:
 * - o singură copiere odată pe baza nouă (`pg_try_advisory_lock`, ținut pe o conexiune toată rularea);
 * - conexiunea Payload chiar e doar de citire (`transaction_read_only = on`), verificat după pornire.
 */
import type { Pool, PoolClient } from 'pg'
import type { Payload } from 'payload'

/** Cheia fixă a lacătului: aceeași la orice rulare, pe orice server. */
export const COPY_LOCK_KEY = 730_2026

export const RUNNING_ALREADY = 'Rulează deja o copiere.'

/** Ia lacătul pe o conexiune proprie; null dacă îl ține altă rulare. */
export const acquireCopyLock = async (pool: Pool): Promise<PoolClient | null> => {
  const client = await pool.connect()
  try {
    const { rows } = await client.query<{ locked: boolean }>('select pg_try_advisory_lock($1) as locked', [COPY_LOCK_KEY])
    if (rows[0]?.locked) return client
  } catch (error) {
    client.release()
    throw error
  }
  client.release()
  return null
}

export const releaseCopyLock = async (client: PoolClient): Promise<void> => {
  try {
    await client.query('select pg_advisory_unlock($1)', [COPY_LOCK_KEY])
  } finally {
    client.release()
  }
}

export class PayloadNotReadOnly extends Error {}

/** Oprește rularea dacă baza Payload nu e deschisă doar pentru citire. */
export const assertPayloadReadOnly = async (payload: Payload): Promise<void> => {
  const pool = (payload.db as unknown as { pool?: Pool }).pool
  if (!pool) throw new PayloadNotReadOnly('Nu găsesc conexiunea Payload la Postgres: refuz să continui.')
  const { rows } = await pool.query<{ transaction_read_only: string }>('show transaction_read_only')
  if (rows[0]?.transaction_read_only !== 'on') {
    throw new PayloadNotReadOnly('Refuz: conexiunea la baza Payload nu e doar de citire (transaction_read_only ≠ on).')
  }
}
