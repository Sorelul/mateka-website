/**
 * Ce s-a cerut la rulare (`--write`, `--delta`, `--only=`, `--keep-admin=`) și verificările de siguranță
 * de dinainte să pornească Payload: baza Payload se citește doar, iar ținta nu poate fi baza Payload.
 * Fără `--write`, rularea e o probă: nu scrie nimic.
 * Fără importuri din Payload sau din baza de date: se rulează înainte de ele.
 */

/** Ce se copiază, în ordinea din docs/admin-nou/schema.md („Ordinea”). */
export const ENTITIES = [
  'users',
  'files',
  'categories',
  'brands',
  'suppliers',
  'products',
  'customers',
  'requests',
  'settings',
] as const
export type Entity = (typeof ENTITIES)[number]

/** Rularea „delta”, la trecere: doar cererile și clienții (cu fișierele lor și conturile care lipsesc). */
export const DELTA_ENTITIES: readonly Entity[] = ['users', 'files', 'customers', 'requests']

/** Entitățile la care un conflict se poate rezolva cu `--keep-admin` (fișierele nu au conflicte). */
export const KEEP_ADMIN_ENTITIES: readonly Entity[] = ['users', 'categories', 'brands', 'suppliers', 'products', 'customers', 'requests', 'settings']

export type CopyOptions = {
  /** Citește și transformă tot, numără, dar nu scrie nimic (nici în bază, nici pe disc). Implicit. */
  dryRun: boolean
  /** Doar ce e nou sau schimbat în Payload la clienți și cereri. */
  delta: boolean
  /** Ce entități se copiază la rularea asta. */
  entities: ReadonlySet<Entity>
  /** Conflictele rezolvate în favoarea adminului nou: id-urile Payload, pe entități. */
  keepAdmin: ReadonlyMap<Entity, ReadonlySet<string>>
}

type Parsed = { ok: true; options: CopyOptions } | { ok: false; error: string }

const isEntity = (value: string): value is Entity => (ENTITIES as readonly string[]).includes(value)

const USAGE = `Se pot folosi --write, --dry-run, --delta, --only=<${ENTITIES.join(',')}> și --keep-admin=<entitate>:<id>[,…].`

const parseKeepAdmin = (value: string): Map<Entity, Set<string>> | string => {
  const keep = new Map<Entity, Set<string>>()
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (items.length === 0) return '--keep-admin are nevoie de cel puțin un <entitate>:<id>, de exemplu --keep-admin=requests:12.'
  for (const item of items) {
    const [entity, id, extra] = item.split(':')
    if (!entity || !id || extra !== undefined || !isEntity(entity) || !KEEP_ADMIN_ENTITIES.includes(entity) || !/^\d+$/.test(id)) {
      return `--keep-admin: „${item}” nu e de forma <entitate>:<id>, cu entitatea una din ${KEEP_ADMIN_ENTITIES.join(', ')}.`
    }
    keep.set(entity, (keep.get(entity) ?? new Set()).add(id))
  }
  return keep
}

/**
 * Citește argumentele. Orice argument necunoscut oprește rularea: o greșeală de scriere nu trebuie
 * să scrie în bază. Fără `--write` rularea e o probă.
 */
export const parseCopyArgs = (argv: readonly string[]): Parsed => {
  let write = false
  let explicitDryRun = false
  let delta = false
  let only: Entity[] | null = null
  let keepAdmin = new Map<Entity, Set<string>>()
  for (const arg of argv) {
    if (arg === '--') continue
    if (arg === '--write') write = true
    else if (arg === '--dry-run') explicitDryRun = true
    else if (arg === '--delta') delta = true
    else if (arg.startsWith('--only=')) {
      const names = arg
        .slice('--only='.length)
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean)
      const unknown = names.filter((name) => !isEntity(name))
      if (unknown.length > 0 || names.length === 0) {
        return { ok: false, error: `--only primește doar: ${ENTITIES.join(', ')}. Necunoscut: ${unknown.join(', ') || '(gol)'}.` }
      }
      only = names as Entity[]
    } else if (arg.startsWith('--keep-admin=')) {
      const parsed = parseKeepAdmin(arg.slice('--keep-admin='.length))
      if (typeof parsed === 'string') return { ok: false, error: parsed }
      keepAdmin = parsed
    } else {
      return { ok: false, error: `Argument necunoscut: ${arg}. ${USAGE}` }
    }
  }
  if (write && explicitDryRun) return { ok: false, error: '--write și --dry-run nu merg împreună: alege una.' }
  if (keepAdmin.size > 0 && !write) {
    return { ok: false, error: '--keep-admin schimbă registrul copierii, deci merge doar cu --write.' }
  }
  const base: readonly Entity[] = delta ? DELTA_ENTITIES : ENTITIES
  const entities = new Set(base.filter((entity) => !only || only.includes(entity)))
  if (entities.size === 0) return { ok: false, error: '--only nu lasă nimic de copiat la --delta (merg doar users, files, customers, requests).' }
  const outside = [...keepAdmin.keys()].filter((entity) => !entities.has(entity))
  if (outside.length > 0) return { ok: false, error: `--keep-admin: ${outside.join(', ')} nu se copiază la rularea asta.` }
  return { ok: true, options: { dryRun: !write, delta, entities, keepAdmin } }
}

/** Opțiunile copierii, așa cum le lasă npm în mediu când lipsește `--` dinaintea lor. */
const EATEN_FLAGS = ['npm_config_write', 'npm_config_dry_run', 'npm_config_delta', 'npm_config_only', 'npm_config_keep_admin']

/**
 * `npm run copy:new-db --write` (fără `--`) nu trimite opțiunea scriptului: npm o păstrează pentru el
 * și o pune în mediu ca `npm_config_write`. Rularea s-ar face fără ea, deci se oprește.
 */
export const eatenFlagsError = (env: Record<string, string | undefined>): string | null =>
  EATEN_FLAGS.some((name) => env[name] !== undefined)
    ? 'Pune `--` înainte de opțiuni: npm run copy:new-db -- --write'
    : null

/** Numele bazei, gazda și portul dintr-o adresă postgres://. */
export const describeDatabaseUrl = (url: string): { host: string; port: string; database: string } => {
  const parsed = new URL(url)
  return {
    host: parsed.hostname.toLowerCase(),
    port: parsed.port || '5432',
    database: decodeURIComponent(parsed.pathname.replace(/^\//, '')),
  }
}

/** Numele bazei Payload, pe care copierea nu are voie să scrie niciodată. */
export const PAYLOAD_DATABASE_NAME = 'mateka'

export type CopyEnvironment = { targetUrl: string; payloadUrl: string; storageDir: string }

/**
 * Verifică mediul înainte de a porni Payload:
 * - NODE_ENV=production și SKIP_PROD_MIGRATIONS=1: Payload nu împinge schema și nu rulează migrări;
 * - NEW_DATABASE_URL e altă bază decât cea a Payload (și nu se numește `mateka`);
 * - STORAGE_DIR e o cale absolută.
 */
export const checkEnvironment = (env: NodeJS.ProcessEnv): { ok: true; env: CopyEnvironment } | { ok: false; error: string } => {
  if (env.NODE_ENV !== 'production') return { ok: false, error: 'Rulează cu NODE_ENV=production (scriptul npm o pune singur): altfel Payload poate schimba schema bazei lui.' }
  if (env.SKIP_PROD_MIGRATIONS !== '1') return { ok: false, error: 'Rulează cu SKIP_PROD_MIGRATIONS=1 (scriptul npm o pune singur): copierea nu rulează migrări Payload.' }
  if (env.PAYLOAD_DROP_DATABASE !== undefined) {
    return { ok: false, error: 'Refuz: PAYLOAD_DROP_DATABASE e pus în mediu (Payload ar putea șterge baza). Scoate-l și rulează din nou.' }
  }
  const payloadUrl = env.DATABASE_URL
  if (!payloadUrl) return { ok: false, error: 'Lipsește DATABASE_URL: adresa bazei Payload (din apps/site/.env sau din mediu).' }
  const targetUrl = env.NEW_DATABASE_URL
  if (!targetUrl) return { ok: false, error: 'Lipsește NEW_DATABASE_URL: adresa bazei noi, în care se copiază.' }

  let target: ReturnType<typeof describeDatabaseUrl>
  let source: ReturnType<typeof describeDatabaseUrl>
  try {
    target = describeDatabaseUrl(targetUrl)
    source = describeDatabaseUrl(payloadUrl)
  } catch {
    return { ok: false, error: 'NEW_DATABASE_URL sau DATABASE_URL nu e o adresă postgres:// validă.' }
  }
  if (!target.database) return { ok: false, error: 'NEW_DATABASE_URL nu spune numele bazei.' }
  if (target.database === PAYLOAD_DATABASE_NAME || target.database === source.database) {
    return { ok: false, error: `Refuz: NEW_DATABASE_URL arată spre baza Payload („${target.database}”). Copierea scrie doar în baza nouă.` }
  }

  const storageDir = env.STORAGE_DIR
  if (!storageDir) return { ok: false, error: 'Lipsește STORAGE_DIR: folderul de fișiere al bazei noi (cale absolută).' }
  if (!/^([a-zA-Z]:[\\/]|[\\/])/.test(storageDir)) return { ok: false, error: 'STORAGE_DIR trebuie să fie o cale absolută.' }
  return { ok: true, env: { targetUrl, payloadUrl, storageDir } }
}

/**
 * Adresa bazei Payload cu toate tranzacțiile doar de citire (`default_transaction_read_only`):
 * orice INSERT/UPDATE/DELETE sau schimbare de schemă din Payload ar da eroare, nu ar scrie.
 */
export const readOnlyUrl = (url: string): string => {
  const parsed = new URL(url)
  const existing = parsed.searchParams.get('options')
  const flag = '-c default_transaction_read_only=on'
  parsed.searchParams.set('options', existing ? `${existing} ${flag}` : flag)
  return parsed.toString()
}
