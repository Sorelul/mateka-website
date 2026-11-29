/**
 * Lista de probleme a copierii: ce s-a sărit și de ce. Fără date personale: doar entitatea, id-ul
 * și motivul (codul și constrângerea Postgres, nu mesajul lui, care poate cita valori).
 */
import type { Entity } from './options'

/**
 * error: ceva nu s-a copiat și se reîncearcă la rularea următoare (cod de ieșire 1);
 * conflict: lucrat și în adminul nou, și în Payload; rămâne până îl rezolvă un om (cod 2, dacă nu sunt erori);
 * warning: s-a copiat, dar altfel decât în Payload.
 */
export type ProblemLevel = 'error' | 'conflict' | 'warning'

export type Problem = { level: ProblemLevel; entity: Entity | 'verificare'; id: string | number | null; reason: string }

/** Raportarea pentru un singur rând, dată funcțiilor de transformare. */
export type Report = (level: ProblemLevel, reason: string) => void

export class Problems {
  readonly list: Problem[] = []

  add(level: ProblemLevel, entity: Problem['entity'], id: Problem['id'], reason: string): void {
    this.list.push({ level, entity, id, reason })
  }

  error(entity: Problem['entity'], id: Problem['id'], reason: string): void {
    this.add('error', entity, id, reason)
  }

  conflict(entity: Problem['entity'], id: Problem['id'], reason: string): void {
    this.add('conflict', entity, id, reason)
  }

  warn(entity: Problem['entity'], id: Problem['id'], reason: string): void {
    this.add('warning', entity, id, reason)
  }

  /** Raportarea legată de un rând anume. */
  for(entity: Entity, id: Problem['id']): Report {
    return (level, reason) => this.add(level, entity, id, reason)
  }

  count(level: ProblemLevel): number {
    return this.list.filter((problem) => problem.level === level).length
  }

  get errorCount(): number {
    return this.count('error')
  }

  get conflictCount(): number {
    return this.count('conflict')
  }
}

/**
 * Motivul unei erori de bază de date, fără valorile din ea: Postgres pune în `detail` și chiar în
 * mesaj cheile care se ciocnesc („Key (email)=(…)”), adică date personale.
 */
export const describeDbError = (error: unknown): string => {
  const cause = (error as { cause?: unknown })?.cause ?? error
  const pg = cause as { code?: string; constraint?: string; table?: string; column?: string }
  if (pg && typeof pg === 'object' && pg.code) {
    const where = [pg.table, pg.constraint ?? pg.column].filter(Boolean).join('.')
    return `eroare Postgres ${pg.code}${where ? ` (${where})` : ''}`
  }
  return `eroare: ${error instanceof Error ? error.name : 'necunoscută'}`
}
