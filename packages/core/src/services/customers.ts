/**
 * Clienții: lista cu căutare, pagina clientului (contact, note, istoric, fișiere, rezumat), adăugare,
 * schimbare, ștergere, note și unirea dublurilor („Client dublat?”).
 * Ca la furnizori (modulul-model):
 * - drepturile se verifică primele (`requirePermission`), intrarea trece prin zod, id-urile prin `parseId`;
 * - schimbarea, ștergerea și unirea cer versiunea văzută (`WHERE id = ? AND version = ?`, altfel `conflict`);
 * - istoricul se scrie în aceeași tranzacție; un eșec se întoarce doar înainte de prima scriere (după ea
 *   se aruncă eroare, ca totul să se anuleze).
 * Ce ține de cereri (cererile, ofertele, rezumatul, filtrul „De verificat”) se vede doar cu „Vede” la Cereri.
 * Notele și fișierele nu cresc versiunea clientului: nu ating datele de contact, iar un formular deschis
 * nu trebuie să dea „altcineva a schimbat” doar pentru că un coleg a scris o notă.
 * Clienții nu apar pe site, deci aici nu se anunță site-ul.
 */
import type { DbOrTx } from '@mateka/db'
import {
  customerEmails,
  customerFiles,
  customerNotes,
  customerPhones,
  customers,
  files,
  quoteOfferSends,
  quoteRequestItems,
  quoteRequests,
  users,
} from '@mateka/db/schema'
import type { CustomerKind, CustomerSource, OfferChannel, QuoteOrigin, QuoteStage } from '@mateka/db/values'
import { and, asc, count, desc, eq, gt, inArray, like, max, min, ne, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { countRo } from '../format'
import { CUSTOMER_LIMITS, customerFormSchema, customerNoteSchema, emptyCustomerForm, parseTags } from '../forms/customers'
import { can, isActive } from '../permissions'
import { likeContains, normalizePhone, normalizeSearch, searchTerms } from '../search'
import { deleteStoredFile } from '../storage'
import {
  conflict,
  forbidden,
  idSchema,
  invalid,
  invalidInput,
  notFound,
  ok,
  parseId,
  requirePermission,
  type Result,
  type ServiceContext,
} from './context'
import {
  customerSearchCondition,
  customerSearchText,
  emailKey,
  emailRows,
  insertContacts,
  loadEmails,
  loadPhones,
  nextVersion,
  phoneKey,
  phoneRows,
  refreshCustomerDerived,
  requestStats,
  unreferencedFiles,
  type EmailRow,
  type PhoneRow,
} from './customers-common'

// ——— Tipuri ———

export type CustomerListItem = {
  id: number
  name: string
  kind: CustomerKind
  company: string | null
  primaryPhone: string | null
  /** Câte cereri are și când a fost ultima; null fără „Vede” la Cereri (ce cere un client ține de cereri). */
  requestCount: number | null
  lastRequestAt: Date | null
  /** Cereri legate nesigur de client („de verificat”); null când colegul nu vede cererile. */
  reviewCount: number | null
}

/** O pagină din listă: `total` spune câți sunt în tot; `reviewTotal` câți sunt „de verificat” (null fără drept la cereri). */
export type CustomerList = { items: CustomerListItem[]; total: number; limit: number; reviewTotal: number | null }

export type CustomerNote = { id: number; text: string; createdAt: Date; authorName: string | null }

export type CustomerFile = {
  fileId: number
  title: string | null
  note: string | null
  originalName: string
  mimeType: string
  sizeBytes: number
  createdAt: Date
  uploadedByName: string | null
}

export type CustomerRequestEntry = {
  id: number
  createdAt: Date
  origin: QuoteOrigin
  stage: QuoteStage
  itemCount: number
  firstItem: string | null
  needsHelp: boolean
  offerTotalBani: number | null
  customerReview: string | null
}

export type CustomerOfferEntry = {
  id: number
  requestId: number
  sentAt: Date
  sentVia: OfferChannel
  totalBani: number
  sentByName: string | null
}

export type CustomerSummary = {
  requestCount: number
  firstRequestAt: Date | null
  lastRequestAt: Date | null
  offersSent: number
  wonCount: number
  wonValueBani: number
  reviewCount: number
}

export type CustomerTimelineEntry =
  | { kind: 'request'; at: Date; request: CustomerRequestEntry }
  | { kind: 'offer'; at: Date; offer: CustomerOfferEntry }
  | { kind: 'note'; at: Date; note: CustomerNote }
  | { kind: 'file'; at: Date; file: CustomerFile }

export type CustomerDetail = {
  id: number
  name: string
  kind: CustomerKind
  company: string | null
  cui: string | null
  address: string | null
  tags: string[]
  source: CustomerSource
  primaryPhone: string | null
  version: number
  createdAt: Date
  updatedAt: Date
  phones: PhoneRow[]
  emails: EmailRow[]
  notes: CustomerNote[]
  files: CustomerFile[]
  /** Câte cereri are; null fără „Vede” la Cereri. */
  requestCount: number | null
  /** Are cereri (fără câte sau care): ștergerea e refuzată, iar butonul spune de ce. */
  hasRequests: boolean
  /** Cererile, ofertele și rezumatul; null fără „Vede” la Cereri. */
  sales: {
    summary: CustomerSummary
    requests: CustomerRequestEntry[]
    offers: CustomerOfferEntry[]
    /** Se văd doar ultimele CUSTOMER_HISTORY_LIMIT cereri / oferte. */
    truncated: boolean
  } | null
  /** Tot ce s-a întâmplat, cele mai noi primele: cereri și oferte (doar cu drept la cereri), note, fișiere. */
  timeline: CustomerTimelineEntry[]
}

export type MergeCandidate = {
  id: number
  name: string
  company: string | null
  primaryPhone: string | null
  /** Null fără „Vede” la Cereri. */
  requestCount: number | null
  version: number
}

// ——— Mesaje și limite ———

export const CUSTOMER_LIST_LIMIT = 500
export const CUSTOMER_HISTORY_LIMIT = 100
const NOTES_LIMIT = 500
const MERGE_CANDIDATES_LIMIT = 6

export const CUSTOMER_CONFLICT = 'Altcineva a schimbat clientul între timp. Reîncarcă pagina.'
export const CUSTOMER_HAS_REQUESTS = 'Are cereri. Unește-l cu alt client sau păstrează-l.'
export const MERGE_NEEDS_RIGHTS =
  'Unirea clienților cere „Modifică” și „Șterge” la Clienți. Cere-i unui administrator dreptul.'
export const REVIEW_NEEDS_REQUESTS =
  'Ca să vezi clienții de verificat îți trebuie dreptul „Vede” la Cereri. Cere-i unui administrator să ți-l dea.'
const NOT_FOUND = 'Clientul nu mai există. Poate l-a șters sau l-a unit cineva între timp.'
const BAD_REFERENCE = 'Nu știm ce client vrei să schimbi. Reîncarcă pagina și încearcă din nou.'
const MERGE_GONE = 'Unul dintre clienți nu mai există. Reîncarcă pagina.'
const MERGE_CONFLICT = 'Unul dintre clienți s-a schimbat între timp. Reîncarcă pagina și uită-te din nou înainte să-i unești.'

/** Câmpurile pe care le schimbă omul, cu numele lor din istoric („A schimbat clientul X: firma, telefoanele.”). */
const FIELD_LABELS = {
  name: 'numele',
  kind: 'felul',
  company: 'firma',
  cui: 'CUI-ul',
  address: 'adresa',
  tags: 'etichetele',
  phones: 'telefoanele',
  emails: 'emailurile',
} as const

type CustomerFields = {
  name: string
  kind: CustomerKind
  company: string | null
  cui: string | null
  address: string | null
  tags: string[]
}

type CustomerInput = { fields: CustomerFields; phones: PhoneRow[]; emails: EmailRow[] }

const refSchema = z.object({ id: idSchema, version: idSchema })

// ——— Formularul ———

/** Doar câmpurile formularului, cu valorile goale acolo unde lipsesc. */
const formInput = (input: unknown): Record<string, unknown> => {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return Object.fromEntries(
    Object.entries(emptyCustomerForm).map(([key, empty]) => [key, source[key] ?? (Array.isArray(empty) ? [] : empty)]),
  )
}

const readInput = (input: unknown): Result<CustomerInput> => {
  const parsed = customerFormSchema.safeParse(formInput(input))
  if (!parsed.success) return invalidInput(parsed.error)
  const form = parsed.data
  if (!normalizeSearch(form.name)) {
    return invalid('Verifică ce e marcat cu roșu și încearcă din nou.', {
      name: 'Numele trebuie să aibă și litere sau cifre.',
    })
  }
  return ok({
    fields: {
      name: form.name,
      kind: form.kind,
      company: form.company || null,
      cui: form.cui || null,
      address: form.address || null,
      tags: parseTags(form.tags),
    },
    phones: phoneRows(form.phones.map((row) => row.number)),
    emails: emailRows(form.emails.map((row) => row.email)),
  })
}

// ——— Lista ———

const listColumns = (stats: ReturnType<typeof requestStats>) => ({
  id: customers.id,
  name: customers.name,
  kind: customers.kind,
  company: customers.company,
  primaryPhone: customers.primaryPhone,
  requestCount: sql<number>`coalesce(${stats.requestCount}, 0)`.mapWith(Number),
  lastRequestAt: stats.lastRequestAt,
  reviewCount: sql<number>`coalesce(${stats.reviewCount}, 0)`.mapWith(Number),
})

/**
 * Ordinea listelor: cei cu cereri sau schimbări recente primii. Fără „Vede” la Cereri, doar după schimbări,
 * ca nici ordinea să nu spună cine a cerut ceva de curând.
 */
const recentFirst = (stats: ReturnType<typeof requestStats>, seesRequests: boolean): SQL =>
  seesRequests ? sql`greatest(${stats.lastRequestAt}, ${customers.updatedAt}) desc` : sql`${customers.updatedAt} desc`

/**
 * Lista clienților, cei cu cereri sau schimbări recente primii. Căutarea: nume, firmă, CUI, telefon (și după
 * cifre), email, fără diacritice. `review` = doar clienții cu cereri „de verificat” (cere „Vede” la Cereri).
 */
export const listCustomers = async (
  ctx: ServiceContext,
  input: { search?: string | null; review?: boolean } = {},
): Promise<Result<CustomerList>> => {
  const allowed = requirePermission(ctx, 'clienti', 'read')
  if (!allowed.ok) return allowed
  const seesRequests = can(allowed.data, 'cereri', 'read')
  if (input.review && !seesRequests) return forbidden(REVIEW_NEEDS_REQUESTS)

  const stats = requestStats(ctx.db)
  const where = and(customerSearchCondition(input.search), input.review ? gt(stats.reviewCount, 0) : undefined)
  const [rows, totals, reviews] = await Promise.all([
    ctx.db
      .select(listColumns(stats))
      .from(customers)
      .leftJoin(stats, eq(stats.customerId, customers.id))
      .where(where)
      .orderBy(recentFirst(stats, seesRequests), desc(customers.id))
      .limit(CUSTOMER_LIST_LIMIT),
    ctx.db.select({ total: count() }).from(customers).leftJoin(stats, eq(stats.customerId, customers.id)).where(where),
    seesRequests ? ctx.db.select({ total: count() }).from(stats).where(gt(stats.reviewCount, 0)) : Promise.resolve(null),
  ])
  return ok({
    items: rows.map(
      (row): CustomerListItem =>
        seesRequests ? row : { ...row, requestCount: null, lastRequestAt: null, reviewCount: null },
    ),
    total: totals[0]?.total ?? 0,
    limit: CUSTOMER_LIST_LIMIT,
    reviewTotal: reviews ? (reviews[0]?.total ?? 0) : null,
  })
}

// ——— Un client ———

const loadNotes = (db: DbOrTx, customerId: number): Promise<CustomerNote[]> =>
  db
    .select({ id: customerNotes.id, text: customerNotes.text, createdAt: customerNotes.createdAt, authorName: users.name })
    .from(customerNotes)
    .leftJoin(users, eq(users.id, customerNotes.authorId))
    .where(eq(customerNotes.customerId, customerId))
    .orderBy(desc(customerNotes.createdAt), desc(customerNotes.id))
    .limit(NOTES_LIMIT)

const loadFiles = (db: DbOrTx, customerId: number): Promise<CustomerFile[]> =>
  db
    .select({
      fileId: customerFiles.fileId,
      title: customerFiles.title,
      note: customerFiles.note,
      originalName: files.originalName,
      mimeType: files.mimeType,
      sizeBytes: files.sizeBytes,
      createdAt: files.createdAt,
      uploadedByName: users.name,
    })
    .from(customerFiles)
    .innerJoin(files, eq(files.id, customerFiles.fileId))
    .leftJoin(users, eq(users.id, files.uploadedById))
    .where(eq(customerFiles.customerId, customerId))
    .orderBy(desc(files.createdAt), desc(files.id))

const countRequests = async (db: DbOrTx, customerId: number): Promise<number> => {
  const [row] = await db.select({ value: count() }).from(quoteRequests).where(eq(quoteRequests.customerId, customerId))
  return row?.value ?? 0
}

/** Rezumatul ca azi (CustomerSummary.tsx): prima și ultima cerere, oferte trimise, câștigate și valoarea lor. */
const loadSummary = async (db: DbOrTx, customerId: number): Promise<CustomerSummary> => {
  const [row] = await db
    .select({
      requestCount: sql<number>`count(*)::int`,
      firstRequestAt: min(quoteRequests.createdAt),
      lastRequestAt: max(quoteRequests.createdAt),
      offersSent: sql<number>`(count(*) filter (where ${quoteRequests.offerSentAt} is not null))::int`,
      wonCount: sql<number>`(count(*) filter (where ${quoteRequests.stage} = 'castigata'))::int`,
      wonValueBani: sql<number>`coalesce(sum(${quoteRequests.offerTotalBani}) filter (where ${quoteRequests.stage} = 'castigata'), 0)`.mapWith(
        Number,
      ),
      reviewCount: sql<number>`(count(*) filter (where ${quoteRequests.customerReview} is not null and ${quoteRequests.customerReview} <> ''))::int`,
    })
    .from(quoteRequests)
    .where(eq(quoteRequests.customerId, customerId))
  return (
    row ?? { requestCount: 0, firstRequestAt: null, lastRequestAt: null, offersSent: 0, wonCount: 0, wonValueBani: 0, reviewCount: 0 }
  )
}

const loadRequests = async (db: DbOrTx, customerId: number): Promise<CustomerRequestEntry[]> => {
  const ofCustomer = db.select({ id: quoteRequests.id }).from(quoteRequests).where(eq(quoteRequests.customerId, customerId))
  const items = db
    .select({
      requestId: quoteRequestItems.requestId,
      itemCount: sql<number>`count(*)::int`.as('item_count'),
      firstItem: sql<string | null>`(array_agg(${quoteRequestItems.label} order by ${quoteRequestItems.position}, ${quoteRequestItems.id}))[1]`.as(
        'first_item',
      ),
    })
    .from(quoteRequestItems)
    .where(inArray(quoteRequestItems.requestId, ofCustomer))
    .groupBy(quoteRequestItems.requestId)
    .as('request_items')
  return db
    .select({
      id: quoteRequests.id,
      createdAt: quoteRequests.createdAt,
      origin: quoteRequests.origin,
      stage: quoteRequests.stage,
      itemCount: sql<number>`coalesce(${items.itemCount}, 0)`.mapWith(Number),
      firstItem: items.firstItem,
      needsHelp: quoteRequests.needsHelp,
      offerTotalBani: quoteRequests.offerTotalBani,
      customerReview: quoteRequests.customerReview,
    })
    .from(quoteRequests)
    .leftJoin(items, eq(items.requestId, quoteRequests.id))
    .where(eq(quoteRequests.customerId, customerId))
    .orderBy(desc(quoteRequests.createdAt), desc(quoteRequests.id))
    .limit(CUSTOMER_HISTORY_LIMIT)
}

const loadOffers = (db: DbOrTx, customerId: number): Promise<CustomerOfferEntry[]> =>
  db
    .select({
      id: quoteOfferSends.id,
      requestId: quoteOfferSends.requestId,
      sentAt: quoteOfferSends.sentAt,
      sentVia: quoteOfferSends.sentVia,
      totalBani: quoteOfferSends.totalBani,
      sentByName: users.name,
    })
    .from(quoteOfferSends)
    .innerJoin(quoteRequests, eq(quoteRequests.id, quoteOfferSends.requestId))
    .leftJoin(users, eq(users.id, quoteOfferSends.sentById))
    .where(eq(quoteRequests.customerId, customerId))
    .orderBy(desc(quoteOfferSends.sentAt), desc(quoteOfferSends.id))
    .limit(CUSTOMER_HISTORY_LIMIT)

export const getCustomer = async (ctx: ServiceContext, id: unknown): Promise<Result<CustomerDetail>> => {
  const allowed = requirePermission(ctx, 'clienti', 'read')
  if (!allowed.ok) return allowed

  const customerId = parseId(id)
  if (customerId === null) return notFound(NOT_FOUND)

  const [row] = await ctx.db.select().from(customers).where(eq(customers.id, customerId))
  if (!row) return notFound(NOT_FOUND)

  const seesRequests = can(allowed.data, 'cereri', 'read')
  const [phones, emails, notes, fileRows, requestCount, sales] = await Promise.all([
    loadPhones(ctx.db, customerId),
    loadEmails(ctx.db, customerId),
    loadNotes(ctx.db, customerId),
    loadFiles(ctx.db, customerId),
    countRequests(ctx.db, customerId),
    seesRequests
      ? Promise.all([loadSummary(ctx.db, customerId), loadRequests(ctx.db, customerId), loadOffers(ctx.db, customerId)])
      : Promise.resolve(null),
  ])

  const timeline: CustomerTimelineEntry[] = [
    ...notes.map((note) => ({ kind: 'note' as const, at: note.createdAt, note })),
    ...fileRows.map((file) => ({ kind: 'file' as const, at: file.createdAt, file })),
    ...(sales?.[1] ?? []).map((request) => ({ kind: 'request' as const, at: request.createdAt, request })),
    ...(sales?.[2] ?? []).map((offer) => ({ kind: 'offer' as const, at: offer.sentAt, offer })),
  ].sort((a, b) => b.at.getTime() - a.at.getTime())

  return ok({
    id: row.id,
    name: row.name,
    kind: row.kind,
    company: row.company,
    cui: row.cui,
    address: row.address,
    tags: row.tags,
    source: row.source,
    primaryPhone: row.primaryPhone,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    phones: phones.map(({ number, normalized }) => ({ number, normalized })),
    emails: emails.map(({ email, normalized }) => ({ email, normalized })),
    notes,
    files: fileRows,
    requestCount: seesRequests ? requestCount : null,
    hasRequests: requestCount > 0,
    sales: sales
      ? {
          summary: sales[0],
          requests: sales[1],
          offers: sales[2],
          truncated: sales[0].requestCount > sales[1].length || sales[2].length >= CUSTOMER_HISTORY_LIMIT,
        }
      : null,
    timeline,
  })
}

// ——— Adăugare, schimbare, ștergere ———

export const createCustomer = async (ctx: ServiceContext, input: unknown): Promise<Result<{ id: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const read = readInput(input)
  if (!read.ok) return read
  const { fields, phones, emails } = read.data

  return ctx.db.transaction(async (tx) => {
    const [row] = await tx
      .insert(customers)
      .values({
        ...fields,
        source: 'manual',
        primaryPhone: phones[0]?.number ?? null,
        searchText: customerSearchText(fields, phones, emails),
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      .returning({ id: customers.id })
    await insertContacts(tx, row!.id, phones, emails)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'customer',
      entityId: row!.id,
      action: 'create',
      summary: `A adăugat clientul „${fields.name}”.`,
      at: ctx.now,
    })
    return ok({ id: row!.id })
  })
}

/** `input` = câmpurile formularului plus `id` și `version` (versiunea citită când s-a deschis pagina). */
export const updateCustomer = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const read = readInput(input)
  if (!read.ok) return read
  const { fields, phones, emails } = read.data

  return ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
    // Rândul blocat până la sfârșitul tranzacției: două salvări simultane nu trec amândouă.
    const [current] = await tx.select().from(customers).where(eq(customers.id, id)).for('update')
    if (!current) return notFound(NOT_FOUND)
    if (current.version !== version) return conflict(CUSTOMER_CONFLICT)

    const currentPhones = await loadPhones(tx, id)
    const currentEmails = await loadEmails(tx, id)
    const changes = diffChanges(
      {
        name: current.name,
        kind: current.kind,
        company: current.company,
        cui: current.cui,
        address: current.address,
        tags: current.tags,
        phones: currentPhones.map((row) => row.number),
        emails: currentEmails.map((row) => row.email),
      },
      { ...fields, phones: phones.map((row) => row.number), emails: emails.map((row) => row.email) },
    )
    if (!changes) return ok({ id, version })

    const [saved] = await tx
      .update(customers)
      .set({
        ...fields,
        primaryPhone: phones[0]?.number ?? null,
        searchText: customerSearchText(fields, phones, emails),
        version: nextVersion(),
        updatedAt: ctx.now,
      })
      .where(and(eq(customers.id, id), eq(customers.version, version)))
      .returning({ version: customers.version })
    // Cu rândul blocat nu se poate întâmpla; dacă totuși se întâmplă, nu s-a scris nimic.
    if (!saved) return conflict(CUSTOMER_CONFLICT)

    // Telefoanele și emailurile se scriu din nou, în ordinea din formular (nimic altceva nu ține de id-ul lor).
    if (changes.phones) {
      await tx.delete(customerPhones).where(eq(customerPhones.customerId, id))
      await insertContacts(tx, id, phones, [])
    }
    if (changes.emails) {
      await tx.delete(customerEmails).where(eq(customerEmails.customerId, id))
      await insertContacts(tx, id, [], emails)
    }

    const labels = Object.keys(changes).map((key) => FIELD_LABELS[key as keyof typeof FIELD_LABELS])
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'customer',
      entityId: id,
      action: 'update',
      summary: `A schimbat clientul „${fields.name}”: ${labels.join(', ')}.`,
      changes,
      at: ctx.now,
    })
    return ok({ id, version: saved.version })
  })
}

/** Șterge fișierele de pe disc după ce tranzacția s-a salvat. O eroare aici nu mai strică ștergerea din bază. */
export const removeStoredFiles = async (storageKeys: readonly string[]): Promise<void> => {
  for (const key of storageKeys) {
    try {
      await deleteStoredFile(key)
    } catch (error) {
      console.error(`[clienti] N-am putut șterge fișierul ${key} de pe disc:`, error instanceof Error ? error.message : error)
    }
  }
}

/**
 * Șterge clientul, cu telefoanele, emailurile, notele și fișierele lui (din bază întâi, în tranzacție; de
 * pe disc după). Refuză dacă are cereri: o cerere fără client s-ar pierde din vedere.
 * Cere `version`: refuză dacă clientul s-a schimbat după ce omul a văzut confirmarea.
 */
export const deleteCustomer = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; name: string; deletedFiles: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce client vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  const result = await ctx.db.transaction(
    async (tx): Promise<Result<{ id: number; name: string; deletedFiles: number; storageKeys: string[] }>> => {
      // Cu clientul blocat, nicio cerere nouă nu se poate lega de el până la sfârșitul tranzacției.
      const [current] = await tx.select().from(customers).where(eq(customers.id, id)).for('update')
      if (!current) return notFound(NOT_FOUND)
      if (current.version !== version) return conflict(CUSTOMER_CONFLICT)
      if ((await countRequests(tx, id)) > 0) return conflict(CUSTOMER_HAS_REQUESTS)

      const phones = await loadPhones(tx, id)
      const emails = await loadEmails(tx, id)
      const [notes] = await tx.select({ value: count() }).from(customerNotes).where(eq(customerNotes.customerId, id))
      const fileIds = (
        await tx.select({ fileId: customerFiles.fileId }).from(customerFiles).where(eq(customerFiles.customerId, id))
      ).map((row) => row.fileId)

      // Telefoanele, emailurile, notele și legăturile cu fișierele se șterg odată cu clientul (cascade).
      await tx.delete(customers).where(eq(customers.id, id))
      const orphans = await unreferencedFiles(tx, fileIds)
      if (orphans.length > 0) {
        await tx.delete(files).where(
          inArray(
            files.id,
            orphans.map((file) => file.id),
          ),
        )
      }

      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'customer',
        entityId: id,
        action: 'delete',
        summary: `A șters clientul „${current.name}”.${orphans.length > 0 ? ` ${countRo(orphans.length, 'Un fișier s-a șters', 'fișiere s-au șters')} odată cu el.` : ''}`,
        changes: {
          name: { from: current.name, to: null },
          kind: { from: current.kind, to: null },
          company: { from: current.company, to: null },
          cui: { from: current.cui, to: null },
          address: { from: current.address, to: null },
          tags: { from: current.tags, to: null },
          source: { from: current.source, to: null },
          phones: { from: phones.map((row) => row.number), to: [] },
          emails: { from: emails.map((row) => row.email), to: [] },
          notes: { from: notes?.value ?? 0, to: 0 },
          fileIds: { from: fileIds, to: [] },
        },
        at: ctx.now,
      })
      return ok({ id, name: current.name, deletedFiles: orphans.length, storageKeys: orphans.map((file) => file.storageKey) })
    },
  )
  if (!result.ok) return result
  await removeStoredFiles(result.data.storageKeys)
  return ok({ id: result.data.id, name: result.data.name, deletedFiles: result.data.deletedFiles })
}

// ——— Note ———

/** O notă despre client („Le văd doar colegii”), cu autorul și momentul. */
export const addCustomerNote = async (
  ctx: ServiceContext,
  input: { customerId: unknown; text: unknown },
): Promise<Result<{ id: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const customerId = parseId(input?.customerId)
  if (customerId === null) return notFound(NOT_FOUND)
  const parsed = customerNoteSchema.safeParse({ text: input.text })
  if (!parsed.success) return invalidInput(parsed.error)
  const { text } = parsed.data

  return ctx.db.transaction(async (tx): Promise<Result<{ id: number }>> => {
    // Blocat cât se scrie nota: nu poate fi șters sau unit între timp.
    const [customer] = await tx.select({ name: customers.name }).from(customers).where(eq(customers.id, customerId)).for('share')
    if (!customer) return notFound(NOT_FOUND)
    const [note] = await tx
      .insert(customerNotes)
      .values({ customerId, authorId: actor.id, text, createdAt: ctx.now })
      .returning({ id: customerNotes.id })
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'customer',
      entityId: customerId,
      action: 'update',
      summary: `A scris o notă la clientul „${customer.name}”.`,
      changes: { note: { from: null, to: text } },
      at: ctx.now,
    })
    return ok({ id: note!.id })
  })
}

// ——— Client dublat? ———

/**
 * Posibilele dubluri ale unui client, pentru „Client dublat?”: fără căutare, cei cu același nume sau cu un
 * telefon / email comun; cu căutare (cel puțin 2 caractere), oricare se potrivește. Fără clientul însuși.
 */
export const customerMergeCandidates = async (
  ctx: ServiceContext,
  input: { customerId: unknown; search?: string | null },
): Promise<Result<{ items: MergeCandidate[]; searched: boolean }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'read')
  if (!allowed.ok) return allowed

  const customerId = parseId(input?.customerId)
  if (customerId === null) return notFound(NOT_FOUND)
  const [self] = await ctx.db.select({ name: customers.name }).from(customers).where(eq(customers.id, customerId))
  if (!self) return notFound(NOT_FOUND)

  const seesRequests = can(allowed.data, 'cereri', 'read')
  const search = (input.search ?? '').trim()
  const searched = search.length >= 2
  let match: SQL | undefined
  // Fără căutare: întâi cei cu un telefon sau email comun (aproape sigur același om), apoi cei cu același nume.
  let sameContact: SQL | undefined
  if (searched) {
    match = customerSearchCondition(search)
  } else {
    const phones = (await loadPhones(ctx.db, customerId)).flatMap((row) => (row.normalized ? [row.normalized] : []))
    const emails = (await loadEmails(ctx.db, customerId)).flatMap((row) => (row.normalized ? [row.normalized] : []))
    const nameTerms = searchTerms(self.name)
    sameContact = or(
      phones.length > 0
        ? inArray(
            customers.id,
            ctx.db.select({ id: customerPhones.customerId }).from(customerPhones).where(inArray(customerPhones.normalized, phones)),
          )
        : undefined,
      emails.length > 0
        ? inArray(
            customers.id,
            ctx.db.select({ id: customerEmails.customerId }).from(customerEmails).where(inArray(customerEmails.normalized, emails)),
          )
        : undefined,
    )
    match = or(
      sameContact,
      nameTerms.length > 0 ? and(...nameTerms.map((term) => like(customers.searchText, likeContains(term)))) : undefined,
    )
  }
  if (!match) return ok({ items: [], searched })

  const stats = requestStats(ctx.db)
  const rows = await ctx.db
    .select({
      id: customers.id,
      name: customers.name,
      company: customers.company,
      primaryPhone: customers.primaryPhone,
      requestCount: sql<number>`coalesce(${stats.requestCount}, 0)`.mapWith(Number),
      version: customers.version,
    })
    .from(customers)
    .leftJoin(stats, eq(stats.customerId, customers.id))
    .where(and(ne(customers.id, customerId), match))
    .orderBy(
      ...(sameContact ? [sql`case when ${sameContact} then 0 else 1 end`] : []),
      recentFirst(stats, seesRequests),
      desc(customers.id),
    )
    .limit(MERGE_CANDIDATES_LIMIT)
  const items = rows.map((row): MergeCandidate => (seesRequests ? row : { ...row, requestCount: null }))
  return ok({ items, searched })
}

const mergeSchema = z.object({
  keepId: idSchema,
  keepVersion: idSchema,
  duplicateId: idSchema,
  duplicateVersion: idSchema,
})

const movedRequestsText = (count: number) =>
  count === 0 ? 'nicio cerere mutată' : count === 1 ? 'o cerere mutată' : `${countRo(count, '', 'cereri')} mutate`

const unionTags = (first: readonly string[], second: readonly string[]): string[] => {
  const seen = new Set<string>()
  return [...first, ...second].filter((tag) => {
    const key = tag.trim().toLowerCase()
    if (!key || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/**
 * Unește clientul dublat (`duplicateId`) în cel deschis (`keepId`), ca în customerMerge.ts de azi: îi mută
 * cererile (fără semnul „de verificat”), telefoanele, emailurile, etichetele, notele și fișierele; completează
 * firma, CUI-ul și adresa unde lipsesc; lasă o notă despre unire și șterge dublura. Totul într-o tranzacție.
 * Cere „Modifică” și „Șterge” la Clienți și versiunile văzute ale ambilor clienți.
 */
export const mergeCustomers = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ keepId: number; version: number; duplicateName: string; movedRequests: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'update')
  if (!allowed.ok) return isActive(ctx.actor) ? forbidden(MERGE_NEEDS_RIGHTS) : allowed
  if (!can(allowed.data, 'clienti', 'delete')) return forbidden(MERGE_NEEDS_RIGHTS)
  const actor = allowed.data

  const parsed = mergeSchema.safeParse(input)
  if (!parsed.success) return invalid('Nu știm ce clienți vrei să unești. Reîncarcă pagina și încearcă din nou.')
  const { keepId, keepVersion, duplicateId, duplicateVersion } = parsed.data
  if (keepId === duplicateId) return invalid('Alege alt client decât cel deschis.')

  return ctx.db.transaction(
    async (tx): Promise<Result<{ keepId: number; version: number; duplicateName: string; movedRequests: number }>> => {
      // Amândoi blocați, în ordinea id-urilor (două uniri în sens opus nu se blochează reciproc).
      const rows = await tx
        .select()
        .from(customers)
        .where(inArray(customers.id, [keepId, duplicateId]))
        .orderBy(asc(customers.id))
        .for('update')
      const keep = rows.find((row) => row.id === keepId)
      const duplicate = rows.find((row) => row.id === duplicateId)
      if (!keep || !duplicate) return notFound(MERGE_GONE)
      if (keep.version !== keepVersion || duplicate.version !== duplicateVersion) return conflict(MERGE_CONFLICT)

      const requestIds = (
        await tx
          .select({ id: quoteRequests.id })
          .from(quoteRequests)
          .where(eq(quoteRequests.customerId, duplicateId))
          .orderBy(asc(quoteRequests.id))
          .for('update')
      ).map((row) => row.id)
      const keepPhones = await loadPhones(tx, keepId)
      const duplicatePhones = await loadPhones(tx, duplicateId)
      const keepEmails = await loadEmails(tx, keepId)
      const duplicateEmails = await loadEmails(tx, duplicateId)
      const keepFileIds = (
        await tx.select({ fileId: customerFiles.fileId }).from(customerFiles).where(eq(customerFiles.customerId, keepId))
      ).map((row) => row.fileId)
      const duplicateFileIds = (
        await tx.select({ fileId: customerFiles.fileId }).from(customerFiles).where(eq(customerFiles.customerId, duplicateId))
      ).map((row) => row.fileId)
      const duplicateNoteIds = (
        await tx.select({ id: customerNotes.id }).from(customerNotes).where(eq(customerNotes.customerId, duplicateId))
      ).map((row) => row.id)

      // Telefoanele și emailurile pe care clientul păstrat le are deja se sar: după numărul normalizat sau,
      // la cele care nu arată a număr („int. 12”), după text.
      const splitContacts = <T extends { id: number }>(kept: T[], incoming: T[], key: (row: T) => string) => {
        const seen = new Set(kept.map(key))
        const moving: T[] = []
        const repeated: T[] = []
        for (const row of incoming) {
          if (seen.has(key(row))) repeated.push(row)
          else {
            seen.add(key(row))
            moving.push(row)
          }
        }
        return { moving, repeated }
      }
      const phones = splitContacts(keepPhones, duplicatePhones, phoneKey)
      const emails = splitContacts(keepEmails, duplicateEmails, emailKey)
      // Cât încape în formular: peste, omul nu l-ar mai putea salva. Se refuză înainte de orice scriere.
      if (keepPhones.length + phones.moving.length > CUSTOMER_LIMITS.phones) {
        return invalid(`Clientul ar avea peste ${CUSTOMER_LIMITS.phones} telefoane. Șterge întâi ce nu mai e bun.`)
      }
      if (keepEmails.length + emails.moving.length > CUSTOMER_LIMITS.emails) {
        return invalid(`Clientul ar avea peste ${CUSTOMER_LIMITS.emails} emailuri. Șterge întâi ce nu mai e bun.`)
      }

      // De aici se scrie: orice problemă se aruncă, ca Postgres să anuleze tot.

      // Cererile trec la clientul păstrat; semnul „de verificat” dispare (legătura e acum aleasă de un om).
      if (requestIds.length > 0) {
        await tx
          .update(quoteRequests)
          .set({
            customerId: keepId,
            customerReview: null,
            version: sql`${quoteRequests.version} + 1`,
            updatedAt: ctx.now,
          })
          .where(eq(quoteRequests.customerId, duplicateId))
      }

      // Dublurile se șterg întâi (indexul unic pe client), apoi restul trec la clientul păstrat, la sfârșitul listei.
      if (phones.repeated.length > 0) {
        await tx.delete(customerPhones).where(
          inArray(
            customerPhones.id,
            phones.repeated.map((row) => row.id),
          ),
        )
      }
      const phoneStart = keepPhones.reduce((highest, row) => Math.max(highest, row.position + 1), 0)
      for (const [index, row] of phones.moving.entries()) {
        await tx.update(customerPhones).set({ customerId: keepId, position: phoneStart + index }).where(eq(customerPhones.id, row.id))
      }

      if (emails.repeated.length > 0) {
        await tx.delete(customerEmails).where(
          inArray(
            customerEmails.id,
            emails.repeated.map((row) => row.id),
          ),
        )
      }
      const emailStart = keepEmails.reduce((highest, row) => Math.max(highest, row.position + 1), 0)
      for (const [index, row] of emails.moving.entries()) {
        await tx.update(customerEmails).set({ customerId: keepId, position: emailStart + index }).where(eq(customerEmails.id, row.id))
      }

      await tx.update(customerNotes).set({ customerId: keepId }).where(eq(customerNotes.customerId, duplicateId))

      // Un fișier legat de amândoi rămâne o singură dată, la clientul păstrat.
      if (keepFileIds.length > 0) {
        await tx
          .delete(customerFiles)
          .where(and(eq(customerFiles.customerId, duplicateId), inArray(customerFiles.fileId, keepFileIds)))
      }
      await tx.update(customerFiles).set({ customerId: keepId }).where(eq(customerFiles.customerId, duplicateId))

      const moved = movedRequestsText(requestIds.length)
      await tx.insert(customerNotes).values({
        customerId: keepId,
        authorId: actor.id,
        text: `Unit cu clientul „${duplicate.name}” (#${duplicate.id}): ${moved} aici.`,
        createdAt: ctx.now,
      })

      const before = { kind: keep.kind, company: keep.company, cui: keep.cui, address: keep.address, tags: keep.tags }
      const after = {
        kind: keep.kind === 'person' && duplicate.kind !== 'person' ? duplicate.kind : keep.kind,
        company: keep.company || duplicate.company,
        cui: keep.cui || duplicate.cui,
        address: keep.address || duplicate.address,
        tags: unionTags(keep.tags, duplicate.tags),
      }
      const [saved] = await tx
        .update(customers)
        .set({ ...after, version: nextVersion(), updatedAt: ctx.now })
        .where(and(eq(customers.id, keepId), eq(customers.version, keepVersion)))
        .returning({ version: customers.version })
      if (!saved) throw new Error('Clientul păstrat s-a schimbat în timpul unirii.')

      await tx.delete(customers).where(eq(customers.id, duplicateId))
      await refreshCustomerDerived(tx, keepId)

      const duplicateSnapshot = {
        id: duplicate.id,
        name: duplicate.name,
        kind: duplicate.kind,
        company: duplicate.company,
        cui: duplicate.cui,
        address: duplicate.address,
        tags: duplicate.tags,
        source: duplicate.source,
        phones: duplicatePhones.map((row) => row.number),
        emails: duplicateEmails.map((row) => row.email),
        /** Notele și fișierele mutate la clientul păstrat (un fișier legat de amândoi rămâne o dată). */
        noteIds: duplicateNoteIds,
        fileIds: duplicateFileIds,
      }
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'customer',
        entityId: keepId,
        action: 'merge',
        summary: `A unit aici clientul „${duplicate.name}”: ${moved}.`,
        changes: {
          ...(diffChanges(before, after) ?? {}),
          mergedCustomer: { from: duplicateSnapshot, to: null },
          requestIds: { from: [], to: requestIds },
        },
        at: ctx.now,
      })
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'customer',
        entityId: duplicateId,
        action: 'delete',
        summary: `L-a unit în clientul „${keep.name}” (#${keep.id}) și l-a șters: ${moved}.`,
        changes: {
          ...Object.fromEntries(Object.entries(duplicateSnapshot).map(([key, value]) => [key, { from: value, to: null }])),
          mergedInto: { from: null, to: keepId },
          requestIds: { from: requestIds, to: [] },
        },
        at: ctx.now,
      })
      for (const requestId of requestIds) {
        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'quote_request',
          entityId: requestId,
          action: 'update',
          summary: `A mutat cererea la clientul „${keep.name}”, la unirea cu „${duplicate.name}”.`,
          changes: { customerId: { from: duplicateId, to: keepId } },
          at: ctx.now,
        })
      }

      return ok({ keepId, version: saved.version, duplicateName: duplicate.name, movedRequests: requestIds.length })
    },
  )
}

// ——— Telefon deja la alt client (semn în formular) ———

export type PhoneOwner = { normalized: string; customers: { id: number; name: string }[] }

/**
 * Pentru formularul de client: cine mai are telefoanele scrise (în afară de clientul deschis). E doar un
 * semn, nu o oprire: același număr la doi clienți e permis (un telefon de birou), dar de obicei e o dublură.
 */
export const customersWithPhones = async (
  ctx: ServiceContext,
  input: { phones: unknown; exceptId?: unknown },
): Promise<Result<PhoneOwner[]>> => {
  const allowed = requirePermission(ctx, 'clienti', 'read')
  if (!allowed.ok) return allowed

  const numbers = Array.isArray(input?.phones) ? input.phones.filter((value): value is string => typeof value === 'string') : []
  const keys = [
    ...new Set(numbers.slice(0, CUSTOMER_LIMITS.phones).flatMap((number) => normalizePhone(number) ?? [])),
  ]
  if (keys.length === 0) return ok([])
  const exceptId = parseId(input.exceptId)

  const rows = await ctx.db
    .select({ normalized: customerPhones.normalized, id: customers.id, name: customers.name })
    .from(customerPhones)
    .innerJoin(customers, eq(customers.id, customerPhones.customerId))
    .where(and(inArray(customerPhones.normalized, keys), exceptId ? ne(customers.id, exceptId) : undefined))
    .orderBy(asc(customers.name), asc(customers.id))
    .limit(30)

  const owners = new Map<string, PhoneOwner>()
  for (const row of rows) {
    const key = row.normalized!
    const owner = owners.get(key) ?? { normalized: key, customers: [] }
    owner.customers.push({ id: row.id, name: row.name })
    owners.set(key, owner)
  }
  return ok([...owners.values()])
}
