/**
 * Ce scrie copierea la final: tabelul cu numerele (Payload și baza nouă), secvențele, verificările
 * și lista de probleme. Doar id-uri și numere, fără nume, telefoane sau emailuri.
 *
 * Codul de ieșire: 0 = curat; 1 = erori (ceva nu s-a copiat sau o verificare a căzut; se reîncearcă
 * la rularea următoare); 2 = fără erori, dar cu conflicte rămase (le rezolvă un om).
 */
import { ENTITIES, type CopyOptions } from './options'
import type { CopyResult } from './run'

const pad = (value: string | number, width: number) => String(value).padStart(width)

export const DRY_RUN_BANNER =
  'PROBĂ: nu s-a scris nimic (nici în baza nouă, nici în STORAGE_DIR). Pentru copiere: npm run copy:new-db -- --write'

export const modeLabel = (options: CopyOptions): string =>
  [
    options.dryRun ? 'PROBĂ, nu scrie nimic' : 'SCRIE în baza nouă',
    options.delta ? 'delta (doar clienți și cereri, cu fișierele și conturile lor)' : 'completă',
    `entități: ${[...options.entities].join(', ')}`,
    ...(options.keepAdmin.size > 0
      ? [`--keep-admin: ${[...options.keepAdmin].map(([entity, ids]) => [...ids].map((id) => `${entity}:${id}`).join(',')).join(',')}`]
      : []),
  ].join(' · ')

const LEVEL_LABEL = { error: 'EROARE  ', conflict: 'CONFLICT', warning: 'atenție ' } as const
const LEVEL_ORDER = { error: 0, conflict: 1, warning: 2 } as const

/** Tipărește raportul și întoarce codul de ieșire. */
export const printReport = (result: CopyResult, options: CopyOptions): number => {
  const lines: string[] = []
  if (options.dryRun) lines.push('', DRY_RUN_BANNER)
  lines.push('', 'Entitate      Payload    Noi  Actualiz.  Neschimb.  Păstrate  Șterse în admin  Conflicte  Sărite')
  for (const entity of ENTITIES) {
    if (!options.entities.has(entity)) continue
    const t = result.tallies[entity]
    lines.push(
      `${entity.padEnd(12)}${pad(t.payload, 9)}${pad(t.insert, 7)}${pad(t.update, 11)}${pad(t.same, 11)}${pad(t.kept, 10)}${pad(t.deleted, 17)}${pad(t.conflict, 11)}${pad(t.skipped, 8)}`,
    )
  }
  lines.push(
    '„Păstrate”: lucrate doar în adminul nou, rămân cum sunt. „Șterse în admin”: nu se mai adaugă la loc.',
    '„Conflicte”: lucrate și în adminul nou, și în Payload după ultima copiere. „Sărite”: erori, se reîncearcă.',
  )
  if (options.dryRun) lines.push('(La probă, numerele spun ce s-ar face.)')
  if (result.redirects !== null) lines.push(`Adrese vechi de produs ${options.dryRun ? 'de scris' : 'scrise'}: ${result.redirects}`)

  if (result.sequences.length > 0) {
    lines.push('', 'Secvențe (următorul id):')
    for (const sequence of result.sequences) {
      lines.push(`  ${sequence.table}: ${sequence.next} (cel mai mare id ${sequence.maxId}${sequence.moved ? ', mutată acum' : ', neschimbată'})`)
    }
  }

  const failed = result.checks.filter((check) => !check.ok)
  if (result.checks.length > 0) {
    lines.push('', 'Verificări:')
    for (const check of result.checks) lines.push(`  [${check.ok ? 'ok' : 'EȘUAT'}] ${check.name}: ${check.detail}`)
  }

  const { list, errorCount, conflictCount } = result.problems
  const warnings = list.length - errorCount - conflictCount
  lines.push('', `Probleme: ${errorCount} erori, ${conflictCount} conflicte, ${warnings} avertismente.`)
  for (const problem of [...list].sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])) {
    lines.push(`  ${LEVEL_LABEL[problem.level]}  ${problem.entity} ${problem.id ?? ''}: ${problem.reason}`)
  }

  const exitCode = errorCount > 0 || failed.length > 0 ? 1 : conflictCount > 0 ? 2 : 0
  lines.push('')
  if (exitCode === 1) {
    lines.push(
      `Gata, cu ${errorCount} erori și ${failed.length} verificări eșuate (cod 1). Ce s-a sărit se reîncearcă la rularea următoare; vezi lista de mai sus.`,
    )
  }
  if (conflictCount > 0) {
    lines.push(
      `${exitCode === 2 ? 'Gata, fără erori, ' : 'Și '}cu ${conflictCount} conflicte rămase${exitCode === 2 ? ' (cod 2)' : ''}: verifică fiecare în adminul nou, corectează de mână, apoi rulează cu --write --keep-admin=<entitate>:<id>.`,
    )
  }
  if (exitCode === 0) lines.push(options.dryRun ? 'Proba a trecut, fără erori și fără conflicte.' : 'Gata, fără erori și fără conflicte.')
  if (options.dryRun) lines.push(DRY_RUN_BANNER)
  console.log(lines.join('\n'))
  return exitCode
}
