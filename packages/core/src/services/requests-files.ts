/**
 * Fișierele unei cereri: poza listei sau PDF-ul (de la client sau pus de un coleg, de exemplu poza primită
 * pe WhatsApp). Fișiere private, servite doar de admin (`/fisiere/[id]`, după „Vede” la Cereri).
 * - tipurile de azi ale cererilor (JPG, PNG, WebP, HEIC, HEIF, PDF), cel mult 10 MB, după tipul declarat
 *   și după primii octeți;
 * - fișierul se scrie pe disc înainte de tranzacție și se șterge dacă tranzacția cade;
 * - la scoatere, rândul din `files` și fișierul de pe disc se șterg doar dacă nu mai sunt legate de nimic
 *   (de pe disc, după ce tranzacția s-a salvat).
 * Adăugarea cere „Modifică”; scoaterea: fișierul pus de tine cu „Modifică”, altul (și poza clientului)
 * doar cu „Șterge” la Cereri. Nu cer versiunea, dar o cresc. Doar pe server.
 */
import { files, quoteRequestFiles, quoteRequests } from '@mateka/db/schema'
import { and, eq, inArray } from 'drizzle-orm'

import { writeAudit } from '../audit'
import { isQuoteAttachmentType, QUOTE_ATTACHMENT_TYPES_TEXT } from '../forms/requests'
import { can } from '../permissions'
import { checkUpload, saveFile } from '../storage'
import { forbidden, invalid, notFound, ok, parseId, requirePermission, type Result, type ServiceContext } from './context'
import { unreferencedFiles } from './customers-common'
import type { UploadedFile } from './customers-files'
import {
  bumpRequestVersion,
  fileNameFor,
  forgetStoredFiles,
  inTransaction,
  lockRequest,
  REQUEST_NOT_FOUND,
  uploadMimeType,
} from './requests-shared'

const FILE_GONE = 'Fișierul nu mai e la această cerere. Reîncarcă pagina.'
export const FILE_NOT_YOURS =
  'Poți scoate doar fișierele puse de tine. Pentru celelalte (și poza clientului) îți trebuie dreptul „Șterge” la Cereri.'
const BAD_TYPE = `Se poate pune ${QUOTE_ATTACHMENT_TYPES_TEXT}, de cel mult 10 MB.`
/** Câte fișiere poate avea o cerere (poza clientului și ce mai pun colegii). */
export const REQUEST_FILES_LIMIT = 20
export const TOO_MANY_FILES = `Cererea are deja ${REQUEST_FILES_LIMIT} de fișiere. Scoate întâi ce nu mai trebuie.`

/**
 * Pune o poză sau un PDF la cerere. `input.file` = octeții, tipul declarat de browser și numele.
 * Întoarce id-ul fișierului și versiunea nouă a cererii.
 */
export const addRequestFile = async (
  ctx: ServiceContext,
  input: { requestId: unknown; file: UploadedFile },
): Promise<Result<{ fileId: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const requestId = parseId(input?.requestId)
  if (requestId === null) return notFound(REQUEST_NOT_FOUND)
  const file = input.file
  if (!file || !(file.bytes instanceof Uint8Array)) return invalid('Alege fișierul.', { file: 'Alege fișierul.' })
  // Doar tipurile cererilor (fără Word, Excel, GIF…), verificate și după primii octeți. Fără tip declarat
  // (un HEIC de pe iPhone, uneori), contează ce arată octeții.
  const mimeType = uploadMimeType(file.mimeType, file.bytes)
  if (!isQuoteAttachmentType(mimeType)) return invalid(BAD_TYPE, { file: BAD_TYPE })
  const checked = checkUpload(file.bytes, mimeType, 'private')
  if (!checked.ok) return checked

  // Înainte de disc: pentru o cerere care nu există (sau are deja prea multe fișiere) nu se scrie nimic.
  const [exists] = await ctx.db.select({ id: quoteRequests.id }).from(quoteRequests).where(eq(quoteRequests.id, requestId))
  if (!exists) return notFound(REQUEST_NOT_FOUND)
  if ((await ctx.db.$count(quoteRequestFiles, eq(quoteRequestFiles.requestId, requestId))) >= REQUEST_FILES_LIMIT) {
    return invalid(TOO_MANY_FILES, { file: TOO_MANY_FILES })
  }

  const stored = await saveFile({ visibility: 'private', bytes: file.bytes, mimeType })
  if (!stored.ok) return stored
  const originalName = fileNameFor(file.originalName, stored.data.mimeType)

  let result: Result<{ fileId: number; version: number }>
  try {
    result = await inTransaction(ctx.db, async (tx): Promise<Result<{ fileId: number; version: number }>> => {
      const locked = await lockRequest(tx, requestId)
      if (!locked.ok) return locked
      const request = locked.data
      // Din nou, sub blocaj (două încărcări în aceeași clipă). Încă nimic scris: se poate întoarce.
      if ((await tx.$count(quoteRequestFiles, eq(quoteRequestFiles.requestId, requestId))) >= REQUEST_FILES_LIMIT) {
        return invalid(TOO_MANY_FILES, { file: TOO_MANY_FILES })
      }
      const [row] = await tx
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
      await tx.insert(quoteRequestFiles).values({ requestId, fileId: row!.id })
      const version = await bumpRequestVersion(tx, request, ctx.now)
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'quote_request',
        entityId: requestId,
        action: 'update',
        summary: `A pus fișierul „${originalName}” la cererea lui „${request.name}”.`,
        changes: { fileIds: { from: null, to: row!.id } },
        at: ctx.now,
      })
      return ok({ fileId: row!.id, version })
    })
  } catch (error) {
    // Pe disc nu rămâne un fișier fără rând în `files`.
    await forgetStoredFiles([stored.data.storageKey])
    throw error
  }
  if (!result.ok) await forgetStoredFiles([stored.data.storageKey])
  return result
}

/** Scoate un fișier de la cerere. `input` = `{ requestId, fileId }`. Întoarce versiunea nouă a cererii. */
export const removeRequestFile = async (
  ctx: ServiceContext,
  input: { requestId: unknown; fileId: unknown },
): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const requestId = parseId(input?.requestId)
  const fileId = parseId(input?.fileId)
  if (requestId === null || fileId === null) return notFound(FILE_GONE)

  const result = await inTransaction(ctx.db, async (tx): Promise<Result<{ version: number; storageKeys: string[] }>> => {
    const locked = await lockRequest(tx, requestId)
    if (!locked.ok) return locked
    const request = locked.data
    const [link] = await tx
      .select({ originalName: files.originalName, uploadedById: files.uploadedById })
      .from(quoteRequestFiles)
      .innerJoin(files, eq(files.id, quoteRequestFiles.fileId))
      .where(and(eq(quoteRequestFiles.requestId, requestId), eq(quoteRequestFiles.fileId, fileId)))
    if (!link) return notFound(FILE_GONE)
    if (link.uploadedById !== actor.id && !can(actor, 'cereri', 'delete')) return forbidden(FILE_NOT_YOURS)

    await tx.delete(quoteRequestFiles).where(and(eq(quoteRequestFiles.requestId, requestId), eq(quoteRequestFiles.fileId, fileId)))
    const orphans = await unreferencedFiles(tx, [fileId])
    if (orphans.length > 0) {
      await tx.delete(files).where(
        inArray(
          files.id,
          orphans.map((file) => file.id),
        ),
      )
    }
    const version = await bumpRequestVersion(tx, request, ctx.now)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'quote_request',
      entityId: requestId,
      action: 'update',
      summary: `A scos fișierul „${link.originalName}” de la cererea lui „${request.name}”.`,
      changes: { fileIds: { from: fileId, to: null }, file: { from: { originalName: link.originalName }, to: null } },
      at: ctx.now,
    })
    return ok({ version, storageKeys: orphans.map((file) => file.storageKey) })
  })
  if (!result.ok) return result
  await forgetStoredFiles(result.data.storageKeys)
  return ok({ version: result.data.version })
}
