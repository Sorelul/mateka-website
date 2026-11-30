/**
 * Cererile de ofertă, în admin: listele de lucru („De sunat”, „De trimis oferta”…), pagina cererii,
 * „Cerere primită la telefon”, schimbarea contactului și a livrării, „Unde am rămas”, clientul legat,
 * notițele și ștergerea. Rândurile și oferta în lucru sunt în requests-lines.ts, fișierele în
 * requests-files.ts, trimiterea ofertei în requests-offer.ts, cererea de pe site în requests-site.ts.
 *
 * Ca la furnizori (modulul-model):
 * - drepturile se verifică primele (`requirePermission(ctx, 'cereri', …)`), intrarea trece prin zod;
 * - schimbarea și ștergerea cer versiunea văzută (`WHERE id = ? AND version = ?`, altfel `conflict`);
 *   notițele și fișierele nu o cer (se adaugă, nu se suprascrie nimic), dar o cresc (schema.md);
 *   fiecare schimbare întoarce versiunea nouă;
 * - istoricul se scrie în aceeași tranzacție; după o scriere, un eșec se aruncă (`abort`).
 * Ordinea blocajelor (customers-link): întâi `linkCustomer` sau clientul ales, apoi cererea.
 * Doar pe server.
 */
import type { DbOrTx } from '@mateka/db'
import {
  customers,
  files,
  products,
  quoteOfferSends,
  quoteRequestFiles,
  quoteRequestItems,
  quoteRequestNotes,
  quoteRequests,
  users,
} from '@mateka/db/schema'
import type {
  AuditChanges,
  CustomerKind,
  DeliveryMode,
  LostReason,
  OfferChannel,
  PriceBasis,
  PriceUnit,
  QuoteItemKind,
  QuoteOrigin,
  QuoteRequestSource,
  QuoteStage,
} from '@mateka/db/values'
import { and, asc, count, desc, eq, inArray, like, ne, or, sql, type SQL } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { countRo } from '../format'
import { joinRo } from '../forms/products'
import {
  catalogPriceSuggestion,
  chargedTransportBani,
  computeQuote,
  offerProblems,
  phoneRequestSchema,
  QUOTE_STAGE_LABELS,
  REQUEST_LISTS,
  requestContactSchema,
  requestNoteSchema,
  requestSearchText,
  stageChangeSchema,
  type RequestList as RequestListKey,
} from '../forms/requests'
import { can } from '../permissions'
import { likeContains, normalizePhone, searchTerms } from '../search'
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
import { phoneDigitsForSearch, unreferencedFiles } from './customers-common'
import { linkCustomer } from './customers-link'
import { resolveLine, type NewLine } from './requests-lines'
import {
  abort,
  bumpRequestVersion,
  forgetStoredFiles,
  inTransaction,
  loadItems,
  lockRequest,
  planRequest,
  REQUEST_BAD_REFERENCE,
  REQUEST_CONFLICT,
  REQUEST_NOT_FOUND,
  REQUEST_TOO_LARGE,
  requestPhoneNormalized,
  writePlan,
  type RequestPatch,
} from './requests-shared'

// ——— Tipuri ———

/** Un rând, pe scurt, în listă: „Dulap 5 × 15 cm · 4 m” × 20. */
export type RequestListLine = { kind: QuoteItemKind; label: string; quantity: number; unit: PriceUnit | null }

export type RequestListItem = {
  id: number
  stage: QuoteStage
  origin: QuoteOrigin
  name: string
  phone: string
  email: string | null
  delivery: DeliveryMode
  address: string | null
  needsHelp: boolean
  createdAt: Date
  stageChangedAt: Date
  offerSentAt: Date | null
  offerSentVia: OfferChannel | null
  offerTotalBani: number | null
  totalPieces: number
  totalVolumeM3: number
  customerId: number | null
  customerName: string | null
  customerKind: CustomerKind | null
  /** De ce trebuie verificată legătura cu clientul; null = sigură. */
  customerReview: string | null
  /** A câta cerere a clientului e (1 = prima); null fără client. */
  customerRequestNumber: number | null
  itemCount: number
  /** Primele LIST_PREVIEW_LINES rânduri. */
  lines: RequestListLine[]
  fileCount: number
  /** Ultima notiță a colegilor („Am vorbit, vrea livrare joi.”). */
  lastNote: { text: string; authorName: string | null; createdAt: Date } | null
}

export type RequestListCounts = Record<RequestListKey, number>

/** O pagină dintr-o listă de lucru: `total` câte sunt în tot; `counts` câte are fiecare listă (cu aceeași căutare). */
export type RequestListPage = { items: RequestListItem[]; total: number; limit: number; counts: RequestListCounts }

export type RequestDetailItem = {
  id: number
  position: number
  kind: QuoteItemKind
  productId: number | null
  /** Adresa produsului pe site, dacă se vede acolo. */
  productSlug: string | null
  label: string
  thicknessCm: number | null
  widthCm: number | null
  lengthM: number | null
  quantity: number
  unit: PriceUnit | null
  volumeM3: number | null
  unitPriceBani: number | null
  priceBasis: PriceBasis
  lineTotalBani: number | null
  /** Prețul standard (reducerea), pus de om; null = fără reducere. Nu vine niciodată din catalog. */
  listUnitPriceBani: number | null
  /** „adăugat de Sorin, la telefon”; null = l-a cerut clientul. */
  addedByName: string | null
  /**
   * Prețul de acum din catalog al produsului (și cel intern, la „Cere ofertă”), ca sugestie: rândurile
   * pornesc fără preț, iar omul alege „Folosește prețul din catalog”. Null fără produs sau fără preț.
   * Doar în admin.
   */
  suggestedPriceBani: number | null
  suggestedBasis: PriceBasis
}

export type RequestNote = { id: number; text: string; createdAt: Date; authorId: string | null; authorName: string | null }

export type RequestFile = {
  fileId: number
  originalName: string
  mimeType: string
  sizeBytes: number
  createdAt: Date
  /** Null = trimis de client, de pe site. */
  uploadedById: string | null
  uploadedByName: string | null
}

export type RequestOfferSend = {
  id: number
  /** A câta trimitere a cererii e (1, 2…): numărul ofertei e „<cerere>-<număr>”. */
  number: number
  sentAt: Date
  sentVia: OfferChannel
  recipient: string
  totalBani: number
  validUntil: Date | null
  sentByName: string | null
}

export type RequestCustomerSummary = {
  id: number
  name: string
  kind: CustomerKind
  company: string | null
  primaryPhone: string | null
  /** „Client din martie 2025”. */
  createdAt: Date
  /** Câte cereri are în tot (cu asta). */
  requestCount: number
  /** Câte alte cereri are („Vezi tot ce a cerut până acum”). */
  otherRequestCount: number
  /** De câte ori a cumpărat. */
  wonCount: number
  /** Cererea lui de dinainte de asta, cea mai nouă („Ultima: 12 octombrie, scândură…”). */
  previousRequest: { id: number; createdAt: Date; firstItem: string | null } | null
}

export type RequestDetail = {
  id: number
  version: number
  stage: QuoteStage
  stageChangedAt: Date
  lostReason: LostReason | null
  lostNote: string | null
  origin: QuoteOrigin
  createdAt: Date
  updatedAt: Date
  createdByName: string | null
  name: string
  phone: string
  phoneNormalized: string | null
  email: string | null
  delivery: DeliveryMode
  address: string | null
  message: string | null
  needsHelp: boolean
  projectNote: string | null
  smallOrderConfirmed: boolean
  customerReview: string | null
  /** A câta cerere a clientului e (1 = prima); null fără client. */
  customerRequestNumber: number | null
  /** Cererea e legată de un client (chiar dacă cine se uită nu are voie să vadă cine e). */
  customerLinked: boolean
  /** Clientul, pe scurt; doar cu „Vede” la Clienți (altfel null, chiar dacă e legat). */
  customer: RequestCustomerSummary | null
  totalPieces: number
  totalVolumeM3: number
  offer: {
    deliveryCostBani: number | null
    /** Transportul care intră în total (0 la ridicare din depozit). */
    chargedTransportBani: number
    validDays: number
    note: string | null
    totalBani: number | null
    /** Ce mai lipsește ca oferta să poată pleca; gol = gata. */
    problems: string[]
    sentAt: Date | null
    sentVia: OfferChannel | null
    validUntil: Date | null
    sentByName: string | null
  }
  consentAt: Date | null
  source: QuoteRequestSource | null
  items: RequestDetailItem[]
  notes: RequestNote[]
  files: RequestFile[]
  sends: RequestOfferSend[]
}

// ——— Mesaje și limite ———

export const REQUEST_LIST_LIMIT = 200
/** Câte rânduri apar la fiecare cerere în listă. */
export const LIST_PREVIEW_LINES = 3
/** „Așteaptă de mult”: oferte trimise de atâtea zile fără răspuns (Acasă, „De făcut azi”). */
export const WAITING_TOO_LONG_DAYS = 3

const CUSTOMER_GONE = 'Clientul ales nu mai există. Poate a fost unit sau șters între timp. Caută-l din nou.'
const NOTE_GONE = 'Notița nu mai există. Reîncarcă pagina.'
export const NOTE_NOT_YOURS =
  'Poți șterge doar notițele tale. Pentru ale altora îți trebuie dreptul „Șterge” la Cereri. Cere-i unui administrator.'

const refSchema = z.object({ id: idSchema, version: idSchema })

/** Câmpurile pe care le schimbă omul, cu numele lor din istoric („A schimbat cererea lui X: telefonul, adresa.”). */
const CONTACT_WORDS = {
  name: 'numele',
  phone: 'telefonul',
  email: 'emailul',
  delivery: 'livrarea',
  address: 'adresa',
  message: 'mesajul',
  projectNote: 'ce construiește',
  needsHelp: '„vrea ajutor cu lista”',
  customerId: 'clientul',
} as const

// ——— Listele de lucru ———

const hasReview = sql`(${quoteRequests.customerReview} is not null and ${quoteRequests.customerReview} <> '')`
const isUnchecked = sql`(${quoteRequests.customerId} is null or ${hasReview})`

const LIST_CONDITIONS: Record<RequestListKey, SQL | undefined> = {
  sunat: sql`${quoteRequests.stage} = 'sunat'`,
  oferta: sql`${quoteRequests.stage} = 'oferta'`,
  asteapta: sql`${quoteRequests.stage} = 'asteapta'`,
  incheiate: sql`${quoteRequests.stage} in ('castigata', 'pierduta')`,
  verificat: isUnchecked,
  toate: undefined,
}

/** De când așteaptă o cerere trimisă: de la ofertă (sau de la mutarea în pas, dacă oferta a plecat altfel). */
const waitingSince = sql`coalesce(${quoteRequests.offerSentAt}, ${quoteRequests.stageChangedAt})`

const LIST_ORDER: Record<RequestListKey, SQL[]> = {
  // Cel mai vechi primul: nu-l lăsa să aștepte.
  sunat: [asc(quoteRequests.createdAt), asc(quoteRequests.id)],
  oferta: [asc(quoteRequests.stageChangedAt), asc(quoteRequests.id)],
  asteapta: [sql`${waitingSince} asc`, asc(quoteRequests.id)],
  incheiate: [desc(quoteRequests.stageChangedAt), desc(quoteRequests.id)],
  verificat: [desc(quoteRequests.createdAt), desc(quoteRequests.id)],
  toate: [desc(quoteRequests.createdAt), desc(quoteRequests.id)],
}

/**
 * Căutarea: fiecare cuvânt în `search_text` (nume, telefon, email, rândurile; fără diacritice); un telefon
 * și după cifre („0722523308” găsește „0722 523 308”); „#12” sau „12” și cererea cu numărul ăsta.
 */
const searchCondition = (query: string | null | undefined): SQL | undefined => {
  const terms = searchTerms(query)
  if (terms.length === 0) return undefined
  const conditions: (SQL | undefined)[] = [and(...terms.map((term) => like(quoteRequests.searchText, likeContains(term))))]
  const digits = phoneDigitsForSearch(query)
  if (digits) conditions.push(like(quoteRequests.searchText, likeContains(digits)))
  const number = /^#?\s*(\d{1,9})$/.exec((query ?? '').trim())
  const id = number ? parseId(number[1]) : null
  if (id !== null) conditions.push(eq(quoteRequests.id, id))
  return or(...conditions)
}

/** A câta cerere a clientului e (după data venirii); null fără client. */
const customerRequestNumber = sql<number | null>`case when ${quoteRequests.customerId} is null then null else (
  select count(*)::int from quote_requests earlier
  where earlier.customer_id = ${quoteRequests.customerId}
    and (earlier.created_at < ${quoteRequests.createdAt} or (earlier.created_at = ${quoteRequests.createdAt} and earlier.id <= ${quoteRequests.id}))
) end`

/** Câte cereri are fiecare listă (cu căutarea dată), plus câte așteaptă răspuns de prea mult. */
export const countRequestLists = async (
  db: DbOrTx,
  options: { search?: string | null; now?: Date } = {},
): Promise<RequestListCounts & { waitingTooLong: number }> => {
  const now = options.now ?? new Date()
  const oldLimit = new Date(now.getTime() - WAITING_TOO_LONG_DAYS * 24 * 60 * 60 * 1000)
  const filter = (condition: SQL) => sql<number>`(count(*) filter (where ${condition}))::int`
  const [row] = await db
    .select({
      sunat: filter(LIST_CONDITIONS.sunat!),
      oferta: filter(LIST_CONDITIONS.oferta!),
      asteapta: filter(LIST_CONDITIONS.asteapta!),
      incheiate: filter(LIST_CONDITIONS.incheiate!),
      verificat: filter(LIST_CONDITIONS.verificat!),
      toate: sql<number>`count(*)::int`,
      waitingTooLong: filter(sql`${LIST_CONDITIONS.asteapta!} and ${waitingSince} < ${oldLimit}`),
    })
    .from(quoteRequests)
    .where(searchCondition(options.search))
  return row ?? { sunat: 0, oferta: 0, asteapta: 0, incheiate: 0, verificat: 0, toate: 0, waitingTooLong: 0 }
}

/**
 * O listă de lucru, cu căutare: „De sunat” (cele mai vechi primele), „De trimis oferta”, „Așteaptă
 * răspuns” (după când a plecat oferta), „Încheiate”, „De verificat” (fără client sau legate nesigur),
 * „Toate” (cele mai noi primele). Cere „Vede” la Cereri.
 */
export const listRequests = async (
  ctx: ServiceContext,
  input: { list?: unknown; search?: string | null } = {},
): Promise<Result<RequestListPage>> => {
  const allowed = requirePermission(ctx, 'cereri', 'read')
  if (!allowed.ok) return allowed

  const list: RequestListKey = (REQUEST_LISTS as readonly unknown[]).includes(input.list) ? (input.list as RequestListKey) : 'sunat'
  const search = searchCondition(input.search)
  const where = and(LIST_CONDITIONS[list], search)

  const [rows, totals, counts] = await Promise.all([
    ctx.db
      .select({
        id: quoteRequests.id,
        stage: quoteRequests.stage,
        origin: quoteRequests.origin,
        name: quoteRequests.name,
        phone: quoteRequests.phone,
        email: quoteRequests.email,
        delivery: quoteRequests.delivery,
        address: quoteRequests.address,
        needsHelp: quoteRequests.needsHelp,
        createdAt: quoteRequests.createdAt,
        stageChangedAt: quoteRequests.stageChangedAt,
        offerSentAt: quoteRequests.offerSentAt,
        offerSentVia: quoteRequests.offerSentVia,
        offerTotalBani: quoteRequests.offerTotalBani,
        totalPieces: quoteRequests.totalPieces,
        totalVolumeM3: quoteRequests.totalVolumeM3,
        customerId: quoteRequests.customerId,
        customerName: customers.name,
        customerKind: customers.kind,
        customerReview: quoteRequests.customerReview,
        customerRequestNumber,
      })
      .from(quoteRequests)
      .leftJoin(customers, eq(customers.id, quoteRequests.customerId))
      .where(where)
      .orderBy(...LIST_ORDER[list])
      .limit(REQUEST_LIST_LIMIT),
    ctx.db.select({ total: count() }).from(quoteRequests).where(where),
    countRequestLists(ctx.db, { search: input.search, now: ctx.now }),
  ])

  const ids = rows.map((row) => row.id)
  const [itemRows, fileRows, noteRows] = ids.length
    ? await Promise.all([
        ctx.db
          .select({
            requestId: quoteRequestItems.requestId,
            kind: quoteRequestItems.kind,
            label: quoteRequestItems.label,
            quantity: quoteRequestItems.quantity,
            unit: quoteRequestItems.unit,
          })
          .from(quoteRequestItems)
          .where(inArray(quoteRequestItems.requestId, ids))
          .orderBy(asc(quoteRequestItems.requestId), asc(quoteRequestItems.position), asc(quoteRequestItems.id)),
        ctx.db
          .select({ requestId: quoteRequestFiles.requestId, value: count() })
          .from(quoteRequestFiles)
          .where(inArray(quoteRequestFiles.requestId, ids))
          .groupBy(quoteRequestFiles.requestId),
        ctx.db
          .selectDistinctOn([quoteRequestNotes.requestId], {
            requestId: quoteRequestNotes.requestId,
            text: quoteRequestNotes.text,
            createdAt: quoteRequestNotes.createdAt,
            authorName: users.name,
          })
          .from(quoteRequestNotes)
          .leftJoin(users, eq(users.id, quoteRequestNotes.authorId))
          .where(inArray(quoteRequestNotes.requestId, ids))
          .orderBy(quoteRequestNotes.requestId, desc(quoteRequestNotes.createdAt), desc(quoteRequestNotes.id)),
      ])
    : [[], [], []]

  const linesOf = new Map<number, RequestListLine[]>()
  const itemCounts = new Map<number, number>()
  for (const { requestId, ...line } of itemRows) {
    itemCounts.set(requestId, (itemCounts.get(requestId) ?? 0) + 1)
    const lines = linesOf.get(requestId) ?? []
    if (lines.length < LIST_PREVIEW_LINES) lines.push(line)
    linesOf.set(requestId, lines)
  }
  const filesOf = new Map(fileRows.map((row) => [row.requestId, row.value]))
  const noteOf = new Map(noteRows.map(({ requestId, ...note }) => [requestId, note]))

  return ok({
    items: rows.map((row) => ({
      ...row,
      itemCount: itemCounts.get(row.id) ?? 0,
      lines: linesOf.get(row.id) ?? [],
      fileCount: filesOf.get(row.id) ?? 0,
      lastNote: noteOf.get(row.id) ?? null,
    })),
    total: totals[0]?.total ?? 0,
    limit: REQUEST_LIST_LIMIT,
    counts: {
      sunat: counts.sunat,
      oferta: counts.oferta,
      asteapta: counts.asteapta,
      incheiate: counts.incheiate,
      verificat: counts.verificat,
      toate: counts.toate,
    },
  })
}

// ——— O cerere ———

const loadCustomerSummary = async (db: DbOrTx, customerId: number, requestId: number): Promise<RequestCustomerSummary | null> => {
  const [customer] = await db
    .select({
      id: customers.id,
      name: customers.name,
      kind: customers.kind,
      company: customers.company,
      primaryPhone: customers.primaryPhone,
      createdAt: customers.createdAt,
    })
    .from(customers)
    .where(eq(customers.id, customerId))
  if (!customer) return null
  const [stats] = await db
    .select({
      requestCount: sql<number>`count(*)::int`,
      wonCount: sql<number>`(count(*) filter (where ${quoteRequests.stage} = 'castigata'))::int`,
    })
    .from(quoteRequests)
    .where(eq(quoteRequests.customerId, customerId))
  const [previous] = await db
    .select({
      id: quoteRequests.id,
      createdAt: quoteRequests.createdAt,
      firstItem: sql<string | null>`(select ${quoteRequestItems.label} from ${quoteRequestItems} where ${quoteRequestItems.requestId} = ${quoteRequests.id} order by ${quoteRequestItems.position}, ${quoteRequestItems.id} limit 1)`,
    })
    .from(quoteRequests)
    // Cu join, Drizzle scrie coloanele cu numele tabelului; altfel „id” din subinterogare ar fi al rândului.
    .leftJoin(customers, eq(customers.id, quoteRequests.customerId))
    .where(and(eq(quoteRequests.customerId, customerId), ne(quoteRequests.id, requestId)))
    .orderBy(desc(quoteRequests.createdAt), desc(quoteRequests.id))
    .limit(1)
  return {
    ...customer,
    requestCount: stats?.requestCount ?? 0,
    otherRequestCount: Math.max((stats?.requestCount ?? 0) - 1, 0),
    wonCount: stats?.wonCount ?? 0,
    previousRequest: previous ?? null,
  }
}

/** Pagina cererii: datele, rândurile, notițele, fișierele, ofertele trimise și clientul legat. Cere „Vede”. */
export const getRequest = async (ctx: ServiceContext, id: unknown): Promise<Result<RequestDetail>> => {
  const allowed = requirePermission(ctx, 'cereri', 'read')
  if (!allowed.ok) return allowed

  const requestId = parseId(id)
  if (requestId === null) return notFound(REQUEST_NOT_FOUND)

  const creator = alias(users, 'creator')
  const offerSender = alias(users, 'offer_sender')
  const [row] = await ctx.db
    .select({
      request: quoteRequests,
      createdByName: creator.name,
      offerSentByName: offerSender.name,
      customerRequestNumber,
    })
    .from(quoteRequests)
    .leftJoin(creator, eq(creator.id, quoteRequests.createdById))
    .leftJoin(offerSender, eq(offerSender.id, quoteRequests.offerSentById))
    .where(eq(quoteRequests.id, requestId))
  if (!row) return notFound(REQUEST_NOT_FOUND)
  const request = row.request

  const adder = alias(users, 'adder')
  const [itemRows, notes, fileRows, sends, customer] = await Promise.all([
    ctx.db
      .select({
        id: quoteRequestItems.id,
        position: quoteRequestItems.position,
        kind: quoteRequestItems.kind,
        productId: quoteRequestItems.productId,
        // Adresa pe site doar dacă produsul se vede acolo (publicat și în vânzare).
        productSlug: sql<string | null>`case when ${products.published} and ${products.archivedAt} is null then ${products.slug} else null end`,
        label: quoteRequestItems.label,
        thicknessCm: quoteRequestItems.thicknessCm,
        widthCm: quoteRequestItems.widthCm,
        lengthM: quoteRequestItems.lengthM,
        quantity: quoteRequestItems.quantity,
        unit: quoteRequestItems.unit,
        volumeM3: quoteRequestItems.volumeM3,
        unitPriceBani: quoteRequestItems.unitPriceBani,
        priceBasis: quoteRequestItems.priceBasis,
        lineTotalBani: quoteRequestItems.lineTotalBani,
        listUnitPriceBani: quoteRequestItems.listUnitPriceBani,
        addedByName: adder.name,
        catalogPriceBani: products.priceBani,
        catalogPriceUnit: products.priceUnit,
      })
      .from(quoteRequestItems)
      .leftJoin(products, eq(products.id, quoteRequestItems.productId))
      .leftJoin(adder, eq(adder.id, quoteRequestItems.addedById))
      .where(eq(quoteRequestItems.requestId, requestId))
      .orderBy(asc(quoteRequestItems.position), asc(quoteRequestItems.id)),
    ctx.db
      .select({
        id: quoteRequestNotes.id,
        text: quoteRequestNotes.text,
        createdAt: quoteRequestNotes.createdAt,
        authorId: quoteRequestNotes.authorId,
        authorName: users.name,
      })
      .from(quoteRequestNotes)
      .leftJoin(users, eq(users.id, quoteRequestNotes.authorId))
      .where(eq(quoteRequestNotes.requestId, requestId))
      .orderBy(desc(quoteRequestNotes.createdAt), desc(quoteRequestNotes.id)),
    ctx.db
      .select({
        fileId: files.id,
        originalName: files.originalName,
        mimeType: files.mimeType,
        sizeBytes: files.sizeBytes,
        createdAt: files.createdAt,
        uploadedById: files.uploadedById,
        uploadedByName: users.name,
      })
      .from(quoteRequestFiles)
      .innerJoin(files, eq(files.id, quoteRequestFiles.fileId))
      .leftJoin(users, eq(users.id, files.uploadedById))
      .where(eq(quoteRequestFiles.requestId, requestId))
      .orderBy(asc(files.createdAt), asc(files.id)),
    ctx.db
      .select({
        id: quoteOfferSends.id,
        sentAt: quoteOfferSends.sentAt,
        sentVia: quoteOfferSends.sentVia,
        recipient: quoteOfferSends.recipient,
        totalBani: quoteOfferSends.totalBani,
        validUntil: quoteOfferSends.validUntil,
        sentByName: users.name,
      })
      .from(quoteOfferSends)
      .leftJoin(users, eq(users.id, quoteOfferSends.sentById))
      .where(eq(quoteOfferSends.requestId, requestId))
      .orderBy(desc(quoteOfferSends.sentAt), desc(quoteOfferSends.id)),
    request.customerId === null || !can(allowed.data, 'clienti', 'read')
      ? Promise.resolve(null)
      : loadCustomerSummary(ctx.db, request.customerId, requestId),
  ])

  const items: RequestDetailItem[] = itemRows.map(({ catalogPriceBani, catalogPriceUnit, ...item }) => ({
    ...item,
    ...catalogPriceSuggestion(item.kind, catalogPriceUnit, catalogPriceBani),
  }))
  // Numărul fiecărei trimiteri, după ordinea în care au fost notate (id), ca în PDF-ul ofertei.
  const sendOrder = sends.map((send) => send.id).sort((a, b) => a - b)
  const numberedSends: RequestOfferSend[] = sends.map((send) => ({ ...send, number: sendOrder.indexOf(send.id) + 1 }))

  return ok({
    id: request.id,
    version: request.version,
    stage: request.stage,
    stageChangedAt: request.stageChangedAt,
    lostReason: request.lostReason,
    lostNote: request.lostNote,
    origin: request.origin,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt,
    createdByName: row.createdByName,
    name: request.name,
    phone: request.phone,
    phoneNormalized: request.phoneNormalized,
    email: request.email,
    delivery: request.delivery,
    address: request.address,
    message: request.message,
    needsHelp: request.needsHelp,
    projectNote: request.projectNote,
    smallOrderConfirmed: request.smallOrderConfirmed,
    customerReview: request.customerReview,
    customerRequestNumber: row.customerRequestNumber,
    customerLinked: request.customerId !== null,
    customer,
    totalPieces: request.totalPieces,
    totalVolumeM3: request.totalVolumeM3,
    offer: {
      deliveryCostBani: request.offerDeliveryCostBani,
      chargedTransportBani: chargedTransportBani(request.delivery, request.offerDeliveryCostBani),
      validDays: request.offerValidDays,
      note: request.offerNote,
      totalBani: request.offerTotalBani,
      problems: offerProblems({
        items,
        delivery: request.delivery,
        address: request.address,
        deliveryCostBani: request.offerDeliveryCostBani,
      }),
      sentAt: request.offerSentAt,
      sentVia: request.offerSentVia,
      validUntil: request.offerValidUntil,
      sentByName: row.offerSentByName,
    },
    consentAt: request.consentAt,
    source: request.source,
    items,
    notes,
    files: fileRows,
    sends: numberedSends,
  })
}

// ——— Cerere primită la telefon ———

/**
 * „Cerere primită la telefon”: contactul, livrarea, rândurile (opțional) și o notiță. Se leagă singură de
 * client (`linkCustomer`, cu `origin: 'telefon'`): după telefon, după email, sau client nou; fără telefon
 * și fără email rămâne „De verificat”. Pornește de la „Am vorbit, trimit oferta” (omul e chiar la telefon)
 * sau „De sunat”. Cere „Adaugă” la Cereri.
 */
export const createPhoneRequest = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = phoneRequestSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  const form = parsed.data

  // Rândurile și totalurile, înainte de tranzacție: un produs scos din vânzare sau o valoare prea mare
  // opresc tot, fără nimic scris.
  const lines: NewLine[] = []
  for (const [index, line] of form.lines.entries()) {
    const resolved = await resolveLine(ctx.db, line, actor.id, `lines.${index}`)
    if (!resolved.ok) return resolved
    lines.push(resolved.data)
  }
  const computed = computeQuote(lines, chargedTransportBani(form.delivery, null))
  if (computed.tooLarge) return invalid(REQUEST_TOO_LARGE)
  const phoneNormalized = requestPhoneNormalized(form.phone)

  return inTransaction(
    ctx.db,
    async (tx): Promise<Result<{ id: number; version: number }>> => {
      // Întâi clientul, înaintea oricărui blocaj pe o cerere.
      const link = await linkCustomer(
        tx,
        { name: form.name, phone: form.phone, email: form.email, address: form.delivery === 'pickup' ? null : form.address },
        { origin: 'telefon', actorId: actor.id, now: ctx.now },
      )
      const [created] = await tx
        .insert(quoteRequests)
        .values({
          stage: form.stage,
          stageChangedAt: ctx.now,
          origin: 'telefon',
          createdById: actor.id,
          name: form.name,
          phone: form.phone,
          phoneNormalized,
          email: form.email,
          delivery: form.delivery,
          address: form.address,
          message: form.message,
          needsHelp: form.needsHelp,
          projectNote: form.projectNote,
          customerId: link.customerId,
          customerReview: link.review,
          totalPieces: computed.totalPieces,
          totalVolumeM3: computed.totalVolumeM3,
          offerTotalBani: computed.offerTotalBani,
          searchText: requestSearchText({ ...form, phoneNormalized, itemLabels: lines.map((line) => line.label) }),
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returning({ id: quoteRequests.id, version: quoteRequests.version })
      const request = created!

      if (computed.items.length > 0) {
        await tx.insert(quoteRequestItems).values(computed.items.map((item, position) => ({ ...item, requestId: request.id, position })))
      }
      if (form.note) {
        await tx.insert(quoteRequestNotes).values({ requestId: request.id, authorId: actor.id, text: form.note, createdAt: ctx.now })
      }
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'quote_request',
        entityId: request.id,
        action: 'create',
        summary: `A scris cererea primită la telefon de la „${form.name}”${lines.length > 0 ? `, cu ${countRo(lines.length, 'un rând', 'rânduri')}` : ''}.`,
        at: ctx.now,
      })
      return ok({ id: request.id, version: request.version })
    },
    { retry: true },
  )
}

// ——— Contactul și livrarea ———

/**
 * Schimbă contactul, livrarea, mesajul, „ce construiește” și „vrea ajutor cu lista”. La o cerere fără
 * client, un telefon sau un email nou o leagă singur de client (ca la intrare). Livrarea schimbă
 * transportul din total. `input` = câmpurile plus `id` și `version`.
 */
export const updateRequestContact = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number; customerId: number | null }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const parsed = requestContactSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  const { id, version } = ref.data
  const form = parsed.data

  return inTransaction(
    ctx.db,
    async (tx): Promise<Result<{ id: number; version: number; customerId: number | null }>> => {
      // Fără blocaj încă: legarea de client (care blochează clienți) vine înaintea blocajului pe cerere.
      const [peek] = await tx
        .select({ customerId: quoteRequests.customerId, origin: quoteRequests.origin, version: quoteRequests.version })
        .from(quoteRequests)
        .where(eq(quoteRequests.id, id))
      if (!peek) return notFound(REQUEST_NOT_FOUND)
      if (peek.version !== version) return conflict(REQUEST_CONFLICT)

      let link: { customerId: number | null; review: string | null } | null = null
      if (peek.customerId === null && (normalizePhone(form.phone) || form.email)) {
        link = await linkCustomer(
          tx,
          { name: form.name, phone: form.phone, email: form.email, address: form.delivery === 'pickup' ? null : form.address },
          { origin: peek.origin, actorId: actor.id, now: ctx.now },
        )
      }
      // După `linkCustomer` (care poate scrie), un eșec se aruncă.
      const locked = await lockRequest(tx, id, version)
      if (!locked.ok) return link ? abort(locked) : locked
      const request = locked.data

      const fields = {
        name: form.name,
        phone: form.phone,
        email: form.email,
        delivery: form.delivery,
        address: form.address,
        message: form.message,
        projectNote: form.projectNote,
        needsHelp: form.needsHelp,
        ...(link?.customerId ? { customerId: link.customerId } : {}),
      }
      const changes = diffChanges(request, fields)
      if (!changes) return ok({ id, version: request.version, customerId: request.customerId })

      const patch: RequestPatch = {
        ...fields,
        phoneNormalized: requestPhoneNormalized(form.phone),
        ...(link ? { customerId: link.customerId, customerReview: link.review } : {}),
      }
      const stored = await loadItems(tx, id)
      const plan = planRequest(request, stored, stored, patch)
      if (plan.computed.tooLarge) return link ? abort(invalid(REQUEST_TOO_LARGE)) : invalid(REQUEST_TOO_LARGE)
      const nextVersion = await writePlan(tx, request, plan, ctx.now)

      const words = Object.keys(changes).map((key) => CONTACT_WORDS[key as keyof typeof CONTACT_WORDS])
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'quote_request',
        entityId: id,
        action: 'update',
        summary: `A schimbat cererea lui „${form.name}”: ${joinRo(words)}.`,
        changes: link ? { ...changes, customerReview: { from: request.customerReview, to: link.review } } : changes,
        at: ctx.now,
      })
      return ok({ id, version: nextVersion, customerId: link?.customerId ?? request.customerId })
    },
    { retry: true },
  )
}

// ——— Unde am rămas ———

/**
 * Mută cererea la alt pas („Unde am rămas”). Motivul și nota se păstrează doar la „N-a mai vrut” și se
 * golesc la orice alt pas; `stageChangedAt` se schimbă doar când se schimbă pasul. O notiță pentru colegi
 * (opțională) se scrie odată cu mutarea. `input` = `{ id, version, stage, lostReason?, lostNote?, note? }`.
 */
export const changeRequestStage = async (ctx: ServiceContext, input: unknown): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const parsed = stageChangeSchema.safeParse(input)
  if (!parsed.success) return invalidInput(parsed.error)
  const { id, version } = ref.data
  const form = parsed.data

  return inTransaction(ctx.db, async (tx): Promise<Result<{ version: number }>> => {
    const locked = await lockRequest(tx, id, version)
    if (!locked.ok) return locked
    const request = locked.data

    const lost = form.stage === 'pierduta'
    const fields = {
      stage: form.stage,
      lostReason: lost ? (form.lostReason ?? null) : null,
      lostNote: lost ? (form.lostNote ?? null) : null,
    }
    const changes = diffChanges(request, fields)
    if (!changes && !form.note) return ok({ version: request.version })

    const patch: RequestPatch = {
      ...fields,
      ...(form.stage !== request.stage ? { stageChangedAt: ctx.now } : {}),
    }
    if (form.note) {
      await tx.insert(quoteRequestNotes).values({ requestId: id, authorId: actor.id, text: form.note, createdAt: ctx.now })
    }
    const nextVersion = await bumpRequestVersion(tx, request, ctx.now, patch)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: id,
      action: 'update',
      summary:
        form.stage !== request.stage
          ? `A mutat cererea lui „${request.name}” la „${QUOTE_STAGE_LABELS[form.stage]}”.`
          : changes
            ? `A schimbat motivul la cererea lui „${request.name}”.`
            : `A scris o notiță la cererea lui „${request.name}”.`,
      changes: { ...(changes ?? {}), ...(form.note ? { note: { from: null, to: form.note } } : {}) },
      at: ctx.now,
    })
    return ok({ version: nextVersion })
  })
}

// ——— Clientul ———

/**
 * Leagă cererea de alt client, ales de mână (`searchCustomers`): semnul „de verificat” dispare. Clientul se
 * blochează înaintea cererii (ordinea din customers-link). `input` = `{ id, version, customerId }`.
 */
export const setRequestCustomer = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ version: number; customerId: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = refSchema.extend({ customerId: idSchema }).safeParse(input)
  if (!parsed.success) return invalid(REQUEST_BAD_REFERENCE)
  const { id, version, customerId } = parsed.data

  return inTransaction(
    ctx.db,
    async (tx): Promise<Result<{ version: number; customerId: number }>> => {
      // Întâi clientul (o unire sau o ștergere în aceeași clipă așteaptă după noi, sau noi după ea).
      const [customer] = await tx
        .select({ id: customers.id, name: customers.name })
        .from(customers)
        .where(eq(customers.id, customerId))
        .for('key share')
      if (!customer) return notFound(CUSTOMER_GONE)
      const locked = await lockRequest(tx, id, version)
      if (!locked.ok) return locked
      const request = locked.data
      if (request.customerId === customerId && !request.customerReview) return ok({ version: request.version, customerId })

      const nextVersion = await bumpRequestVersion(tx, request, ctx.now, { customerId, customerReview: null })
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'quote_request',
        entityId: id,
        action: 'update',
        summary: `A legat cererea lui „${request.name}” de clientul „${customer.name}”.`,
        changes: {
          customerId: { from: request.customerId, to: customerId },
          customerReview: { from: request.customerReview, to: null },
        },
        at: ctx.now,
      })
      return ok({ version: nextVersion, customerId })
    },
    { retry: true },
  )
}

/** „E bine așa”: confirmă clientul legat automat; semnul „de verificat” dispare. `input` = `{ id, version }`. */
export const confirmRequestCustomer = async (ctx: ServiceContext, input: unknown): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const { id, version } = ref.data

  return inTransaction(ctx.db, async (tx): Promise<Result<{ version: number }>> => {
    const locked = await lockRequest(tx, id, version)
    if (!locked.ok) return locked
    const request = locked.data
    if (request.customerId === null) return invalid('Cererea nu e legată de niciun client. Alege clientul întâi.')
    if (!request.customerReview) return ok({ version: request.version })

    const nextVersion = await bumpRequestVersion(tx, request, ctx.now, { customerReview: null })
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: id,
      action: 'update',
      summary: `A confirmat clientul cererii lui „${request.name}”.`,
      changes: { customerReview: { from: request.customerReview, to: null } },
      at: ctx.now,
    })
    return ok({ version: nextVersion })
  })
}

// ——— Notițe ———

/**
 * O notiță pentru colegi („Le văd doar colegii, nu și clientul”). Nu cere versiunea (nu suprascrie nimic),
 * dar o crește, ca orice schimbare a cererii; întoarce versiunea nouă. `input` = `{ requestId, text }`.
 */
export const addRequestNote = async (
  ctx: ServiceContext,
  input: { requestId: unknown; text: unknown },
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const requestId = parseId(input?.requestId)
  if (requestId === null) return notFound(REQUEST_NOT_FOUND)
  const parsed = requestNoteSchema.safeParse({ text: input.text })
  if (!parsed.success) return invalidInput(parsed.error)
  const { text } = parsed.data

  return inTransaction(ctx.db, async (tx): Promise<Result<{ id: number; version: number }>> => {
    const locked = await lockRequest(tx, requestId)
    if (!locked.ok) return locked
    const request = locked.data
    const [note] = await tx
      .insert(quoteRequestNotes)
      .values({ requestId, authorId: actor.id, text, createdAt: ctx.now })
      .returning({ id: quoteRequestNotes.id })
    const nextVersion = await bumpRequestVersion(tx, request, ctx.now)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: requestId,
      action: 'update',
      summary: `A scris o notiță la cererea lui „${request.name}”.`,
      changes: { note: { from: null, to: text } },
      at: ctx.now,
    })
    return ok({ id: note!.id, version: nextVersion })
  })
}

/**
 * Șterge o notiță: pe a ta cu „Modifică” la Cereri; pe a altuia (sau una fără autor, copiată din Payload)
 * doar cu „Șterge” la Cereri. `input` = `{ requestId, noteId }`.
 */
export const deleteRequestNote = async (
  ctx: ServiceContext,
  input: { requestId: unknown; noteId: unknown },
): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const requestId = parseId(input?.requestId)
  const noteId = parseId(input?.noteId)
  if (requestId === null || noteId === null) return notFound(NOTE_GONE)

  return inTransaction(ctx.db, async (tx): Promise<Result<{ version: number }>> => {
    const locked = await lockRequest(tx, requestId)
    if (!locked.ok) return locked
    const request = locked.data
    const [note] = await tx
      .select()
      .from(quoteRequestNotes)
      .where(and(eq(quoteRequestNotes.id, noteId), eq(quoteRequestNotes.requestId, requestId)))
    if (!note) return notFound(NOTE_GONE)
    if (note.authorId !== actor.id && !can(actor, 'cereri', 'delete')) return forbidden(NOTE_NOT_YOURS)

    await tx.delete(quoteRequestNotes).where(eq(quoteRequestNotes.id, noteId))
    const nextVersion = await bumpRequestVersion(tx, request, ctx.now)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: requestId,
      action: 'update',
      summary: `A șters o notiță de la cererea lui „${request.name}”.`,
      changes: { note: { from: { text: note.text, authorId: note.authorId, createdAt: note.createdAt }, to: null } },
      at: ctx.now,
    })
    return ok({ version: nextVersion })
  })
}

// ——— Ștergerea ———

/**
 * Șterge cererea, cu rândurile, notițele, ofertele trimise și legăturile cu fișierele (cascade); fișierele
 * rămase fără legătură se șterg din `files` și, după tranzacție, de pe disc. Istoricul păstrează ce avea.
 * Cere „Șterge” la Cereri și versiunea văzută. `input` = `{ id, version }`.
 */
export const deleteRequest = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; name: string; deletedFiles: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce cerere vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  const result = await inTransaction(
    ctx.db,
    async (tx): Promise<Result<{ id: number; name: string; deletedFiles: number; storageKeys: string[] }>> => {
      const locked = await lockRequest(tx, id, version)
      if (!locked.ok) return locked
      const request = locked.data
      const items = await loadItems(tx, id)
      const fileIds = (
        await tx.select({ fileId: quoteRequestFiles.fileId }).from(quoteRequestFiles).where(eq(quoteRequestFiles.requestId, id))
      ).map((row) => row.fileId)
      const [notes] = await tx.select({ value: count() }).from(quoteRequestNotes).where(eq(quoteRequestNotes.requestId, id))
      // Ofertele trimise, întregi (cui, cât, ce a primit, când, pe ce): se șterg odată cu cererea.
      const sent = await tx
        .select({
          id: quoteOfferSends.id,
          sentAt: quoteOfferSends.sentAt,
          sentVia: quoteOfferSends.sentVia,
          sentById: quoteOfferSends.sentById,
          recipient: quoteOfferSends.recipient,
          totalBani: quoteOfferSends.totalBani,
          validUntil: quoteOfferSends.validUntil,
          content: quoteOfferSends.content,
        })
        .from(quoteOfferSends)
        .where(eq(quoteOfferSends.requestId, id))
        .orderBy(asc(quoteOfferSends.sentAt), asc(quoteOfferSends.id))

      await tx.delete(quoteRequests).where(eq(quoteRequests.id, id))
      const orphans = await unreferencedFiles(tx, fileIds)
      if (orphans.length > 0) {
        await tx.delete(files).where(
          inArray(
            files.id,
            orphans.map((file) => file.id),
          ),
        )
      }

      const { searchText: _searchText, version: _version, ...snapshot } = request
      const changes: AuditChanges = {
        ...Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [key, { from: value, to: null }])),
        items: {
          from: items.map((item) => ({
            label: item.label,
            productId: item.productId,
            quantity: item.quantity,
            unitPriceBani: item.unitPriceBani,
            lineTotalBani: item.lineTotalBani,
          })),
          to: [],
        },
        notes: { from: notes?.value ?? 0, to: 0 },
        offerSends: { from: sent, to: [] },
        fileIds: { from: fileIds, to: [] },
      }
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'quote_request',
        entityId: id,
        action: 'delete',
        summary: `A șters cererea lui „${request.name}”.${orphans.length > 0 ? ` ${countRo(orphans.length, 'Un fișier s-a șters', 'fișiere s-au șters')} odată cu ea.` : ''}`,
        changes,
        at: ctx.now,
      })
      return ok({ id, name: request.name, deletedFiles: orphans.length, storageKeys: orphans.map((file) => file.storageKey) })
    },
  )
  if (!result.ok) return result
  await forgetStoredFiles(result.data.storageKeys)
  return ok({ id: result.data.id, name: result.data.name, deletedFiles: result.data.deletedFiles })
}
