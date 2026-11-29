/**
 * drizzle-kit: `npm run db:generate` (migrare nouă din schemă) și `npm run db:migrate` (le aplică).
 * Local, DATABASE_URL vine din `.env` de la rădăcina repo-ului; pe server, la fel (fișier cu drepturi 600).
 * Variabilele deja puse în mediu au prioritate: `loadEnvFile` nu le suprascrie.
 */
import { existsSync } from 'node:fs'
import path from 'node:path'

import { defineConfig } from 'drizzle-kit'

// drizzle-kit rulează din packages/db (scripturile din package.json), deci rădăcina e două niveluri mai sus.
const rootEnv = path.resolve(process.cwd(), '../../.env')
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

const url = process.env.DATABASE_URL
if (!url) throw new Error('Lipsește DATABASE_URL (în .env de la rădăcină sau în mediu).')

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
