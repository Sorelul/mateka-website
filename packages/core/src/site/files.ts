/**
 * Pozele publice servite de site (ARHITECTURA.md, „Pozele de pe site”):
 * - după `files.id`, doar fișierele publice care sunt poze (niciodată după cale sau nume);
 * - adresele vechi `/api/media/file/<nume>` se caută după numele din Payload (`legacySource = 'media'`).
 *   Payload n-avea mărimi generate, dar o adresă cu mărime („poza-300x200.webp”) duce la poza întreagă.
 * Doar pe server.
 */
import type { DbOrTx } from '@mateka/db'
import { files } from '@mateka/db/schema'
import { and, eq } from 'drizzle-orm'

import { parseId } from '../services/context'
import { isImageMimeType } from '../storage'

export type PublicImageFile = {
  id: number
  storageKey: string
  mimeType: string
  sizeBytes: number
  originalName: string
}

/** Poza publică cu id-ul dat (din adresă, deci orice text); null dacă nu e o poză publică. */
export const getPublicImageFile = async (db: DbOrTx, id: unknown): Promise<PublicImageFile | null> => {
  const fileId = parseId(id)
  if (fileId === null) return null
  const [row] = await db
    .select({
      id: files.id,
      storageKey: files.storageKey,
      mimeType: files.mimeType,
      sizeBytes: files.sizeBytes,
      originalName: files.originalName,
    })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.visibility, 'public')))
  // Și cheia trebuie să fie sub `public/`: un rând marcat greșit „public” nu poate servi un fișier privat.
  return row && isImageMimeType(row.mimeType) && row.storageKey.startsWith('public/') ? row : null
}

/** „poza-300x200.webp” → „poza.webp” (cum numea Payload mărimile generate). */
export const withoutSizeSuffix = (name: string): string | null => {
  const match = /^(.+)-\d{1,5}x\d{1,5}(\.[a-z0-9]{2,5})$/i.exec(name)
  return match ? `${match[1]}${match[2]}` : null
}

const legacyMediaId = async (db: DbOrTx, name: string): Promise<number | null> => {
  const [row] = await db
    .select({ id: files.id, mimeType: files.mimeType, storageKey: files.storageKey })
    .from(files)
    .where(and(eq(files.legacySource, 'media'), eq(files.legacyFilename, name), eq(files.visibility, 'public')))
  return row && isImageMimeType(row.mimeType) && row.storageKey.startsWith('public/') ? row.id : null
}

/**
 * Id-ul pozei de la o adresă veche `/api/media/file/<nume>`: întâi numele exact (unele nume vechi
 * conțin chiar „-300x211”), apoi fără mărime. Null dacă nu există.
 */
export const findLegacyMediaFileId = async (db: DbOrTx, name: string): Promise<number | null> => {
  if (!name || name.length > 300 || name.includes('/')) return null
  const exact = await legacyMediaId(db, name)
  if (exact !== null) return exact
  const base = withoutSizeSuffix(name)
  return base ? legacyMediaId(db, base) : null
}
