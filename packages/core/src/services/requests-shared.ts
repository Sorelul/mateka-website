/**
 * Piese comune pentru serviciile cererilor (intrarea de pe site, adminul, oferta): tranzacția cu
 * eșecurile aflate după o scriere, blocarea cererii cu versiunea văzută, recalcularea rândurilor și a
 * totalurilor (cu `computeQuote` din forms/requests, singurul loc al calculelor), datele de pe site
 * pentru emailuri și ștergerea fișierelor rămase fără legătură.
 * Fără verificări de drepturi: le face serviciul care le cheamă. Doar pe server.
 */
import type { Db, DbOrTx, Tx } from '@mateka/db'
import { quoteRequestItems, quoteRequests, siteSettings } from '@mateka/db/schema'
import type { OfferCompany } from '@mateka/db/values'
import { and, asc, eq, sql } from 'drizzle-orm'

import { chargedTransportBani, computeQuote, REQUEST_CONFLICT, requestSearchText, type ComputedQuote } from '../forms/requests'
import { normalizePhone } from '../search'
import { deleteStoredFile, extensionForMimeType, sniffMimeType, type AllowedMimeType } from '../storage'
import { conflict, notFound, ok, type Failure, type Result } from './context'
import { cleanFileName } from './customers-files'
import { DEFAULT_EMAIL_SETTINGS, type EmailSettings } from './requests-emails'

export { REQUEST_CONFLICT }
export const REQUEST_NOT_FOUND = 'Cererea nu mai există. Poate a șters-o cineva între timp.'
export const REQUEST_BAD_REFERENCE = 'Nu știm ce cerere vrei să schimbi (sau ce variantă ai văzut). Reîncarcă pagina.'
export const REQUEST_TOO_LARGE = 'Valoarea iese prea mare (peste 21 de milioane de lei). Verifică prețul și cantitatea.'
export const REQUEST_RETRY_LATER = 'Altcineva lucra chiar acum cu același client. Încearcă din nou.'

export type RequestRow = typeof quoteRequests.$inferSelect
export type RequestItemRow = typeof quoteRequestItems.$inferSelect

// ——— Tranzacția ———

/**
 * Un eșec aflat după o scriere, în tranzacție: se aruncă (ca Postgres să anuleze tot) și `inTransaction`
 * îl întoarce ca rezultat obișnuit (ARHITECTURA.md, „Tranzacții”).
 */
export class Abort extends Error {
  constructor(readonly failure: Failure) {
    super(failure.error.message)
    this.name = 'Abort'
  }
}

export const abort = (failure: Failure): never => {
  throw new Abort(failure)
}

const pgCode = (error: unknown): string | undefined => {
  const cause = (error as { cause?: unknown })?.cause ?? error
  return (cause as { code?: string })?.code
}

/**
 * Deadlock (40P01) sau un lucru legat dispărut între timp (23503: clientul unit sau șters chiar atunci,
 * un produs șters): se reia o dată toată tranzacția (contractul `linkCustomer`).
 */
const retryable = (error: unknown): boolean => ['40P01', '23503'].includes(pgCode(error) ?? '')

/**
 * Lucrarea, într-o tranzacție. `Abort` → rezultatul lui. Cu `retry`, un deadlock sau o cheie dispărută
 * reiau tranzacția o dată, apoi dau `conflict` („Încearcă din nou”). Fără `retry` (de exemplu când lucrarea
 * trimite un email), eroarea merge mai departe.
 */
export const inTransaction = async <T>(
  db: Db,
  work: (tx: Tx) => Promise<Result<T>>,
  options: { retry?: boolean; retryMessage?: string } = {},
): Promise<Result<T>> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.transaction(work)
    } catch (error) {
      if (error instanceof Abort) return error.failure
      if (options.retry && retryable(error)) {
        if (attempt < 2) continue
        return conflict(options.retryMessage ?? REQUEST_RETRY_LATER)
      }
      throw error
    }
  }
}

// ——— Cererea blocată ———

/**
 * Rândul cererii, blocat până la sfârșitul tranzacției, doar dacă are versiunea văzută de om (`version`
 * nedat = orice versiune, pentru notițe și fișiere). Se cheamă DUPĂ `linkCustomer` și după orice blocaj pe
 * un client (ordinea din customers-link: întâi clienții, apoi cererile).
 */
export const lockRequest = async (tx: DbOrTx, id: number, version?: number): Promise<Result<RequestRow>> => {
  const [row] = await tx.select().from(quoteRequests).where(eq(quoteRequests.id, id)).for('update')
  if (!row) return notFound(REQUEST_NOT_FOUND)
  if (version !== undefined && row.version !== version) return conflict(REQUEST_CONFLICT)
  return ok(row)
}

export const loadItems = (db: DbOrTx, requestId: number): Promise<RequestItemRow[]> =>
  db
    .select()
    .from(quoteRequestItems)
    .where(eq(quoteRequestItems.requestId, requestId))
    .orderBy(asc(quoteRequestItems.position), asc(quoteRequestItems.id))

/** Ce se poate schimba la cerere odată cu recalcularea. */
export type RequestPatch = Partial<
  Pick<
    RequestRow,
    | 'name'
    | 'phone'
    | 'phoneNormalized'
    | 'email'
    | 'delivery'
    | 'address'
    | 'message'
    | 'needsHelp'
    | 'projectNote'
    | 'customerId'
    | 'customerReview'
    | 'stage'
    | 'stageChangedAt'
    | 'lostReason'
    | 'lostNote'
    | 'offerDeliveryCostBani'
    | 'offerValidDays'
    | 'offerNote'
    | 'offerSentAt'
    | 'offerSentVia'
    | 'offerValidUntil'
    | 'offerSentById'
  >
>

/** Un rând de recalculat: cele din bază, plus cel nou (cu `id` 0) înainte să fie scris. */
export type PlannedItem = Omit<RequestItemRow, 'id'> & { id: number }

export type RequestPlan = {
  /** Rândurile cum sunt acum în bază, după id. */
  stored: ReadonlyMap<number, RequestItemRow>
  computed: ComputedQuote<PlannedItem>
  /** Cererea după schimbare (fără totaluri), pentru textul de căutare și transport. */
  next: RequestRow
  patch: RequestPatch
}

/**
 * Calculul de după o schimbare, fără să scrie nimic: `items` sunt rândurile cum vor fi (schimbate în
 * memorie, fără cele scoase, cu cel nou cu `id` 0), `stored` cum sunt în bază. Dă volumele, valorile,
 * totalurile și transportul (doar la livrare). Serviciul verifică `computed.tooLarge` înainte de prima scriere.
 */
export const planRequest = (
  request: RequestRow,
  stored: readonly RequestItemRow[],
  items: readonly PlannedItem[],
  patch: RequestPatch = {},
): RequestPlan => {
  const next = { ...request, ...patch }
  const computed = computeQuote(items, chargedTransportBani(next.delivery, next.offerDeliveryCostBani))
  return { stored: new Map(stored.map((item) => [item.id, item])), computed, next, patch }
}

/** Câmpurile unui rând pe care le poate schimba un serviciu (plus cele calculate). */
const ITEM_FIELDS = [
  'position',
  'label',
  'lengthM',
  'quantity',
  'unitPriceBani',
  'priceBasis',
  'listUnitPriceBani',
  'volumeM3',
  'lineTotalBani',
] as const satisfies readonly (keyof RequestItemRow)[]

/**
 * Scrie planul: pentru fiecare rând existent, ce s-a schimbat față de bază (inclusiv volumul și valoarea
 * recalculate); apoi totalurile cererii, textul de căutare, schimbarea (`patch`) și versiunea nouă. Cererea
 * e deja blocată de `lockRequest`. Rândul nou (`id` 0) și rândurile scoase le scrie serviciul. Întoarce
 * versiunea nouă.
 */
export const writePlan = async (tx: DbOrTx, request: RequestRow, plan: RequestPlan, now: Date): Promise<number> => {
  const patch = plan.patch
  for (const item of plan.computed.items) {
    const before = item.id === 0 ? undefined : plan.stored.get(item.id)
    if (!before) continue
    const changed = Object.fromEntries(ITEM_FIELDS.filter((field) => before[field] !== item[field]).map((field) => [field, item[field]]))
    if (Object.keys(changed).length === 0) continue
    await tx.update(quoteRequestItems).set(changed).where(eq(quoteRequestItems.id, item.id))
  }
  const next = plan.next
  const [saved] = await tx
    .update(quoteRequests)
    .set({
      ...patch,
      totalPieces: plan.computed.totalPieces,
      totalVolumeM3: plan.computed.totalVolumeM3,
      offerTotalBani: plan.computed.offerTotalBani,
      searchText: requestSearchText({
        name: next.name,
        phone: next.phone,
        phoneNormalized: next.phoneNormalized,
        email: next.email,
        itemLabels: plan.computed.items.map((item) => item.label),
      }),
      version: sql`${quoteRequests.version} + 1`,
      updatedAt: now,
    })
    .where(and(eq(quoteRequests.id, request.id), eq(quoteRequests.version, request.version)))
    .returning({ version: quoteRequests.version })
  // Rândul e blocat, deci nu se poate întâmpla; dacă totuși se întâmplă, se anulează tot.
  if (!saved) throw new Error(REQUEST_CONFLICT)
  return saved.version
}

/**
 * Schimbarea și versiunea nouă, fără recalcularea rândurilor: „Unde am rămas”, clientul, notițe, fișiere,
 * trimiterea ofertei. Cererea e deja blocată. Întoarce versiunea nouă.
 */
export const bumpRequestVersion = async (
  tx: DbOrTx,
  request: RequestRow,
  now: Date,
  patch: RequestPatch = {},
): Promise<number> => {
  const [saved] = await tx
    .update(quoteRequests)
    .set({ ...patch, version: sql`${quoteRequests.version} + 1`, updatedAt: now })
    .where(and(eq(quoteRequests.id, request.id), eq(quoteRequests.version, request.version)))
    .returning({ version: quoteRequests.version })
  if (!saved) throw new Error(REQUEST_CONFLICT)
  return saved.version
}

/** Telefonul normalizat al cererii (doar cifre, cu prefixul țării), ca la clienți. */
export const requestPhoneNormalized = (phone: string): string | null => normalizePhone(phone)

// ——— Datele de pe site ———

export type RequestSettings = EmailSettings & {
  /** Cine primește anunțul de cerere nouă. Gol = emailul de contact. */
  quoteNotificationEmails: string[]
  sendClientConfirmation: boolean
}

/** „Date de pe site” pentru emailuri; fără rând (bază nouă), valorile implicite. */
export const loadRequestSettings = async (db: DbOrTx): Promise<RequestSettings> => {
  const [row] = await db
    .select({
      address: siteSettings.address,
      phones: siteSettings.phones,
      email: siteSettings.email,
      openingHours: siteSettings.openingHours,
      responseTime: siteSettings.responseTime,
      quoteNotificationEmails: siteSettings.quoteNotificationEmails,
      sendClientConfirmation: siteSettings.sendClientConfirmation,
    })
    .from(siteSettings)
    .where(eq(siteSettings.id, 1))
  if (!row) return { ...DEFAULT_EMAIL_SETTINGS, quoteNotificationEmails: [], sendClientConfirmation: true }
  return {
    address: row.address,
    phones: row.phones ?? [],
    email: row.email,
    openingHours: row.openingHours ?? [],
    responseTime: row.responseTime,
    quoteNotificationEmails: (row.quoteNotificationEmails ?? []).map((email) => email.trim()).filter(Boolean),
    sendClientConfirmation: row.sendClientConfirmation,
  }
}

/**
 * Datele firmei pentru ofertă (`content.company`), cum sunt acum în „Date de pe site”. Se copiază în
 * instantaneul trimiterii, ca PDF-ul unei oferte vechi să arate firma de atunci, nu pe cea de azi.
 */
export const loadOfferCompany = async (db: DbOrTx): Promise<OfferCompany> => {
  const [row] = await db
    .select({
      name: siteSettings.companyName,
      cif: siteSettings.companyCif,
      regCom: siteSettings.companyRegCom,
      registeredAddress: siteSettings.companyRegisteredAddress,
      shareCapital: siteSettings.companyShareCapital,
      depotAddress: siteSettings.address,
      phones: siteSettings.phones,
      email: siteSettings.email,
    })
    .from(siteSettings)
    .where(eq(siteSettings.id, 1))
  const text = (value: string | null | undefined) => value?.trim() || null
  return {
    name: text(row?.name),
    cif: text(row?.cif),
    regCom: text(row?.regCom),
    registeredAddress: text(row?.registeredAddress),
    shareCapital: text(row?.shareCapital),
    depotAddress: text(row?.depotAddress),
    phones: (row?.phones ?? []).map((phone) => phone.number.trim()).filter(Boolean),
    email: text(row?.email),
  }
}

/** Adresa site-ului, pentru linkurile din emailuri (SITE_URL în admin, NEXT_PUBLIC_SERVER_URL pe site). */
export const siteUrlFromEnv = (): string =>
  (process.env.SITE_URL || process.env.NEXT_PUBLIC_SERVER_URL || 'https://matekaprodistribution.ro').replace(/\/+$/, '')

// ——— Fișiere ———

/**
 * Tipul unui fișier încărcat: cel declarat de browser, iar când lipsește (un HEIC de pe iPhone, uneori) sau
 * e generic, cel arătat de primii octeți (poze și PDF). `checkUpload` verifică oricum potrivirea.
 */
export const uploadMimeType = (declared: string | null | undefined, bytes: Uint8Array): string => {
  const type = (declared ?? '').toLowerCase().split(';')[0]!.trim()
  if (type && type !== 'application/octet-stream') return type
  return sniffMimeType(bytes) ?? type
}

/**
 * Numele cu care se păstrează (și se descarcă) un fișier: cel trimis, curățat, cu extensia după tipul real
 * („lista.exe” care e de fapt o poză PNG devine „lista.png”).
 */
export const fileNameFor = (name: string | null | undefined, mimeType: AllowedMimeType): string => {
  const clean = cleanFileName(name)
  const base = clean.replace(/\.[A-Za-z0-9]{1,5}$/, '') || 'fisier'
  return `${base}.${extensionForMimeType(mimeType)}`
}

/** Șterge fișierele de pe disc, după ce tranzacția s-a salvat (sau a căzut). O eroare aici doar se scrie în log. */
export const forgetStoredFiles = async (storageKeys: readonly string[], root?: string): Promise<void> => {
  for (const key of storageKeys) {
    try {
      await deleteStoredFile(key, root)
    } catch (error) {
      console.error(`[cereri] N-am putut șterge fișierul ${key} de pe disc:`, error instanceof Error ? error.message : error)
    }
  }
}
