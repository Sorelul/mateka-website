/**
 * Fișierele private: cele ale clienților (contracte, facturi, poze, schițe) și servirea oricărui fișier
 * privat după `files.id` (ARHITECTURA.md, „Fișiere”):
 * - un fișier se servește doar după id, niciodată după cale sau nume venite din browser, și doar după
 *   `requirePermission` pe ce îl deține: client → „Vede” la Clienți, cerere → „Vede” la Cereri;
 * - fișierul se scrie pe disc înainte de tranzacție; dacă tranzacția cade, se șterge de pe disc;
 * - la scoaterea unui fișier, rândul din `files` se șterge doar dacă nu mai e legat de nimic, iar de pe disc
 *   abia după ce tranzacția s-a salvat.
 * Doar pe server.
 */
import { customerFiles, customers, files, quoteRequestFiles } from '@mateka/db/schema'
import { and, eq, inArray } from 'drizzle-orm'

import { writeAudit } from '../audit'
import { customerFileMetaSchema } from '../forms/customers'
import { deleteStoredFile, saveFile } from '../storage'
import {
  forbidden,
  invalidInput,
  notFound,
  ok,
  parseId,
  requirePermission,
  type Failure,
  type Result,
  type ServiceContext,
} from './context'
import { unreferencedFiles } from './customers-common'
import { removeStoredFiles } from './customers'

const CUSTOMER_GONE = 'Clientul nu mai există. Poate l-a șters sau l-a unit cineva între timp.'
const FILE_GONE = 'Fișierul nu mai e la acest client. Reîncarcă pagina.'
export const PRIVATE_FILE_MISSING = 'Fișierul nu există sau nu ai voie să-l vezi.'

/** Numele cu care a venit fișierul, fără foldere și caractere de control; „fisier” dacă nu rămâne nimic. */
export const cleanFileName = (name: string | null | undefined): string => {
  const base = (name ?? '').split(/[\\/]/).pop() ?? ''
  const clean = base.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 200)
  return clean || 'fisier'
}

export type UploadedFile = { bytes: Uint8Array; mimeType: string; originalName: string }

const forget = async (storageKey: string) => {
  try {
    await deleteStoredFile(storageKey)
  } catch (error) {
    console.error(`[clienti] N-am putut șterge fișierul ${storageKey} de pe disc:`, error instanceof Error ? error.message : error)
  }
}

/**
 * Încarcă un fișier la client (privat), cu titlu și notă. Tipul și mărimea le verifică `saveFile`: poze,
 * PDF-uri și documente Word, Excel, CSV sau text (după primii octeți, nu după ce spune browserul), cel mult
 * 10 MB. Cere „Modifică” la Clienți.
 */
export const addCustomerFile = async (
  ctx: ServiceContext,
  input: { customerId: unknown; title?: unknown; note?: unknown; file: UploadedFile },
): Promise<Result<{ fileId: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const customerId = parseId(input?.customerId)
  if (customerId === null) return notFound(CUSTOMER_GONE)
  const meta = customerFileMetaSchema.safeParse({ title: input.title ?? '', note: input.note ?? '' })
  if (!meta.success) return invalidInput(meta.error)

  // Înainte de disc: pentru un client care nu există nu se scrie nimic.
  const [exists] = await ctx.db.select({ id: customers.id }).from(customers).where(eq(customers.id, customerId))
  if (!exists) return notFound(CUSTOMER_GONE)

  const stored = await saveFile({ visibility: 'private', bytes: input.file.bytes, mimeType: input.file.mimeType })
  if (!stored.ok) return stored
  const originalName = cleanFileName(input.file.originalName)

  let result: Result<{ fileId: number }>
  try {
    result = await ctx.db.transaction(async (tx): Promise<Result<{ fileId: number }>> => {
      const [customer] = await tx.select({ name: customers.name }).from(customers).where(eq(customers.id, customerId)).for('share')
      if (!customer) return notFound(CUSTOMER_GONE)
      const [file] = await tx
        .insert(files)
        .values({
          visibility: 'private',
          storageKey: stored.data.storageKey,
          originalName,
          mimeType: stored.data.mimeType,
          sizeBytes: stored.data.sizeBytes,
          uploadedById: actor.id,
          createdAt: ctx.now,
        })
        .returning({ id: files.id })
      await tx.insert(customerFiles).values({
        customerId,
        fileId: file!.id,
        title: meta.data.title || null,
        note: meta.data.note || null,
      })
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'customer',
        entityId: customerId,
        action: 'update',
        summary: `A încărcat fișierul „${meta.data.title || originalName}” la clientul „${customer.name}”.`,
        changes: { fileIds: { from: null, to: file!.id } },
        at: ctx.now,
      })
      return ok({ fileId: file!.id })
    })
  } catch (error) {
    // Pe disc nu rămâne un fișier fără rând în `files`.
    await forget(stored.data.storageKey)
    throw error
  }
  if (!result.ok) await forget(stored.data.storageKey)
  return result
}

/**
 * Scoate un fișier de la client. Dacă nu mai e legat de nimic altceva, se șterge și din `files` și de pe
 * disc (după ce tranzacția s-a salvat). Cere „Șterge” la Clienți: fișierul nu se mai poate recupera.
 */
export const removeCustomerFile = async (
  ctx: ServiceContext,
  input: { customerId: unknown; fileId: unknown },
): Promise<Result<{ fileId: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const customerId = parseId(input?.customerId)
  const fileId = parseId(input?.fileId)
  if (customerId === null || fileId === null) return notFound(FILE_GONE)

  const result = await ctx.db.transaction(async (tx): Promise<Result<{ fileId: number; storageKeys: string[] }>> => {
    const [link] = await tx
      .select({ title: customerFiles.title, note: customerFiles.note, originalName: files.originalName, customerName: customers.name })
      .from(customerFiles)
      .innerJoin(files, eq(files.id, customerFiles.fileId))
      .innerJoin(customers, eq(customers.id, customerFiles.customerId))
      .where(and(eq(customerFiles.customerId, customerId), eq(customerFiles.fileId, fileId)))
      .for('update')
    if (!link) return notFound(FILE_GONE)

    await tx.delete(customerFiles).where(and(eq(customerFiles.customerId, customerId), eq(customerFiles.fileId, fileId)))
    const orphans = await unreferencedFiles(tx, [fileId])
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
      entityId: customerId,
      action: 'update',
      summary: `A scos fișierul „${link.title || link.originalName}” de la clientul „${link.customerName}”.`,
      changes: {
        fileIds: { from: fileId, to: null },
        file: { from: { title: link.title, note: link.note, originalName: link.originalName }, to: null },
      },
      at: ctx.now,
    })
    return ok({ fileId, storageKeys: orphans.map((file) => file.storageKey) })
  })
  if (!result.ok) return result
  await removeStoredFiles(result.data.storageKeys)
  return ok({ fileId })
}

export type PrivateFile = { id: number; storageKey: string; originalName: string; mimeType: string; sizeBytes: number }

/**
 * Un fișier privat de servit (`/fisiere/[id]`), doar dacă omul are voie să vadă ce îl deține: un client
 * („Vede” la Clienți) sau o cerere („Vede” la Cereri). Un fișier public sau nelegat de nimic: `not_found`.
 */
export const openPrivateFile = async (ctx: ServiceContext, id: unknown): Promise<Result<PrivateFile>> => {
  const fileId = parseId(id)
  if (fileId === null) return notFound(PRIVATE_FILE_MISSING)

  const [file] = await ctx.db
    .select({
      id: files.id,
      visibility: files.visibility,
      storageKey: files.storageKey,
      originalName: files.originalName,
      mimeType: files.mimeType,
      sizeBytes: files.sizeBytes,
    })
    .from(files)
    .where(eq(files.id, fileId))
  if (!file || file.visibility !== 'private') return notFound(PRIVATE_FILE_MISSING)

  const [ofCustomer] = await ctx.db.select({ id: customerFiles.customerId }).from(customerFiles).where(eq(customerFiles.fileId, fileId)).limit(1)
  const [ofRequest] = await ctx.db
    .select({ id: quoteRequestFiles.requestId })
    .from(quoteRequestFiles)
    .where(eq(quoteRequestFiles.fileId, fileId))
    .limit(1)
  if (!ofCustomer && !ofRequest) return notFound(PRIVATE_FILE_MISSING)

  const checks = [
    ofCustomer ? requirePermission(ctx, 'clienti', 'read') : null,
    ofRequest ? requirePermission(ctx, 'cereri', 'read') : null,
  ].filter((check) => check !== null)
  if (!checks.some((check) => check.ok)) return checks.find((check): check is Failure => !check.ok) ?? forbidden()

  const { visibility: _visibility, ...served } = file
  return ok(served)
}
