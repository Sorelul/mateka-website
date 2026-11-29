/**
 * Scrierea clienților și a cererilor, fiecare cu tabelele-copil și registrul în aceeași tranzacție
 * (telefoane, emailuri, note, fișiere; rânduri, trimiteri, notițe, fișiere). Copiii se înlocuiesc
 * întregi, deci un părinte la care adminul nou a adăugat ceva (notă, fișier, rând, ofertă trimisă)
 * contează ca lucrat acolo: rămâne cum e („Păstrate”) sau, dacă s-a schimbat și în Payload, e conflict.
 */
import {
  customerEmails,
  customerFiles,
  customerNotes,
  customerPhones,
  customers,
  files,
  quoteOfferSends,
  quoteRequestFiles,
  quoteRequestItems,
  quoteRequestNotes,
  quoteRequests,
} from '@mateka/db/schema'
import { eq, isNotNull, isNull } from 'drizzle-orm'

import type { Customer, CustomerFile, Product, QuoteRequest } from '../../payload-types'
import type { CopyContext } from './context'
import { LEDGER_SLUG, ledgerKey } from './ledger'
import { mapCustomer, mapRequest, type MappedCustomer, type MappedRequest } from './mapping'
import type { Existing } from './plan'
import { describeDbError } from './problems'
import { assertWritten, failedWrite, guardFor, ledgerWrite, loadExisting, resolveRow, skipRow } from './rows'

/** Pus la o cerere nouă al cărei client din Payload a fost șters sau unit în adminul nou. */
export const CUSTOMER_GONE_REVIEW = 'Clientul din Payload a fost șters sau unit în adminul nou: alege clientul.'

/** Un părinte cu copii adăugați în adminul nou contează ca lucrat acolo (copiii s-ar înlocui întregi). */
const withTouched = (existing: Existing | undefined, touched: boolean): Existing | undefined =>
  existing && touched ? { ...existing, editedInAdmin: true } : existing

/** Clienții la care adminul nou a adăugat note (autor care nu vine din Payload) sau fișiere noi. */
const customersTouchedInAdmin = async (ctx: CopyContext): Promise<Set<number>> => {
  const copiedAuthors = new Set(ctx.userIds.values())
  const notes = await ctx.db
    .select({ customerId: customerNotes.customerId, authorId: customerNotes.authorId })
    .from(customerNotes)
    .where(isNotNull(customerNotes.authorId))
  const newFiles = await ctx.db
    .select({ customerId: customerFiles.customerId })
    .from(customerFiles)
    .innerJoin(files, eq(files.id, customerFiles.fileId))
    .where(isNull(files.legacySource))
  return new Set([
    ...notes.filter((note) => !copiedAuthors.has(note.authorId!)).map((note) => note.customerId),
    ...newFiles.map((row) => row.customerId),
  ])
}

/** Cererile cu ceva adăugat în adminul nou: notițe cu autor, rânduri adăugate de un coleg, oferte trimise de acolo, fișiere noi. */
const requestsTouchedInAdmin = async (ctx: CopyContext): Promise<Set<number>> => {
  const [notes, items, sends, newFiles] = await Promise.all([
    ctx.db.select({ id: quoteRequestNotes.requestId }).from(quoteRequestNotes).where(isNotNull(quoteRequestNotes.authorId)),
    ctx.db.select({ id: quoteRequestItems.requestId }).from(quoteRequestItems).where(isNotNull(quoteRequestItems.addedById)),
    ctx.db.select({ id: quoteOfferSends.requestId }).from(quoteOfferSends).where(isNotNull(quoteOfferSends.sentById)),
    ctx.db
      .select({ id: quoteRequestFiles.requestId })
      .from(quoteRequestFiles)
      .innerJoin(files, eq(files.id, quoteRequestFiles.fileId))
      .where(isNull(files.legacySource)),
  ])
  return new Set([...notes, ...items, ...sends, ...newFiles].map((row) => row.id))
}

// ——— Clienți ———

export const copyCustomers = async (
  ctx: CopyContext,
  docs: Customer[],
  fileDocs: CustomerFile[],
): Promise<Map<number, MappedCustomer>> => {
  const existing = await loadExisting(ctx, 'customers', 'customer')
  const touched = await customersTouchedInAdmin(ctx)
  const fileMeta = new Map(fileDocs.map((file) => [file.id, file]))
  const mapped = new Map<number, MappedCustomer>()

  for (const doc of docs) {
    ctx.tallies.customers.payload += 1
    const report = ctx.problems.for('customers', doc.id)
    const customer = mapCustomer(doc, fileMeta, report)
    mapped.set(doc.id, customer)
    const { row } = customer
    const current = withTouched(existing.get(doc.id), touched.has(doc.id))
    const decision = await resolveRow(ctx, { entity: 'customers', legacyId: doc.id, targetId: doc.id, existing: current, source: row })
    if (!decision) continue

    const notes = customer.notes.map((note) => {
      const authorId = note.authorPayloadId === null ? null : (ctx.userIds.get(note.authorPayloadId) ?? null)
      if (note.authorPayloadId !== null && !authorId) report('warning', `autorul unei note (cont ${note.authorPayloadId}) nu e în baza nouă: nota rămâne fără autor`)
      return { customerId: doc.id, text: note.text, authorId, createdAt: note.createdAt }
    })
    const links: { customerId: number; fileId: number; title: string | null; note: string | null }[] = []
    for (const file of customer.files) {
      const fileId = ctx.fileId('customer-files', file.legacyId)
      if (fileId === null) report('error', `fișierul customer-files:${file.legacyId} nu e copiat: legătura se sare`)
      else links.push({ customerId: doc.id, fileId, title: file.title, note: file.note })
    }

    if (ctx.dryRun) {
      ctx.present.customers.add(doc.id)
      continue
    }
    const ledger = ledgerWrite(ctx, 'customers', doc.id, doc.id, row.updatedAt)
    try {
      await ctx.db.transaction(async (tx) => {
        const { id: _id, ...set } = row
        assertWritten(
          await tx
            .insert(customers)
            .overridingSystemValue()
            .values(row)
            .onConflictDoUpdate({ target: customers.id, set, setWhere: guardFor(customers, current) })
            .returning({ id: customers.id }),
        )
        await tx.delete(customerPhones).where(eq(customerPhones.customerId, doc.id))
        await tx.delete(customerEmails).where(eq(customerEmails.customerId, doc.id))
        await tx.delete(customerNotes).where(eq(customerNotes.customerId, doc.id))
        await tx.delete(customerFiles).where(eq(customerFiles.customerId, doc.id))
        if (customer.phones.length > 0) await tx.insert(customerPhones).values(customer.phones.map((phone) => ({ ...phone, customerId: doc.id })))
        if (customer.emails.length > 0) await tx.insert(customerEmails).values(customer.emails.map((email) => ({ ...email, customerId: doc.id })))
        if (notes.length > 0) await tx.insert(customerNotes).values(notes)
        if (links.length > 0) await tx.insert(customerFiles).values(links)
        await ledger.inTx(tx)
      })
      ledger.committed()
      ctx.present.customers.add(doc.id)
      ctx.written.customers.add(doc.id)
    } catch (error) {
      failedWrite(ctx, 'customers', doc.id, decision, error, describeDbError)
    }
  }
  return mapped
}

// ——— Cereri ———

export const copyRequests = async (
  ctx: CopyContext,
  docs: QuoteRequest[],
  productDocs: Product[],
): Promise<Map<number, MappedRequest>> => {
  const existing = await loadExisting(ctx, 'quote_requests', 'quote_request')
  const touched = await requestsTouchedInAdmin(ctx)
  const currentCustomer = new Map(
    (await ctx.db.select({ id: quoteRequests.id, customerId: quoteRequests.customerId }).from(quoteRequests)).map((row) => [row.id, row.customerId]),
  )
  const productsById = new Map(productDocs.map((product) => [product.id, product]))
  const mapped = new Map<number, MappedRequest>()

  for (const doc of docs) {
    ctx.tallies.requests.payload += 1
    const report = ctx.problems.for('requests', doc.id)
    const request = mapRequest(
      doc,
      {
        product: (id) => {
          const product = productsById.get(id)
          return product ? { title: product.title, priceUnit: product.priceUnit ?? null } : null
        },
      },
      report,
    )
    mapped.set(doc.id, request)
    const { row } = request
    const current = withTouched(existing.get(doc.id), touched.has(doc.id))
    const decision = await resolveRow(ctx, { entity: 'requests', legacyId: doc.id, targetId: doc.id, existing: current, source: row })
    if (!decision) continue

    // Clientul: copiat → legat; șters sau unit în admin (e în registru) → cererea nu se leagă singură;
    // necopiat încă → cererea se sare și se reîncearcă la rularea următoare.
    const customerId = row.customerId ?? null
    if (customerId !== null && !ctx.present.customers.has(customerId)) {
      if (ctx.ledger.has(ledgerKey(LEDGER_SLUG.customers, customerId))) {
        if (current) row.customerId = currentCustomer.get(doc.id) ?? null
        else {
          row.customerId = null
          row.customerReview = CUSTOMER_GONE_REVIEW
        }
        report('warning', `clientul ${customerId} a fost șters sau unit în adminul nou: cererea ${current ? 'își păstrează clientul de acum' : 'ajunge la „De verificat”'}`)
      } else {
        skipRow(ctx, 'requests', doc.id, decision, `clientul ${customerId} nu e copiat în baza nouă: cererea se reîncearcă la rularea următoare`)
        continue
      }
    }
    const items = request.items.map((item) => {
      if (item.productId && !ctx.present.products.has(item.productId)) {
        report('warning', `produsul ${item.productId} nu e în baza nouă: rândul ${item.position! + 1} rămâne fără produs`)
        return { ...item, productId: null, requestId: doc.id }
      }
      return { ...item, requestId: doc.id }
    })
    const attachments: { requestId: number; fileId: number }[] = []
    for (const legacyId of request.attachments) {
      const fileId = ctx.fileId('quote-attachments', legacyId)
      if (fileId === null) report('error', `atașamentul quote-attachments:${legacyId} nu e copiat: legătura se sare`)
      else attachments.push({ requestId: doc.id, fileId })
    }

    if (ctx.dryRun) {
      ctx.present.requests.add(doc.id)
      continue
    }
    const ledger = ledgerWrite(ctx, 'requests', doc.id, doc.id, row.updatedAt)
    try {
      await ctx.db.transaction(async (tx) => {
        const { id: _id, ...set } = row
        assertWritten(
          await tx
            .insert(quoteRequests)
            .overridingSystemValue()
            .values(row)
            .onConflictDoUpdate({ target: quoteRequests.id, set, setWhere: guardFor(quoteRequests, current) })
            .returning({ id: quoteRequests.id }),
        )
        await tx.delete(quoteRequestItems).where(eq(quoteRequestItems.requestId, doc.id))
        await tx.delete(quoteOfferSends).where(eq(quoteOfferSends.requestId, doc.id))
        await tx.delete(quoteRequestNotes).where(eq(quoteRequestNotes.requestId, doc.id))
        await tx.delete(quoteRequestFiles).where(eq(quoteRequestFiles.requestId, doc.id))
        if (items.length > 0) await tx.insert(quoteRequestItems).values(items)
        if (request.offerSend) await tx.insert(quoteOfferSends).values({ ...request.offerSend, requestId: doc.id })
        if (request.note) await tx.insert(quoteRequestNotes).values({ ...request.note, requestId: doc.id, authorId: null })
        if (attachments.length > 0) await tx.insert(quoteRequestFiles).values(attachments)
        await ledger.inTx(tx)
      })
      ledger.committed()
      ctx.present.requests.add(doc.id)
      ctx.written.requests.add(doc.id)
    } catch (error) {
      failedWrite(ctx, 'requests', doc.id, decision, error, describeDbError)
    }
  }
  return mapped
}
