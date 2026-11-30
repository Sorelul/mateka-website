/**
 * Cât păstrăm datele clienților (decizia proprietarului, 30 noiembrie 2026), aplicată de o sarcină
 * programată (`apps/admin/scripts/retention-cleanup.ts`):
 * - un client și cererile lui rămân cât timp lucrăm cu el; se șterg la 3 ani după ultima activitate, cu
 *   telefoanele, emailurile, notele, fișierele cererilor (rândurile din `files` și de pe disc, doar cele care
 *   nu mai sunt legate de nimic) și rândurile lor din istoric. Activitatea clientului e cea mai nouă dintre:
 *   data lui și ultima lui schimbare, nota lui cea mai nouă, fișierul lui cel mai nou și activitatea
 *   fiecărei cereri a lui;
 * - activitatea unei cereri e cea mai nouă dintre: data ei, ultima schimbare, ultima ofertă trimisă,
 *   ultima mutare de pas, notița ei cea mai nouă și fișierul ei cel mai nou;
 * - un client cu fișiere (contracte, facturi) nu se șterge singur: îl ține legea, îl șterge un om; se numără;
 * - o cerere fără client se șterge la 3 ani după activitatea ei, la fel, cu tot ce ține de ea;
 * - istoricul lucrurilor (clienți, cereri) șterse de mână se șterge la 30 de zile după ultimul lui rând;
 * - amprenta IP-ului (`quote_requests.ip_hash`) se golește după 30 de zile;
 * - din coada `outbox` se șterg lucrările terminate (trimise sau la care s-a renunțat) mai vechi de 30 de zile.
 *
 * E o sarcină de sistem: fără coleg, fără drepturi, fără rând nou în istoric. Nu scrie nicăieri nume,
 * telefoane, emailuri sau căi de fișiere: raportul are doar numere. Mișcările de stoc legate de o cerere
 * ștearsă rămân, fără cerere (`stock_movements.request_id` e SET NULL).
 *
 * Ordinea blocajelor e cea din ARHITECTURA.md: întâi clienții, apoi cererile. Fiecare tranșă e o
 * tranzacție: clienții se blochează (cei blocați de altcineva se sar, până la rularea următoare), apoi
 * cererile lor, apoi se verifică din nou activitatea, sub blocaj. Fișierele se șterg de pe disc după ce
 * tranzacția s-a salvat. Doar pe server.
 */
import { stat } from 'node:fs/promises'

import type { Db, DbOrTx } from '@mateka/db'
import { auditLog, customerFiles, customers, files, quoteRequestFiles, quoteRequests } from '@mateka/db/schema'
import { and, asc, eq, gt, inArray, isNull, or, sql, type SQL } from 'drizzle-orm'

import { OUTBOX_MAX_ATTEMPTS } from './outbox'
import { unreferencedFiles } from './services/customers-common'
import { deleteStoredFile, storageRoot } from './storage'

export const RETENTION = {
  /** Clientul și cererile lui: atâția ani după ultima activitate (ani calendaristici). */
  customerYears: 3,
  /** Amprenta IP-ului din cereri. */
  ipHashDays: 30,
  /** Lucrările terminate din coada `outbox` (emailuri trimise, anunțuri către site, renunțări). */
  finishedOutboxDays: 30,
  /** Istoricul clienților și cererilor șterse de mână, după ultimul lui rând. */
  deletedHistoryDays: 30,
} as const

/** Câte rânduri ia o tranzacție. */
export const RETENTION_BATCH_SIZE = 200

const DAY_MS = 24 * 60 * 60_000

export type RetentionCutoffs = { customers: Date; ipHash: Date; outbox: Date; deletedHistory: Date }

/** Ce e mai vechi de aceste momente se șterge. 3 ani = aceeași zi, cu 3 ani în urmă (în UTC). */
export const retentionCutoffs = (now: Date): RetentionCutoffs => {
  const customersCutoff = new Date(now)
  customersCutoff.setUTCFullYear(customersCutoff.getUTCFullYear() - RETENTION.customerYears)
  return {
    customers: customersCutoff,
    ipHash: new Date(now.getTime() - RETENTION.ipHashDays * DAY_MS),
    outbox: new Date(now.getTime() - RETENTION.finishedOutboxDays * DAY_MS),
    deletedHistory: new Date(now.getTime() - RETENTION.deletedHistoryDays * DAY_MS),
  }
}

export type RetentionReport = {
  /** Clienți fără nicio activitate în ultimii 3 ani (și fără fișiere), șterși. */
  customers: number
  /** Clienți fără activitate de 3 ani, păstrați pentru că au fișiere (contracte, facturi). */
  customersKeptForFiles: number
  /** Cererile clienților șterși. */
  customerRequests: number
  /** Cereri fără client, fără activitate de 3 ani. */
  unlinkedRequests: number
  /** Rânduri din `files` rămase fără nicio legătură (și fișierele lor de pe disc). */
  files: number
  /** Fișiere care n-au putut fi șterse de pe disc (rândul din bază e deja șters). */
  filesLeftOnDisk: number
  /** Rânduri din istoric ale clienților și cererilor șterse acum. */
  auditRows: number
  /** Rânduri din istoric ale clienților și cererilor șterse de mână, de peste 30 de zile. */
  deletedHistoryRows: number
  /** Lucrări terminate din coada `outbox`. */
  outboxRows: number
  /** Cereri cărora li s-a golit amprenta IP-ului. */
  ipHashesCleared: number
}

export type RetentionOptions = {
  /** Implicit: acum. Testele pun altă zi. */
  now?: Date
  /** Doar numără ce s-ar șterge, fără nicio scriere. */
  dryRun?: boolean
  batchSize?: number
  /** Implicit STORAGE_DIR. Trebuie să existe și să fie un folder, și la probă. */
  storageRoot?: string
}

const emptyReport = (): RetentionReport => ({
  customers: 0,
  customersKeptForFiles: 0,
  customerRequests: 0,
  unlinkedRequests: 0,
  files: 0,
  filesLeftOnDisk: 0,
  auditRows: 0,
  deletedHistoryRows: 0,
  outboxRows: 0,
  ipHashesCleared: 0,
})

// ——— Ce se șterge (aceleași condiții la numărare și la ștergere) ———
// Scrise în SQL, cu numele tabelelor: `greatest` sare peste valorile goale (o cerere fără ofertă).

/** Ultima activitate a unei cereri; `alias` = cum se numește tabelul `quote_requests` în interogare. */
const requestActivity = (alias: string): SQL => {
  const r = sql.raw(alias)
  return sql`greatest(
    ${r}.created_at, ${r}.updated_at, ${r}.offer_sent_at, ${r}.stage_changed_at,
    (select max(n.created_at) from quote_request_notes n where n.request_id = ${r}.id),
    (select max(f.created_at) from quote_request_files qf join files f on f.id = qf.file_id where qf.request_id = ${r}.id)
  )`
}

/** Clientul (tabelul `customers`, fără alias) n-a avut nicio activitate de la `cutoff`, nici el, nici cererile lui. */
const staleCustomer = (cutoff: Date): SQL => sql`(
  greatest(
    customers.created_at, customers.updated_at,
    (select max(n.created_at) from customer_notes n where n.customer_id = customers.id),
    (select max(f.created_at) from customer_files cf join files f on f.id = cf.file_id where cf.customer_id = customers.id)
  ) < ${cutoff}
  and not exists (
    select 1 from quote_requests r where r.customer_id = customers.id and ${requestActivity('r')} >= ${cutoff}
  )
)`

/** Clientul are fișiere (contracte, facturi): nu se șterge singur. */
const hasCustomerFiles = sql`exists (select 1 from customer_files cf where cf.customer_id = customers.id)`

/** Cerere (tabelul `quote_requests`, fără alias) fără client și fără activitate de la `cutoff`. */
const staleUnlinkedRequest = (cutoff: Date): SQL =>
  and(isNull(quoteRequests.customerId), sql`${requestActivity('quote_requests')} < ${cutoff}`)!

/** Terminată: trimisă (`doneAt`) sau renunțat (`attempts` la maxim, `doneAt` gol); de atunci a trecut termenul. */
const finishedOldOutbox = (cutoff: Date): SQL =>
  sql`((done_at is not null and done_at < ${cutoff}) or (done_at is null and attempts >= ${OUTBOX_MAX_ATTEMPTS} and created_at < ${cutoff}))`

const oldIpHash = (cutoff: Date): SQL => sql`ip_hash is not null and created_at < ${cutoff}`

/**
 * Rând din istoric (alias `a`) al unui client sau al unei cereri care nu mai există, iar ultimul rând al
 * lucrului e mai vechi de `cutoff` (de regulă rândul ștergerii: istoricul rămâne întreg 30 de zile).
 */
const deletedEntityHistory = (cutoff: Date): SQL => sql`(
  a.entity in ('customer', 'quote_request')
  and not exists (select 1 from customers c where a.entity = 'customer' and c.id::text = a.entity_id)
  and not exists (select 1 from quote_requests q where a.entity = 'quote_request' and q.id::text = a.entity_id)
  and not exists (select 1 from audit_log b where b.entity = a.entity and b.entity_id = a.entity_id and b.at >= ${cutoff})
)`

/** Rândurile din istoric ale clienților și cererilor date. `entity_id` e text. */
const auditRowsOf = (customerIds: readonly number[], requestIds: readonly number[]): SQL | undefined =>
  or(
    customerIds.length > 0 ? and(eq(auditLog.entity, 'customer'), inArray(auditLog.entityId, customerIds.map(String))) : undefined,
    requestIds.length > 0
      ? and(eq(auditLog.entity, 'quote_request'), inArray(auditLog.entityId, requestIds.map(String)))
      : undefined,
  )

// ——— Ștergerea, pe tranșe ———

type BatchResult = { lastId: number; storageKeys: string[] }

/** Șterge cererile date (cu rândurile, ofertele, notițele, legăturile cu fișierele) și clienții dați. */
const deleteRecords = async (
  tx: DbOrTx,
  customerIds: readonly number[],
  requestIds: readonly number[],
  report: RetentionReport,
): Promise<string[]> => {
  // Fișierele legate, citite înainte de ștergere: legăturile pleacă odată cu clientul și cererea (cascade).
  const fileIds = [
    ...(customerIds.length > 0
      ? await tx.select({ fileId: customerFiles.fileId }).from(customerFiles).where(inArray(customerFiles.customerId, [...customerIds]))
      : []),
    ...(requestIds.length > 0
      ? await tx
          .select({ fileId: quoteRequestFiles.fileId })
          .from(quoteRequestFiles)
          .where(inArray(quoteRequestFiles.requestId, [...requestIds]))
      : []),
  ].map((row) => row.fileId)

  // Cererile întâi: cheia spre client e SET NULL, nu cascade.
  if (requestIds.length > 0) await tx.delete(quoteRequests).where(inArray(quoteRequests.id, [...requestIds]))
  if (customerIds.length > 0) await tx.delete(customers).where(inArray(customers.id, [...customerIds]))

  const orphans = await unreferencedFiles(tx, fileIds)
  if (orphans.length > 0) {
    await tx.delete(files).where(
      inArray(
        files.id,
        orphans.map((file) => file.id),
      ),
    )
  }
  const audit = auditRowsOf(customerIds, requestIds)
  const deletedAudit = audit ? await tx.delete(auditLog).where(audit).returning({ id: auditLog.id }) : []

  report.files += orphans.length
  report.auditRows += deletedAudit.length
  return orphans.map((file) => file.storageKey)
}

const deleteStaleCustomersBatch = async (
  db: Db,
  cutoff: Date,
  afterId: number,
  batchSize: number,
  report: RetentionReport,
): Promise<BatchResult | null> =>
  db.transaction(async (tx) => {
    // Clienții întâi (ordinea blocajelor). Un client blocat acum (i se leagă o cerere) se sare.
    const locked = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(and(gt(customers.id, afterId), staleCustomer(cutoff), sql`not ${hasCustomerFiles}`))
      .orderBy(asc(customers.id))
      .limit(batchSize)
      .for('update', { of: customers, skipLocked: true })
    if (locked.length === 0) return null
    const lockedIds = locked.map((row) => row.id)

    // Apoi cererile lor, ca nimeni să nu mai trimită o ofertă sau să scrie o notiță până la sfârșit.
    await tx
      .select({ id: quoteRequests.id })
      .from(quoteRequests)
      .where(inArray(quoteRequests.customerId, lockedIds))
      .orderBy(asc(quoteRequests.id))
      .for('update')

    // Sub blocaj, din nou: o cerere, o notă sau un fișier venite între timp îl țin.
    const customerIds = (
      await tx
        .select({ id: customers.id })
        .from(customers)
        .where(and(inArray(customers.id, lockedIds), staleCustomer(cutoff), sql`not ${hasCustomerFiles}`))
        .orderBy(asc(customers.id))
    ).map((row) => row.id)
    if (customerIds.length === 0) return { lastId: lockedIds.at(-1)!, storageKeys: [] }

    const requestIds = (
      await tx.select({ id: quoteRequests.id }).from(quoteRequests).where(inArray(quoteRequests.customerId, customerIds))
    ).map((row) => row.id)

    const storageKeys = await deleteRecords(tx, customerIds, requestIds, report)
    report.customers += customerIds.length
    report.customerRequests += requestIds.length
    return { lastId: lockedIds.at(-1)!, storageKeys }
  })

const deleteUnlinkedRequestsBatch = async (
  db: Db,
  cutoff: Date,
  afterId: number,
  batchSize: number,
  report: RetentionReport,
): Promise<BatchResult | null> =>
  db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: quoteRequests.id })
      .from(quoteRequests)
      .where(and(gt(quoteRequests.id, afterId), staleUnlinkedRequest(cutoff)))
      .orderBy(asc(quoteRequests.id))
      .limit(batchSize)
      .for('update', { skipLocked: true })
    if (locked.length === 0) return null
    const lockedIds = locked.map((row) => row.id)

    // Sub blocaj, din nou: o notiță sau un fișier venite între timp o țin.
    const requestIds = (
      await tx
        .select({ id: quoteRequests.id })
        .from(quoteRequests)
        .where(and(inArray(quoteRequests.id, lockedIds), staleUnlinkedRequest(cutoff)))
    ).map((row) => row.id)

    const storageKeys = await deleteRecords(tx, [], requestIds, report)
    report.unlinkedRequests += requestIds.length
    return { lastId: lockedIds.at(-1)!, storageKeys }
  })

/** Rulează tranșele până nu mai găsește nimic, mergând înainte după id (un rând sărit nu oprește bucla). */
const inBatches = async (
  batch: (afterId: number) => Promise<BatchResult | null>,
  removeFromDisk: (keys: string[]) => Promise<void>,
): Promise<void> => {
  let afterId = 0
  for (;;) {
    const result = await batch(afterId)
    if (!result) return
    await removeFromDisk(result.storageKeys)
    afterId = result.lastId
  }
}

/** Golește sau șterge pe tranșe, până nu mai rămâne nimic de făcut (rândurile atinse nu se mai potrivesc). */
const untilDone = async (step: () => Promise<number>): Promise<number> => {
  let total = 0
  for (;;) {
    const done = await step()
    total += done
    if (done === 0) return total
  }
}

const rowCount = (result: { rowCount: number | null }): number => result.rowCount ?? 0

/** Folderul fișierelor trebuie să existe, și la probă: altfel rândurile din `files` ar pleca, iar fișierele ar rămâne. */
const checkStorageRoot = async (root: string): Promise<void> => {
  const info = await stat(root).catch(() => null)
  if (!info?.isDirectory()) {
    throw new Error('STORAGE_DIR nu există sau nu e un folder. Verifică STORAGE_DIR din .env (calea absolută a folderului cu fișiere).')
  }
}

// ——— Numărarea, pentru --dry-run ———

const countWhatWouldGo = async (db: Db, cutoffs: RetentionCutoffs): Promise<RetentionReport> => {
  const old = cutoffs.customers
  // Aceleași reguli ca la ștergere, într-o singură citire: clienții (și cei păstrați pentru fișiere), cererile
  // lor și cele fără client, fișierele care ar rămâne fără nicio legătură (ca `unreferencedFiles`), rândurile
  // lor din istoric și amprentele IP de golit (doar la cererile care rămân: celelalte pleacă oricum).
  const result = await db.execute<{
    customers: number
    customers_kept_for_files: number
    customer_requests: number
    unlinked_requests: number
    files: number
    audit_rows: number
    ip_hashes: number
  }>(sql`
    with stale_customers as (
      select customers.id, ${hasCustomerFiles} as has_files from customers where ${staleCustomer(old)}
    ),
    doomed_customers as (
      select id from stale_customers where not has_files
    ),
    doomed_requests as (
      select id, customer_id is not null as with_customer from quote_requests
      where customer_id in (select id from doomed_customers) or ${staleUnlinkedRequest(old)}
    ),
    linked_files as (
      select file_id from customer_files where customer_id in (select id from doomed_customers)
      union
      select file_id from quote_request_files where request_id in (select id from doomed_requests)
    ),
    doomed_files as (
      select lf.file_id from linked_files lf
      where not exists (select 1 from customer_files cf where cf.file_id = lf.file_id and cf.customer_id not in (select id from doomed_customers))
        and not exists (select 1 from quote_request_files qf where qf.file_id = lf.file_id and qf.request_id not in (select id from doomed_requests))
        and not exists (select 1 from product_images pi where pi.file_id = lf.file_id)
        and not exists (select 1 from categories c where c.image_id = lf.file_id)
        and not exists (select 1 from brands b where b.logo_id = lf.file_id)
    )
    select
      (select count(*) from doomed_customers)::int as customers,
      (select count(*) from stale_customers where has_files)::int as customers_kept_for_files,
      (select count(*) from doomed_requests where with_customer)::int as customer_requests,
      (select count(*) from doomed_requests where not with_customer)::int as unlinked_requests,
      (select count(*) from doomed_files)::int as files,
      (select count(*) from audit_log a
        where (a.entity = 'customer' and a.entity_id in (select id::text from doomed_customers))
           or (a.entity = 'quote_request' and a.entity_id in (select id::text from doomed_requests)))::int as audit_rows,
      (select count(*) from quote_requests
        where ${oldIpHash(cutoffs.ipHash)} and id not in (select id from doomed_requests))::int as ip_hashes
  `)
  const row = result.rows[0]!
  const [outboxRows] = (await db.execute<{ value: number }>(sql`select count(*)::int as value from outbox where ${finishedOldOutbox(cutoffs.outbox)}`)).rows
  const [history] = (
    await db.execute<{ value: number }>(sql`select count(*)::int as value from audit_log a where ${deletedEntityHistory(cutoffs.deletedHistory)}`)
  ).rows
  return {
    customers: row.customers,
    customersKeptForFiles: row.customers_kept_for_files,
    customerRequests: row.customer_requests,
    unlinkedRequests: row.unlinked_requests,
    files: row.files,
    filesLeftOnDisk: 0,
    auditRows: row.audit_rows,
    deletedHistoryRows: history?.value ?? 0,
    outboxRows: outboxRows?.value ?? 0,
    ipHashesCleared: row.ip_hashes,
  }
}

// ——— Sarcina ———

/**
 * Aplică regulile de păstrare. Cu `dryRun`, doar numără (nicio scriere, niciun blocaj). Întoarce
 * doar numere: nimic din ce s-a șters nu ajunge în raport sau în log. Aruncă eroare dacă folderul
 * fișierelor nu există (înainte de orice ștergere).
 */
export const runRetention = async (db: Db, options: RetentionOptions = {}): Promise<RetentionReport> => {
  const cutoffs = retentionCutoffs(options.now ?? new Date())
  const root = options.storageRoot ?? storageRoot()
  await checkStorageRoot(root)
  if (options.dryRun) return countWhatWouldGo(db, cutoffs)

  const batchSize = options.batchSize ?? RETENTION_BATCH_SIZE
  const report = emptyReport()

  const removeFromDisk = async (keys: string[]) => {
    for (const key of keys) {
      try {
        await deleteStoredFile(key, root)
      } catch {
        // Doar numărul: calea fișierului nu se scrie nicăieri.
        report.filesLeftOnDisk += 1
      }
    }
  }

  await inBatches((afterId) => deleteStaleCustomersBatch(db, cutoffs.customers, afterId, batchSize, report), removeFromDisk)
  await inBatches((afterId) => deleteUnlinkedRequestsBatch(db, cutoffs.customers, afterId, batchSize, report), removeFromDisk)

  // Clienții vechi păstrați pentru fișierele lor (contracte, facturi): doar se numără.
  const [kept] = (
    await db.execute<{ value: number }>(
      sql`select count(*)::int as value from customers where ${staleCustomer(cutoffs.customers)} and ${hasCustomerFiles}`,
    )
  ).rows
  report.customersKeptForFiles = kept?.value ?? 0

  report.deletedHistoryRows = await untilDone(async () =>
    rowCount(
      await db.execute(sql`
        delete from audit_log
        where id in (
          select a.id from audit_log a where ${deletedEntityHistory(cutoffs.deletedHistory)}
          order by a.id limit ${batchSize}
        )
      `),
    ),
  )

  // Amprenta IP: doar coloana, fără `version` și `updated_at` (cine are cererea deschisă nu primește „conflict”).
  report.ipHashesCleared = await untilDone(async () =>
    rowCount(
      await db.execute(sql`
        update quote_requests set ip_hash = null
        where id in (
          select id from quote_requests where ${oldIpHash(cutoffs.ipHash)}
          order by id limit ${batchSize} for update skip locked
        )
      `),
    ),
  )

  report.outboxRows = await untilDone(async () =>
    rowCount(
      await db.execute(sql`
        delete from outbox
        where id in (
          select id from outbox where ${finishedOldOutbox(cutoffs.outbox)}
          order by id limit ${batchSize} for update skip locked
        )
      `),
    ),
  )

  return report
}
