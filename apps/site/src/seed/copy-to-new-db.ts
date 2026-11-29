/**
 * Copiază datele din Payload în baza nouă (adminul nou). Baza Payload doar se citește.
 * Cum se rulează, ce înseamnă fiecare opțiune și ce se verifică după: docs/admin-nou/copiere.md.
 *
 *   NEW_DATABASE_URL=postgres://…/mateka_app STORAGE_DIR=/…/storage npm run copy:new-db            (probă)
 *   … npm run copy:new-db -- --write                       (copierea completă; se poate relua)
 *   … npm run copy:new-db -- --write --delta               (doar clienții și cererile noi sau schimbate)
 *   … npm run copy:new-db -- --write --only=products       (doar unele entități)
 *   … npm run copy:new-db -- --write --keep-admin=requests:12   (conflict rezolvat în favoarea adminului)
 *
 * Fără `--write` nu se scrie nimic. Totul rulează la nivelul de sus (top-level await): `payload run`
 * iese cu 0 imediat ce scriptul se termină de încărcat, deci codul de ieșire îl dă scriptul, cu `process.exit`.
 * Payload se încarcă abia după verificări, cu import dinamic: un `import` obișnuit ar rula înaintea lor.
 */
import path from 'node:path'

import { createDb } from '@mateka/db'

import { acquireCopyLock, assertPayloadReadOnly, PayloadNotReadOnly, releaseCopyLock, RUNNING_ALREADY } from './copy/guards'
import { checkEnvironment, eatenFlagsError, parseCopyArgs, readOnlyUrl } from './copy/options'
import { describeDbError } from './copy/problems'
import { DRY_RUN_BANNER, modeLabel, printReport } from './copy/report'
import { TargetError } from './copy/target'

const eaten = eatenFlagsError(process.env)
if (eaten) {
  console.error(eaten)
  process.exit(1)
}
const args = parseCopyArgs(process.argv.slice(2))
if (!args.ok) {
  console.error(args.error)
  process.exit(1)
}
const environment = checkEnvironment(process.env)
if (!environment.ok) {
  console.error(environment.error)
  process.exit(1)
}
const { options } = args
console.log(`Copierea din Payload: ${modeLabel(options)}`)
if (options.dryRun) console.log(DRY_RUN_BANNER)

// Baza Payload: toate tranzacțiile doar de citire, la nivel de conexiune.
process.env.DATABASE_URL = readOnlyUrl(environment.env.payloadUrl)

const db = createDb(environment.env.targetUrl, { max: 4 })
let exitCode = 1
const lock = await acquireCopyLock(db.$client)
if (!lock) {
  console.error(RUNNING_ALREADY)
  await db.$client.end()
  process.exit(1)
}
try {
  const { default: config } = await import('../payload.config')
  const { getPayload } = await import('payload')
  const { runCopy } = await import('./copy/run')
  const payload = await getPayload({ config })
  await assertPayloadReadOnly(payload)
  const result = await runCopy({ payload, db, options, storageRoot: path.resolve(environment.env.storageDir) })
  exitCode = printReport(result, options)
} catch (error) {
  if (error instanceof TargetError || error instanceof PayloadNotReadOnly) console.error(error.message)
  // O eroare Postgres poate cita valori (date personale): se arată doar codul și constrângerea.
  else if ((error as { code?: unknown; cause?: { code?: unknown } })?.code || (error as { cause?: { code?: unknown } })?.cause?.code) {
    console.error('Copierea s-a oprit:', describeDbError(error))
  } else console.error('Copierea s-a oprit:', error instanceof Error ? (error.stack ?? error.message) : error)
  exitCode = 1
} finally {
  await releaseCopyLock(lock)
  await db.$client.end()
}
process.exit(exitCode)
