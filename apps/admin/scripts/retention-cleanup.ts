/**
 * Șterge datele clienților după regulile de păstrare (decizia proprietarului, 30 noiembrie 2026):
 * clienții și cererile lor la 3 ani după ultima activitate (fără cei cu fișiere: contracte, facturi),
 * cererile fără client la 3 ani după ultima activitate, istoricul lucrurilor șterse de mână după 30 de zile,
 * amprenta IP-ului după 30 de zile și lucrările terminate din coada `outbox` după 30 de zile. Regulile
 * sunt în `packages/core/src/retention.ts`.
 *
 *   npm run retention:cleanup -- --dry-run     doar numără ce s-ar șterge
 *   npm run retention:cleanup                  șterge
 *
 * Pe server rulează dintr-o sarcină programată în Plesk, o dată pe zi. Scrie întâi baza țintă (fără
 * utilizator și parolă), apoi doar numere: niciun nume, telefon, email sau cale de fișier. Iese cu codul 1
 * dacă ceva n-a mers (baza nu răspunde, STORAGE_DIR lipsește sau nu e un folder, un fișier n-a putut fi
 * șters de pe disc); tranșele salvate până atunci rămân salvate.
 * Citește `.env` de la rădăcina repo-ului, dacă există (DATABASE_URL, STORAGE_DIR). Variabilele deja puse
 * în mediu au prioritate.
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { runRetention, type RetentionReport } from '@mateka/core/retention'
import { getDb } from '@mateka/db'

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url))
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

const dryRun = process.argv.slice(2).includes('--dry-run')

/** „gazdă:port/bază”, ca în drizzle.config.ts, ca o adresă greșită să se vadă înainte de orice. */
const describeTarget = (url: string | undefined): string => {
  if (!url) return '(lipsește DATABASE_URL)'
  try {
    const parsed = new URL(url)
    return `${parsed.hostname}:${parsed.port || '5432'}/${decodeURIComponent(parsed.pathname).replace(/^\/+|\/+$/g, '')}`
  } catch {
    return '(DATABASE_URL nu se poate citi)'
  }
}

const lines = (report: RetentionReport): string[] => [
  `Clienți fără nicio activitate în ultimii 3 ani: ${report.customers}.`,
  `Clienți păstrați pentru că au fișiere (contracte, facturi): ${report.customersKeptForFiles}.`,
  `Cererile clienților șterși: ${report.customerRequests}.`,
  `Cereri fără client, fără activitate în ultimii 3 ani: ${report.unlinkedRequests}.`,
  `Fișiere rămase fără nicio legătură: ${report.files}.`,
  `Rânduri din istoric ale lor: ${report.auditRows}.`,
  `Rânduri din istoric ale clienților și cererilor șterse de mână (peste 30 de zile): ${report.deletedHistoryRows}.`,
  `Emailuri și anunțuri terminate, mai vechi de 30 de zile: ${report.outboxRows}.`,
  `Amprente IP mai vechi de 30 de zile: ${report.ipHashesCleared}.`,
  ...(report.filesLeftOnDisk > 0
    ? [`ATENȚIE: fișiere care n-au putut fi șterse de pe disc: ${report.filesLeftOnDisk}. Verifică drepturile pe STORAGE_DIR.`]
    : []),
]

const main = async () => {
  console.log(`[pastrare] Baza: ${describeTarget(process.env.DATABASE_URL)}`)
  console.log(dryRun ? 'Probă (--dry-run): nu se șterge nimic, doar se numără.' : 'Se șterge ce a depășit termenul.')

  const db = getDb()
  let report: RetentionReport
  try {
    report = await runRetention(db, { dryRun })
  } finally {
    await db.$client.end()
  }
  console.log(lines(report).join('\n'))
  // Un fișier rămas pe disc fără rând în bază: sarcina programată trebuie să arate că n-a mers.
  if (report.filesLeftOnDisk > 0) process.exitCode = 1
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error)
  process.exit(1)
})
