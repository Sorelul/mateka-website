/**
 * Fișierele de pe disc, în `STORAGE_DIR` (ARHITECTURA.md, „Fișiere”):
 * - `public/` (pozele produselor) le servește site-ul;
 * - `private/` (fișiere de la clienți, contracte) le servește doar adminul, după verificarea drepturilor.
 *
 * Numele de pe disc sunt aleatorii („private/3f/3f9a…c1.pdf”), cu extensia dată de tipul real al
 * fișierului, nu de numele trimis. O cheie care nu are exact forma asta e refuzată, deci nu se poate
 * ieși din folder (`../`). Tipurile permise și limita de 10 MB sunt cele de pe site (attachments.ts).
 * Doar pe server (node:fs).
 */
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { FileVisibility } from '@mateka/db/values'

import { invalid, ok, type Result } from './services/context'

export const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
] as const
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number]

export const MAX_FILE_BYTES = 10_000_000

const EXTENSIONS: Record<AllowedMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'application/pdf': 'pdf',
}

const KEY_PATTERN = /^(public|private)\/[0-9a-f]{2}\/[0-9a-f]{32}\.(jpg|png|webp|heic|heif|pdf)$/

export const isAllowedMimeType = (type: string): type is AllowedMimeType =>
  (ALLOWED_MIME_TYPES as readonly string[]).includes(type)

/** Folderul de stocare, din STORAGE_DIR (cale absolută). */
export const storageRoot = (): string => {
  const dir = process.env.STORAGE_DIR
  if (!dir) throw new Error('Lipsește STORAGE_DIR: folderul cu fișierele încărcate (vezi .env.example).')
  if (!path.isAbsolute(dir)) throw new Error('STORAGE_DIR trebuie să fie o cale absolută.')
  return path.resolve(dir)
}

export const isStorageKey = (key: string): boolean => KEY_PATTERN.test(key)

/** Calea de pe disc a unei chei. Aruncă eroare la orice cheie care nu a fost făcută de `saveFile`. */
export const storagePath = (key: string, root: string = storageRoot()): string => {
  if (!isStorageKey(key)) throw new Error('Cheie de fișier nevalidă.')
  const full = path.resolve(root, ...key.split('/'))
  const relative = path.relative(root, full)
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Cheie de fișier nevalidă.')
  return full
}

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0): boolean =>
  signature.every((byte, index) => bytes[offset + index] === byte)

const ascii = (bytes: Uint8Array, start: number, end: number): string =>
  String.fromCharCode(...bytes.subarray(start, end))

/** Tipul real, după primii octeți (nu după ce spune browserul). Null pentru orice altceva. */
export const sniffMimeType = (bytes: Uint8Array): AllowedMimeType | null => {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp'
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf'
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12)
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(brand)) return 'image/heic'
    if (['mif1', 'msf1', 'heif'].includes(brand)) return 'image/heif'
  }
  return null
}

const TOO_BIG = 'Fișierul e prea mare: cel mult 10 MB. Trimite o poză mai mică sau un PDF mai scurt.'
const BAD_TYPE = 'Se pot încărca doar poze (JPG, PNG, WEBP, HEIC) și PDF-uri.'

export type UploadCheck = { mimeType: AllowedMimeType; sizeBytes: number }

/** Verifică mărimea și tipul (cel declarat și cel real). Mesajele sunt pe câmpul `file`. */
export const checkUpload = (bytes: Uint8Array, declaredType: string): Result<UploadCheck> => {
  if (bytes.byteLength === 0) return invalid('Fișierul e gol.', { file: 'Fișierul e gol. Alege altul.' })
  if (bytes.byteLength > MAX_FILE_BYTES) return invalid(TOO_BIG, { file: TOO_BIG })
  const sniffed = sniffMimeType(bytes)
  const declared = declaredType.toLowerCase().split(';')[0]!.trim()
  // HEIC și HEIF sunt același fel de fișier; telefoanele le declară când așa, când așa.
  const sameFamily =
    sniffed === declared ||
    (sniffed !== null && sniffed.startsWith('image/hei') && declared.startsWith('image/hei'))
  if (!sniffed || !isAllowedMimeType(declared) || !sameFamily) return invalid(BAD_TYPE, { file: BAD_TYPE })
  return ok({ mimeType: sniffed, sizeBytes: bytes.byteLength })
}

export type StoredFile = { storageKey: string; mimeType: AllowedMimeType; sizeBytes: number }

/**
 * Salvează fișierul sub o cheie nouă, aleatorie. Nu scrie nimic în baza de date: rândul din `files`
 * îl scrie serviciul care a primit fișierul, cu `storageKey` de aici.
 */
export const saveFile = async (
  input: { visibility: FileVisibility; bytes: Uint8Array; mimeType: string },
  root: string = storageRoot(),
): Promise<Result<StoredFile>> => {
  const checked = checkUpload(input.bytes, input.mimeType)
  if (!checked.ok) return checked
  const name = randomBytes(16).toString('hex')
  const storageKey = `${input.visibility}/${name.slice(0, 2)}/${name}.${EXTENSIONS[checked.data.mimeType]}`
  const full = storagePath(storageKey, root)
  await mkdir(path.dirname(full), { recursive: true })
  // `wx`: nu suprascrie niciodată un fișier existent. 0o640: îl citesc doar contul abonamentului și grupul lui.
  await writeFile(full, input.bytes, { flag: 'wx', mode: 0o640 })
  return ok({ storageKey, ...checked.data })
}

export const readStoredFile = async (storageKey: string, root: string = storageRoot()): Promise<Buffer> =>
  readFile(storagePath(storageKey, root))

/** Șterge fișierul de pe disc; nu se plânge dacă lipsește deja. */
export const deleteStoredFile = async (storageKey: string, root: string = storageRoot()): Promise<void> =>
  rm(storagePath(storageKey, root), { force: true })

/** `filename*` după RFC 5987: encodeURIComponent lasă necodate `'()*`, care acolo nu sunt permise. */
const encodeRfc5987 = (value: string): string =>
  encodeURIComponent(value).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)

/**
 * Headerele pentru un fișier privat trimis de admin: descărcare cu numele original, fără ca browserul
 * să ghicească alt tip și fără să ruleze ceva din el (`sandbox`, chiar deschis în pagină).
 * `inline` pentru poze și PDF-uri deschise în pagină. Numele nu poate rupe headerul (CR/LF, ghilimele).
 */
export const fileResponseHeaders = (
  file: { mimeType: string; sizeBytes: number; originalName: string },
  disposition: 'inline' | 'attachment' = 'attachment',
): Record<string, string> => {
  const fallback = file.originalName.replace(/[^\x20-\x7e]|["\\]/g, '_')
  return {
    'Content-Type': file.mimeType,
    'Content-Length': String(file.sizeBytes),
    'Content-Disposition': `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(file.originalName)}`,
    'Content-Security-Policy': 'sandbox',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  }
}
