/**
 * Fișierele: din folderele Payload (apps/site/media, apps/site/uploads/…) în STORAGE_DIR, sub chei
 * noi de forma celor din `@mateka/core/storage` (`public/…` pentru media, `private/…` pentru
 * atașamentele cererilor și fișierele clienților). Octeții rămân exact cei originali.
 * - Rândul din `files` se găsește după cheia veche (`legacySource`, `legacyId`) și își păstrează cheia de pe disc.
 * - Un fișier de pe disc nu se suprascrie niciodată. Un fișier înlocuit în Payload (același id, alți
 *   octeți, mai nou decât registrul) se scrie sub o cheie nouă; cel vechi se șterge după commit.
 * - Un fișier șters în adminul nou (e în registru, rândul lipsește) nu se mai copiază.
 * - `files` nu are dată de schimbare: textul alternativ schimbat în admin rămâne, cât timp Payload nu s-a schimbat.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import {
  checkUpload,
  deleteStoredFile,
  isImageMimeType,
  newStorageKey,
  sniffMimeType,
  storagePath,
  writeStoredFile,
  type AllowedMimeType,
} from '@mateka/core/storage'
import type { Db } from '@mateka/db'
import { files } from '@mateka/db/schema'
import type { FileLegacySource, FileVisibility } from '@mateka/db/values'
import { eq, isNotNull } from 'drizzle-orm'
import sharp from 'sharp'

import { ledgerKey, writeLedger, type Ledger } from './ledger'
import type { Tally } from './plan'
import { describeDbError, type Problems } from './problems'
import type { UploadCollection, UploadDoc } from './source'

export type StoredLegacyFile = typeof files.$inferSelect

/** Cheia veche a unui fișier: „media:12” (aceeași formă ca în registru). */
export const legacyKey = (source: FileLegacySource, id: number): string => `${source}:${id}`

/** Fișierele copiate deja, după cheia veche. */
export const loadLegacyFiles = async (db: Db): Promise<Map<string, StoredLegacyFile>> => {
  const rows = await db.select().from(files).where(isNotNull(files.legacySource))
  return new Map(rows.filter((row) => row.legacyId !== null).map((row) => [legacyKey(row.legacySource!, row.legacyId!), row]))
}

export type FilesContext = {
  db: Db
  root: string
  dryRun: boolean
  now: Date
  problems: Problems
  /** Cele deja copiate (se completează pe măsură ce se copiază). */
  stored: Map<string, StoredLegacyFile>
  /** La probă: cheile vechi ale fișierelor care s-ar copia (ca legăturile spre ele să nu apară ca lipsă). */
  planned: Set<string>
  ledger: Ledger
}

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/** Hash-ul fișierului de pe disc de la o cheie; null dacă lipsește. */
export const storedHash = async (storageKey: string, root: string): Promise<string | null> => {
  const full = storagePath(storageKey, root)
  return existsSync(full) ? sha256(await readFile(full)) : null
}

const visibilityOf = (source: UploadCollection): FileVisibility => (source === 'media' ? 'public' : 'private')

/** Tipul pe care îl acceptă stocarea: cel din Payload sau, dacă nu se potrivește cu octeții, cel real. */
const resolveType = (
  bytes: Buffer,
  declared: string | null | undefined,
  visibility: FileVisibility,
): { ok: true; mimeType: AllowedMimeType; differs: boolean } | { ok: false; reason: string } => {
  const first = checkUpload(bytes, declared ?? '', visibility)
  if (first.ok) return { ok: true, mimeType: first.data.mimeType, differs: false }
  const sniffed = sniffMimeType(bytes)
  if (sniffed && sniffed !== declared) {
    const second = checkUpload(bytes, sniffed, visibility)
    if (second.ok) return { ok: true, mimeType: second.data.mimeType, differs: true }
  }
  if (bytes.byteLength === 0) return { ok: false, reason: 'fișierul e gol' }
  if (bytes.byteLength > 10_000_000) return { ok: false, reason: 'fișierul are peste 10 MB' }
  return { ok: false, reason: `tipul ${declared ?? '(gol)'} nu e permis în ${visibility}/` }
}

const imageSize = async (bytes: Buffer): Promise<{ width: number | null; height: number | null }> => {
  try {
    const meta = await sharp(bytes).metadata()
    return { width: meta.width ?? null, height: meta.height ?? null }
  } catch {
    return { width: null, height: null }
  }
}

type FileRow = Omit<typeof files.$inferInsert, 'id'>

const sameMetadata = (row: StoredLegacyFile, next: FileRow): boolean =>
  row.originalName === next.originalName &&
  row.mimeType === next.mimeType &&
  row.sizeBytes === next.sizeBytes &&
  row.width === (next.width ?? null) &&
  row.height === (next.height ?? null) &&
  row.alt === (next.alt ?? null) &&
  row.sourceUrl === (next.sourceUrl ?? null) &&
  row.legacyFilename === (next.legacyFilename ?? null) &&
  row.createdAt.getTime() === (next.createdAt as Date).getTime()

/** Motivul unei erori de disc, fără cale (numele fișierelor clienților pot fi date personale). */
const describeFsError = (error: unknown): string => {
  const code = (error as { code?: unknown })?.code
  return typeof code === 'string' && !/^\d/.test(code) ? `eroare de disc ${code}` : describeDbError(error)
}

/** Copiază fișierele unei colecții. Fiecare fișier e separat: unul care cade ajunge în listă, restul merg mai departe. */
export const copyUploads = async (
  ctx: FilesContext,
  source: UploadCollection,
  docs: UploadDoc[],
  dir: string,
  tally: Tally,
): Promise<void> => {
  for (const doc of docs) {
    tally.payload += 1
    try {
      await copyUpload(ctx, source, doc, dir, tally)
    } catch (error) {
      ctx.problems.error('files', legacyKey(source, doc.id), describeFsError(error))
      tally.skipped += 1
    }
  }
}

const copyUpload = async (ctx: FilesContext, source: UploadCollection, doc: UploadDoc, dir: string, tally: Tally): Promise<void> => {
  const visibility = visibilityOf(source)
  const key = legacyKey(source, doc.id)
  const existing = ctx.stored.get(key)
  const ledger = ctx.ledger.get(ledgerKey(source, doc.id))
  const sourceUpdatedAt = new Date(doc.updatedAt)
  const fail = (reason: string) => {
    ctx.problems.error('files', key, reason)
    tally.skipped += 1
  }

  // Șters în adminul nou: nu se mai copiază.
  if (!existing && ledger) {
    tally.deleted += 1
    return
  }
  const filename = doc.filename
  if (!filename || path.basename(filename) !== filename) return fail('nume de fișier lipsă sau nevalid în Payload')

  let bytes: Buffer
  try {
    bytes = await readFile(path.join(dir, filename))
  } catch {
    return fail('fișierul lipsește din folderul Payload')
  }
  const type = resolveType(bytes, doc.mimeType, visibility)
  if (!type.ok) return fail(type.reason)
  if (type.differs) ctx.problems.warn('files', key, `tipul din Payload (${doc.mimeType ?? 'gol'}) nu e cel real (${type.mimeType}): păstrat cel real`)
  if (doc.filesize && doc.filesize !== bytes.byteLength) {
    ctx.problems.warn('files', key, 'mărimea din Payload nu e cea de pe disc: păstrată cea de pe disc')
  }
  let width = doc.width ?? null
  let height = doc.height ?? null
  if (isImageMimeType(type.mimeType) && (width === null || height === null)) ({ width, height } = await imageSize(bytes))
  const sourceHash = sha256(bytes)

  const metadata: Omit<FileRow, 'storageKey'> = {
    visibility,
    originalName: filename,
    mimeType: type.mimeType,
    sizeBytes: bytes.byteLength,
    width,
    height,
    alt: source === 'media' ? ((doc as { alt?: string | null }).alt?.trim() || null) : null,
    sourceUrl: source === 'media' ? ((doc as { sourceUrl?: string | null }).sourceUrl?.trim() || null) : null,
    uploadedById: null,
    legacySource: source,
    legacyId: doc.id,
    legacyFilename: filename,
    createdAt: new Date(doc.createdAt),
  }
  const ledgerEntry = { slug: source, legacyId: doc.id, sourceUpdatedAt, copiedAt: ctx.now }
  const remember = (row: StoredLegacyFile) => {
    ctx.stored.set(key, row)
    ctx.ledger.set(ledgerKey(source, doc.id), { targetId: String(row.id), sourceUpdatedAt })
  }

  // ——— Fișier nou ———
  if (!existing) {
    tally.insert += 1
    if (ctx.dryRun) {
      ctx.planned.add(key)
      return
    }
    const storageKey = newStorageKey(visibility, type.mimeType)
    await writeStoredFile(storageKey, bytes, ctx.root)
    try {
      const saved = await ctx.db.transaction(async (tx) => {
        const [row] = await tx.insert(files).values({ ...metadata, storageKey }).returning()
        await writeLedger(tx, { ...ledgerEntry, targetId: row!.id })
        return row!
      })
      remember(saved)
    } catch (error) {
      // Fișierul scris acum pentru un rând care nu s-a salvat nu rămâne pe disc fără rând.
      await deleteStoredFile(storageKey, ctx.root)
      tally.insert -= 1
      fail(describeDbError(error))
    }
    return
  }

  // ——— Fișier copiat deja ———
  const onDisk = await storedHash(existing.storageKey, ctx.root)
  const payloadNewer = !ledger || sourceUpdatedAt.getTime() > ledger.sourceUpdatedAt.getTime()

  if (!payloadNewer) {
    // Payload neschimbat de la ultima copiere: rândul rămâne cum e (poate fi schimbat în admin).
    if (onDisk === null) {
      if (!ctx.dryRun) {
        await writeStoredFile(existing.storageKey, bytes, ctx.root)
        ctx.problems.warn('files', key, 'fișierul lipsea de pe disc: pus la loc din Payload')
      }
      tally.same += 1
      return
    }
    if (onDisk !== sourceHash) return fail('fișierul din baza nouă nu mai e cel copiat din Payload, iar Payload nu s-a schimbat: nu se atinge')
    // Diferă doar rândul (de exemplu textul alternativ): schimbat în admin.
    tally[sameMetadata(existing, { ...metadata, storageKey: existing.storageKey }) ? 'same' : 'kept'] += 1
    return
  }

  // Payload mai nou decât registrul (sau copiat înainte de registru). Octeții noi merg sub o cheie nouă.
  const replaced = onDisk !== null && onDisk !== sourceHash
  const storageKey = replaced ? newStorageKey(visibility, type.mimeType) : existing.storageKey
  const next: FileRow = { ...metadata, storageKey }
  if (!replaced && onDisk !== null && sameMetadata(existing, next)) {
    tally.same += 1
    if (!ctx.dryRun) {
      await writeLedger(ctx.db, { ...ledgerEntry, targetId: existing.id })
      remember(existing)
    }
    return
  }

  tally.update += 1
  if (ctx.dryRun) return
  if (onDisk === null) ctx.problems.warn('files', key, 'fișierul lipsea de pe disc: pus la loc din Payload')
  if (replaced || onDisk === null) await writeStoredFile(storageKey, bytes, ctx.root)
  try {
    const saved = await ctx.db.transaction(async (tx) => {
      const [row] = await tx.update(files).set(next).where(eq(files.id, existing.id)).returning()
      await writeLedger(tx, { ...ledgerEntry, targetId: existing.id })
      return row!
    })
    remember(saved)
  } catch (error) {
    if (replaced) await deleteStoredFile(storageKey, ctx.root)
    tally.update -= 1
    return fail(describeDbError(error))
  }
  // Fișierul vechi se șterge abia după commit: până atunci rândul trimitea la el.
  if (replaced) {
    await deleteStoredFile(existing.storageKey, ctx.root)
    ctx.problems.warn('files', key, 'fișierul a fost înlocuit în Payload: copiat sub o cheie nouă, cel vechi șters')
  }
}

/** Id-ul nou al unui fișier copiat; în proba fără scriere, un fișier care s-ar copia primește -1. */
export const fileIdResolver =
  (stored: ReadonlyMap<string, StoredLegacyFile>, planned: ReadonlySet<string>) =>
  (source: FileLegacySource, legacyId: number): number | null =>
    stored.get(legacyKey(source, legacyId))?.id ?? (planned.has(legacyKey(source, legacyId)) ? -1 : null)
