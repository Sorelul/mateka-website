/**
 * drizzle-kit: `npm run db:generate` (migrare nouă din schemă) și `npm run db:migrate` (le aplică).
 * Local, DATABASE_URL vine din `.env` de la rădăcina repo-ului; pe server, la fel (fișier cu drepturi 600).
 * Variabilele deja puse în mediu au prioritate: `loadEnvFile` nu le suprascrie.
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'

import { defineConfig } from 'drizzle-kit'

// drizzle-kit rulează din packages/db (scripturile din package.json), deci rădăcina e două niveluri mai sus.
const rootEnv = path.resolve(process.cwd(), '../../.env')
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

const url = process.env.DATABASE_URL
if (!url) throw new Error('Lipsește DATABASE_URL (în .env de la rădăcină sau în mediu).')

/**
 * Migrările merg doar pe baza nouă. Baza Payload a site-ului se recunoaște după nume („mateka”, cea locală)
 * sau pentru că e aceeași cu DATABASE_URL din apps/site/.env: un DATABASE_URL rămas în terminal de la
 * copiere ar trimite altfel tabelele noastre în ea.
 */
const databaseOf = (value: string) => {
  const parsed = new URL(value)
  return `${parsed.hostname}:${parsed.port || '5432'}/${decodeURIComponent(parsed.pathname.slice(1))}`
}
const target = databaseOf(url)
const siteEnv = path.resolve(process.cwd(), '../../apps/site/.env')
const siteUrl = existsSync(siteEnv) ? parseEnv(readFileSync(siteEnv, 'utf8')).DATABASE_URL : undefined
if (target.endsWith('/mateka') || (siteUrl && databaseOf(siteUrl) === target)) {
  throw new Error(
    `DATABASE_URL arată spre baza Payload a site-ului (${target.split('/').pop()}). ` +
      'Migrările adminului merg doar pe baza nouă (local: mateka_app). Verifică DATABASE_URL din terminal și din .env.',
  )
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/schema/index.ts',
  out: './migrations',
  // Aceeași setare ca în client (src/client.ts): cheile TS camelCase, coloanele snake_case.
  casing: 'snake_case',
  dbCredentials: { url },
  // Tabelul cu migrările aplicate stă în schema `drizzle`, separat de tabelele noastre.
  migrations: { table: '__drizzle_migrations', schema: 'drizzle' },
  strict: true,
  verbose: true,
})
