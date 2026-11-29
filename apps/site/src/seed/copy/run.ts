/**
 * Copierea, pas cu pas, în ordinea din docs/admin-nou/schema.md: conturi, fișiere, categorii
 * (părinții întâi), mărci, furnizori, produse (cu lungimi, poze și adrese vechi), clienți, cereri,
 * datele de pe site; apoi secvențele și verificările. Fiecare rând trece prin registrul copierii.
 */
import type { Db } from '@mateka/db'
import { legacyCopyRuns } from '@mateka/db/schema'
import { eq, sql } from 'drizzle-orm'
import type { Payload } from 'payload'

import { runChecks, warnProductsAdminWouldReject, type Check } from './checks'
import { emptyIdSets, newTallies, type CopyContext, type KeptTable } from './context'
import { copyUploads, fileIdResolver, loadLegacyFiles, type FilesContext } from './files'
import { LEDGER_SLUG, ledgerCount, loadLedger } from './ledger'
import type { MappedProduct } from './mapping'
import type { CopyOptions, Entity } from './options'
import type { Tally } from './plan'
import { Problems } from './problems'
import { loadAdminChanges } from './rows'
import { moveSequences, type SequenceResult, type SequenceTable } from './sequences'
import { readSource } from './source'
import { checkTarget } from './target'
import {
  copyBrands,
  copyCategories,
  copyProducts,
  copySiteSettings,
  copySlugRedirects,
  copySuppliers,
  copyUsers,
  mapAllProducts,
} from './write-catalog'
import { copyCustomers, copyRequests } from './write-sales'

export type CopyResult = {
  tallies: Record<Entity, Tally>
  problems: Problems
  redirects: number | null
  sequences: SequenceResult[]
  checks: Check[]
}

const TABLE_OF: Record<KeptTable, string> = {
  categories: 'categories',
  brands: 'brands',
  suppliers: 'suppliers',
  products: 'products',
  customers: 'customers',
  requests: 'quote_requests',
}

const SEQUENCE_FOR: Partial<Record<Entity, SequenceTable>> = {
  categories: 'categories',
  brands: 'brands',
  suppliers: 'suppliers',
  products: 'products',
  customers: 'customers',
  requests: 'quote_requests',
}

/** Id-urile care există deja în baza nouă, pentru verificarea legăturilor înainte de scriere. */
const presentIds = async (db: Db): Promise<Record<KeptTable, Set<number>>> => {
  const sets = emptyIdSets()
  for (const [key, table] of Object.entries(TABLE_OF) as [KeptTable, string][]) {
    const result = await db.execute<{ id: number }>(sql`select id from ${sql.identifier(table)}`)
    for (const row of result.rows) sets[key].add(row.id)
  }
  return sets
}

const highestId = (docs: { id: number }[]) => docs.reduce((max, doc) => Math.max(max, doc.id), 0)

export const runCopy = async (input: {
  payload: Payload
  db: Db
  options: CopyOptions
  storageRoot: string
}): Promise<CopyResult> => {
  const { payload, db, options, storageRoot } = input
  const has = (entity: Entity) => options.entities.has(entity)
  const problems = new Problems()
  const now = new Date()

  await checkTarget(db)
  const ledger = await loadLedger(db)
  // Prima copiere a unei entități (nimic în registru): numerotarea din baza nouă primește rezerva de 1000.
  const firstCopy = new Set(
    [...options.entities]
      .filter((entity): entity is Exclude<Entity, 'files'> => entity !== 'files')
      .filter((entity) => SEQUENCE_FOR[entity] && ledgerCount(ledger, LEDGER_SLUG[entity]) === 0)
      .map((entity) => SEQUENCE_FOR[entity]!),
  )
  // Rularea se notează înainte de citirea din Payload (istoric: cine a rulat ce și dacă s-a terminat).
  const [run] = options.dryRun
    ? []
    : await db
        .insert(legacyCopyRuns)
        .values({ mode: options.delta ? 'delta' : 'full', entities: [...options.entities], startedAt: now })
        .returning({ id: legacyCopyRuns.id })

  const source = await readSource(payload)
  for (const id of source.productsWithNewerDraft) {
    problems.warn('products', id, 'are o ciornă mai nouă, nepublicată: se copiază varianta publicată')
  }

  const stored = await loadLegacyFiles(db)
  const planned = new Set<string>()
  const filesCtx: FilesContext = { db, root: storageRoot, dryRun: options.dryRun, now, problems, stored, planned, ledger }
  const ctx: CopyContext = {
    db,
    dryRun: options.dryRun,
    delta: options.delta,
    now,
    problems,
    tallies: newTallies(),
    present: await presentIds(db),
    fileId: fileIdResolver(stored, planned),
    userIds: new Map(),
    written: emptyIdSets(),
    adminChanges: await loadAdminChanges(db),
    ledger,
    keepAdmin: options.keepAdmin,
    keepAdminSeen: new Set(),
  }

  // Conturile întâi: notele clienților au nevoie de autor. Legăturile se fac și când nu se copiază conturile.
  await copyUsers(ctx, source.users, has('users'))

  if (has('files')) {
    // La delta, pozele de produs (media) nu se ating: doar fișierele cererilor și ale clienților.
    if (!options.delta) await copyUploads(filesCtx, 'media', source.media, source.uploadDirs.media, ctx.tallies.files)
    await copyUploads(filesCtx, 'quote-attachments', source.quoteAttachments, source.uploadDirs['quote-attachments'], ctx.tallies.files)
    await copyUploads(filesCtx, 'customer-files', source.customerFiles, source.uploadDirs['customer-files'], ctx.tallies.files)
  }

  if (has('categories')) await copyCategories(ctx, source.categories)
  if (has('brands')) await copyBrands(ctx, source.brands)
  if (has('suppliers')) await copySuppliers(ctx, source.suppliers)

  let mappedProducts: Map<number, MappedProduct> | null = null
  let redirects: number | null = null
  if (has('products')) {
    mappedProducts = mapAllProducts(ctx, source.products, source.categories, source.brands)
    warnProductsAdminWouldReject(problems, mappedProducts)
    await copyProducts(ctx, mappedProducts)
    redirects = await copySlugRedirects(ctx, mappedProducts)
  }

  if (has('customers')) await copyCustomers(ctx, source.customers, source.customerFiles)
  if (has('requests')) await copyRequests(ctx, source.requests, source.products)
  if (has('settings')) await copySiteSettings(ctx, source.settings)

  for (const [entity, ids] of options.keepAdmin) {
    for (const id of ids) {
      if (!ctx.keepAdminSeen.has(`${entity}:${id}`)) problems.error(entity, id, '--keep-admin: nu există în Payload (verifică entitatea și id-ul)')
    }
  }

  let sequences: SequenceResult[] = []
  let checks: Check[] = []
  if (!options.dryRun) {
    const tables = [...options.entities].map((entity) => SEQUENCE_FOR[entity]).filter((table): table is SequenceTable => Boolean(table))
    sequences = await moveSequences(db, tables, {
      firstCopy,
      payloadMax: {
        categories: highestId(source.categories),
        brands: highestId(source.brands),
        suppliers: highestId(source.suppliers),
        products: highestId(source.products),
        customers: highestId(source.customers),
        quote_requests: highestId(source.requests),
      },
    })
    checks = (await runChecks(ctx, source, options.entities, mappedProducts, storageRoot)).checks
  }

  // „Încheiată” doar fără erori și cu verificările trecute (conflictele rămase nu contează aici).
  if (run && problems.errorCount === 0 && checks.every((check) => check.ok)) {
    await db.update(legacyCopyRuns).set({ finishedAt: new Date() }).where(eq(legacyCopyRuns.id, run.id))
  }

  return { tallies: ctx.tallies, problems, redirects, sequences, checks }
}
