/**
 * Ce folosesc toate serviciile clienților (customers, customers-link, customers-files):
 * - telefoanele și emailurile, normalizate ca în schema.md (telefon: doar cifre, cu prefixul țării;
 *   email: litere mici), fără dubluri la același client;
 * - textul de căutare și primul telefon, ținute la zi după orice schimbare de contact;
 * - căutarea: fiecare cuvânt fără diacritice, iar un telefon și după cifre („0722 523 308”,
 *   „0722523308”, „+40722523308”, „0722.523.308” găsesc același client);
 * - fișierele rămase fără legătură, de șters din `files` și de pe disc.
 * Doar pe server.
 */
import type { DbOrTx } from '@mateka/db'
import {
  brands,
  categories,
  customerEmails,
  customerFiles,
  customerPhones,
  customers,
  files,
  productImages,
  quoteRequestFiles,
  quoteRequests,
} from '@mateka/db/schema'
import { and, asc, eq, inArray, isNotNull, like, max, or, sql, type SQL } from 'drizzle-orm'

import { buildSearchText, likeContains, normalizeEmail, normalizePhone, searchTerms } from '../search'

export type PhoneRow = { number: string; normalized: string | null }
export type EmailRow = { email: string; normalized: string | null }

/**
 * Cheia după care se recunosc dublurile la același client: numărul normalizat sau, la ce nu arată a număr
 * („int. 12”), textul cu litere mici și spații strânse.
 */
export const phoneKey = (row: { number: string; normalized: string | null }) =>
  row.normalized ?? `text:${row.number.trim().toLowerCase().replace(/\s+/g, ' ')}`
export const emailKey = (row: { email: string; normalized: string | null }) =>
  row.normalized ?? `text:${row.email.trim().toLowerCase()}`

/**
 * Telefoanele de salvat: cum le-a scris omul, cu numărul normalizat, fără rânduri goale și fără dubluri
 * (același număr scris altfel). Un număr care nu se poate normaliza (un interior scurt) rămâne, cu
 * `normalized` gol: nu recunoaște clientul la o cerere nouă.
 */
export const phoneRows = (numbers: readonly string[]): PhoneRow[] => {
  const seen = new Set<string>()
  const rows: PhoneRow[] = []
  for (const raw of numbers) {
    const number = raw.trim()
    if (!number) continue
    const row = { number, normalized: normalizePhone(number) }
    if (seen.has(phoneKey(row))) continue
    seen.add(phoneKey(row))
    rows.push(row)
  }
  return rows
}

/** Emailurile de salvat: fără spații la capete, cu varianta cu litere mici, fără dubluri. */
export const emailRows = (emails: readonly string[]): EmailRow[] => {
  const seen = new Set<string>()
  const rows: EmailRow[] = []
  for (const raw of emails) {
    const email = raw.trim()
    if (!email) continue
    const row = { email, normalized: normalizeEmail(email) }
    if (seen.has(emailKey(row))) continue
    seen.add(emailKey(row))
    rows.push(row)
  }
  return rows
}

/**
 * Textul de căutare: nume, firmă, CUI (și fără spații, „RO 123” → „ro123”), telefoanele scrise și
 * normalizate, emailurile. Totul fără diacritice.
 */
export const customerSearchText = (
  customer: { name: string; company: string | null; cui: string | null },
  phones: readonly PhoneRow[],
  emails: readonly EmailRow[],
): string =>
  buildSearchText(
    customer.name,
    customer.company,
    customer.cui,
    customer.cui?.replace(/\s+/g, ''),
    ...phones.flatMap((phone) => [phone.number, phone.normalized]),
    ...emails.map((email) => email.normalized ?? email.email),
  )

/** Scrie telefoanele și emailurile unui client, în ordine, de la poziția `start`. */
export const insertContacts = async (
  db: DbOrTx,
  customerId: number,
  phones: readonly PhoneRow[],
  emails: readonly EmailRow[],
  start: { phone?: number; email?: number } = {},
): Promise<void> => {
  if (phones.length > 0) {
    await db
      .insert(customerPhones)
      .values(phones.map((phone, index) => ({ customerId, position: (start.phone ?? 0) + index, ...phone })))
  }
  if (emails.length > 0) {
    await db
      .insert(customerEmails)
      .values(emails.map((email, index) => ({ customerId, position: (start.email ?? 0) + index, ...email })))
  }
}

export const loadPhones = (db: DbOrTx, customerId: number) =>
  db
    .select({ id: customerPhones.id, number: customerPhones.number, normalized: customerPhones.normalized, position: customerPhones.position })
    .from(customerPhones)
    .where(eq(customerPhones.customerId, customerId))
    .orderBy(asc(customerPhones.position), asc(customerPhones.id))

export const loadEmails = (db: DbOrTx, customerId: number) =>
  db
    .select({ id: customerEmails.id, email: customerEmails.email, normalized: customerEmails.normalized, position: customerEmails.position })
    .from(customerEmails)
    .where(eq(customerEmails.customerId, customerId))
    .orderBy(asc(customerEmails.position), asc(customerEmails.id))

/**
 * După ce s-au schimbat telefoanele sau emailurile (o cerere nouă, o unire): primul telefon și textul de
 * căutare, recitite din bază, plus ce mai trebuie scris pe rând (versiunea, momentul).
 */
export const refreshCustomerDerived = async (
  db: DbOrTx,
  customerId: number,
  extra: { version?: SQL; updatedAt?: Date } = {},
): Promise<void> => {
  const [customer] = await db
    .select({ name: customers.name, company: customers.company, cui: customers.cui })
    .from(customers)
    .where(eq(customers.id, customerId))
  if (!customer) throw new Error(`Clientul ${customerId} nu mai există.`)
  const phones = await loadPhones(db, customerId)
  const emails = await loadEmails(db, customerId)
  await db
    .update(customers)
    .set({
      primaryPhone: phones[0]?.number ?? null,
      searchText: customerSearchText(customer, phones, emails),
      ...extra,
    })
    .where(eq(customers.id, customerId))
}

/**
 * Câte cereri are fiecare client, când a fost ultima și câte sunt „de verificat”, ca subinterogare de
 * legat cu `leftJoin` (în join, Drizzle scrie coloanele cu numele tabelului, deci nu se încurcă id-urile).
 */
export const requestStats = (db: DbOrTx) =>
  db
    .select({
      customerId: quoteRequests.customerId,
      requestCount: sql<number>`count(*)::int`.as('request_count'),
      lastRequestAt: max(quoteRequests.createdAt).as('last_request_at'),
      reviewCount:
        sql<number>`(count(*) filter (where ${quoteRequests.customerReview} is not null and ${quoteRequests.customerReview} <> ''))::int`.as(
          'review_count',
        ),
    })
    .from(quoteRequests)
    .where(isNotNull(quoteRequests.customerId))
    .groupBy(quoteRequests.customerId)
    .as('request_stats')

/** Versiunea crescută cu unu, pentru `set()`. */
export const nextVersion = () => sql`${customers.version} + 1`

/** Cifrele unui telefon căutat, fără prefixul de țară scris cu 00 sau 0 din față; null dacă nu arată a telefon. */
export const phoneDigitsForSearch = (query: string | null | undefined): string | null => {
  const trimmed = (query ?? '').trim()
  if (!/^[\d\s+().\/-]+$/.test(trimmed)) return null
  let digits = trimmed.replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  else if (digits.startsWith('0')) digits = digits.slice(1)
  return digits.length >= 4 ? digits : null
}

/**
 * Căutarea în clienți: fiecare cuvânt în `search_text`; un telefon se caută și după cifre, în numărul
 * normalizat („0722 523 308” → „722523308”, conținut în „40722523308”).
 */
export const customerSearchCondition = (query: string | null | undefined): SQL | undefined => {
  const terms = searchTerms(query)
  if (terms.length === 0) return undefined
  const byWords = and(...terms.map((term) => like(customers.searchText, likeContains(term))))
  const digits = phoneDigitsForSearch(query)
  return digits ? or(byWords, like(customers.searchText, likeContains(digits))) : byWords
}

/**
 * Din fișierele date, cele de care nu mai e legat nimic (alt client, o cerere, un produs, o categorie,
 * o marcă). Se cheamă după ce s-au șters legăturile, în aceeași tranzacție.
 */
export const unreferencedFiles = async (
  db: DbOrTx,
  fileIds: readonly number[],
): Promise<{ id: number; storageKey: string }[]> => {
  if (fileIds.length === 0) return []
  const ids = [...new Set(fileIds)]
  const used = new Set<number>()
  const collect = (rows: { fileId: number | null }[]) => rows.forEach((row) => row.fileId !== null && used.add(row.fileId))
  collect(await db.select({ fileId: customerFiles.fileId }).from(customerFiles).where(inArray(customerFiles.fileId, ids)))
  collect(await db.select({ fileId: quoteRequestFiles.fileId }).from(quoteRequestFiles).where(inArray(quoteRequestFiles.fileId, ids)))
  collect(await db.select({ fileId: productImages.fileId }).from(productImages).where(inArray(productImages.fileId, ids)))
  collect(
    await db
      .select({ fileId: categories.imageId })
      .from(categories)
      .where(and(isNotNull(categories.imageId), inArray(categories.imageId, ids))),
  )
  collect(
    await db.select({ fileId: brands.logoId }).from(brands).where(and(isNotNull(brands.logoId), inArray(brands.logoId, ids))),
  )
  const free = ids.filter((id) => !used.has(id))
  if (free.length === 0) return []
  return db.select({ id: files.id, storageKey: files.storageKey }).from(files).where(inArray(files.id, free))
}
