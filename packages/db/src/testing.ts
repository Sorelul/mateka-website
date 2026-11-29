/**
 * Baze de test pentru vitest (packages/core, apps/admin): `mateka_test_<ceva aleator>`, creată goală,
 * adusă la zi cu migrările din ../migrations și ștearsă la sfârșit. Numele e verificat înainte de
 * orice CREATE/DROP, deci nu se poate atinge `mateka` (Payload) sau `mateka_app`.
 *
 * Serverul Postgres: TEST_DATABASE_URL, altfel cel din DATABASE_URL (doar gazda și contul; baza
 * din adresă nu se folosește), altfel Postgres-ul din docker-compose.yml.
 */
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { drizzle } from 'drizzle-orm/node-postgres'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import pg from 'pg'

const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url))
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url))

const withDatabase = (url: string, database: string): string => {
  const parsed = new URL(url)
  parsed.pathname = `/${database}`
  return parsed.toString()
}

const assertTestName = (name: string) => {
  if (!/^mateka_test_[a-z0-9_]+$/.test(name)) throw new Error(`Refuz să ating baza „${name}”: nu e o bază de test.`)
}

const maintenanceQuery = async (serverUrl: string, sql: string) => {
  const client = new pg.Client({ connectionString: withDatabase(serverUrl, 'postgres') })
  await client.connect()
  try {
    await client.query(sql)
  } finally {
    await client.end()
  }
}

/** Creează și migrează o bază de test. `drop()` o șterge (cu tot cu conexiunile rămase deschise). */
export const createTestDatabase = async (): Promise<{ url: string; drop: () => Promise<void> }> => {
  if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)
  const serverUrl =
    process.env.TEST_DATABASE_URL || process.env.DATABASE_URL || 'postgres://mateka:mateka@localhost:5433/postgres'

  const name = `mateka_test_${Date.now().toString(36)}_${randomBytes(3).toString('hex')}`
  assertTestName(name)
  await maintenanceQuery(serverUrl, `CREATE DATABASE ${name}`)

  const url = withDatabase(serverUrl, name)
  const pool = new pg.Pool({ connectionString: url, max: 1 })
  try {
    await migrate(drizzle({ client: pool }), {
      migrationsFolder,
      migrationsSchema: 'drizzle',
      migrationsTable: '__drizzle_migrations',
    })
  } finally {
    await pool.end()
  }

  return {
    url,
    drop: async () => {
      assertTestName(name)
      await maintenanceQuery(serverUrl, `DROP DATABASE IF EXISTS ${name} WITH (FORCE)`)
    },
  }
}
