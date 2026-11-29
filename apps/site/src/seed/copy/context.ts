/**
 * Ce împart pașii copierii: baza nouă, modul (probă, delta), problemele, numărătorile, registrul și
 * ce există deja în baza nouă (ca legăturile să fie verificate înainte de scriere, nu de cheile străine).
 */
import type { Db } from '@mateka/db'
import type { AuditEntity, FileLegacySource } from '@mateka/db/values'

import type { Ledger } from './ledger'
import type { Entity } from './options'
import { emptyTally, type Tally } from './plan'
import type { Problems } from './problems'

/** Tabelele cu id păstrat din Payload, de care depind legăturile. */
export type KeptTable = 'categories' | 'brands' | 'suppliers' | 'products' | 'customers' | 'requests'

export type CopyContext = {
  db: Db
  dryRun: boolean
  delta: boolean
  /** Momentul rulării (`copiedAt` în registru). */
  now: Date
  problems: Problems
  tallies: Record<Entity, Tally>
  /** Id-urile care există (sau, la probă, ar exista) în baza nouă după pașii făcuți până acum. */
  present: Record<KeptTable, Set<number>>
  /** Id-ul din `files` al unui fișier Payload; -1 la probă pentru unul care s-ar copia; null dacă lipsește. */
  fileId: (source: FileLegacySource, legacyId: number) => number | null
  /** Contul din baza nouă pentru un cont Payload (payload-<id> sau contul făcut deja cu același email). */
  userIds: Map<number, string>
  /** Id-urile scrise la rularea asta (pentru verificări și adresele vechi). */
  written: Record<KeptTable, Set<number>>
  /** Ultima schimbare din istoricul adminului nou (`audit_log`), după „<entity>:<id>”. */
  adminChanges: Map<string, Date>
  /** Registrul copierii, citit la început și ținut la zi pe măsură ce se scrie. */
  ledger: Ledger
  /** `--keep-admin`: conflictele rezolvate în favoarea adminului nou (id-uri Payload, ca text). */
  keepAdmin: ReadonlyMap<Entity, ReadonlySet<string>>
  /** Ce id-uri din `--keep-admin` s-au găsit în Payload (restul sunt greșeli de scriere). */
  keepAdminSeen: Set<string>
}

/** Cheia unui rând în istoric: entitatea din `audit_log` și id-ul ca text. */
export const auditKey = (entity: AuditEntity, id: number | string): string => `${entity}:${id}`

export const newTallies = (): Record<Entity, Tally> => ({
  users: emptyTally(),
  files: emptyTally(),
  categories: emptyTally(),
  brands: emptyTally(),
  suppliers: emptyTally(),
  products: emptyTally(),
  customers: emptyTally(),
  requests: emptyTally(),
  settings: emptyTally(),
})

export const emptyIdSets = (): Record<KeptTable, Set<number>> => ({
  categories: new Set(),
  brands: new Set(),
  suppliers: new Set(),
  products: new Set(),
  customers: new Set(),
  requests: new Set(),
})
