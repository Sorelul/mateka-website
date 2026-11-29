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

/** Pozele: singurele permise în `public/` (pozele produselor, logo-uri). */
export const IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'image/gif',
  'image/avif',
] as const

/** Documentele: doar în `private/` (fișierele clienților), ca în Payload. */
export const DOCUMENT_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
  'text/plain',
] as const

export const ALLOWED_MIME_TYPES = [...IMAGE_MIME_TYPES, ...DOCUMENT_MIME_TYPES] as const
export type AllowedMimeType = (typeof ALLOWED_MIME_TYPES)[number]

export const MAX_FILE_BYTES = 10_000_000

const EXTENSIONS: Record<AllowedMimeType, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'text/csv': 'csv',
  'text/plain': 'txt',
}

const KEY_PATTERN =
  /^(public|private)\/[0-9a-f]{2}\/[0-9a-f]{32}\.(jpg|png|webp|heic|heif|gif|avif|pdf|doc|docx|xls|xlsx|csv|txt)$/

export const isAllowedMimeType = (type: string): type is AllowedMimeType =>
  (ALLOWED_MIME_TYPES as readonly string[]).includes(type)

export const isImageMimeType = (type: string): boolean => (IMAGE_MIME_TYPES as readonly string[]).includes(type)

/** Extensia de pe disc pentru un tip permis. */
export const extensionForMimeType = (type: AllowedMimeType): string => EXTENSIONS[type]

/**
 * O cheie nouă, aleatorie, de forma pe care o acceptă `storagePath`: „private/3f/3f9a…c1.pdf”.
 * `saveFile` o folosește; copierea din Payload la fel, ca cheile să arate identic.
 */
export const newStorageKey = (visibility: FileVisibility, type: AllowedMimeType): string => {
  const name = randomBytes(16).toString('hex')
  return `${visibility}/${name.slice(0, 2)}/${name}.${EXTENSIONS[type]}`
}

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

/**
 * Familia reală, după primii octeți (nu după ce spune browserul). Word și Excel vechi au același
 * început (OLE), la fel docx și xlsx (ZIP), iar CSV și text nu au semnătură: pentru ele tipul exact
 * vine din ce declară browserul, dacă se potrivește cu familia. Null pentru orice altceva.
 */
type SniffedFamily = AllowedMimeType | 'ole' | 'zip' | 'text'

const sniffFamily = (bytes: Uint8Array): SniffedFamily | null => {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg'
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp'
  if (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a') return 'image/gif'
  if (ascii(bytes, 0, 5) === '%PDF-') return 'application/pdf'
  if (ascii(bytes, 4, 8) === 'ftyp') {
    const brand = ascii(bytes, 8, 12)
    if (['avif', 'avis'].includes(brand)) return 'image/avif'
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(brand)) return 'image/heic'
    if (['mif1', 'msf1', 'heif'].includes(brand)) return 'image/heif'
  }
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return 'ole'
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return 'zip'
  // Text: fără octeți 0 în primii 8 KB (un fișier binar aproape sigur îi are).
  if (!bytes.subarray(0, 8192).includes(0)) return 'text'
  return null
}

const FAMILY_OF: Partial<Record<AllowedMimeType, SniffedFamily>> = {
  'application/msword': 'ole',
  'application/vnd.ms-excel': 'ole',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'zip',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'zip',
  'text/csv': 'text',
  'text/plain': 'text',
}

/** Tipul real al pozelor și PDF-urilor; pentru restul, null (au nevoie și de tipul declarat). */
export const sniffMimeType = (bytes: Uint8Array): AllowedMimeType | null => {
  const family = sniffFamily(bytes)
  return family && isAllowedMimeType(family) ? family : null
}

const TOO_BIG = 'Fișierul e prea mare: cel mult 10 MB. Trimite o poză mai mică sau un PDF mai scurt.'
const BAD_TYPE_PRIVATE =
  'Se pot încărca poze (JPG, PNG, WEBP, HEIC, GIF, AVIF), PDF-uri și documente Word, Excel, CSV sau text.'
const BAD_TYPE_PUBLIC = 'Aici se pot pune doar poze: JPG, PNG, WEBP, HEIC, GIF sau AVIF.'

export type UploadCheck = { mimeType: AllowedMimeType; sizeBytes: number }

/**
 * Verifică mărimea și tipul (cel declarat și cel real). În `public/` intră doar poze; documentele
 * (Word, Excel, CSV, text) doar în `private/`. Mesajele sunt pe câmpul `file`.
 */
export const checkUpload = (
  bytes: Uint8Array,
  declaredType: string,
  visibility: FileVisibility = 'private',
): Result<UploadCheck> => {
  const badType = visibility === 'public' ? BAD_TYPE_PUBLIC : BAD_TYPE_PRIVATE
  if (bytes.byteLength === 0) return invalid('Fișierul e gol.', { file: 'Fișierul e gol. Alege altul.' })
  if (bytes.byteLength > MAX_FILE_BYTES) return invalid(TOO_BIG, { file: TOO_BIG })
  const declared = declaredType.toLowerCase().split(';')[0]!.trim()
  if (!isAllowedMimeType(declared)) return invalid(badType, { file: badType })
  if (visibility === 'public' && !isImageMimeType(declared)) return invalid(badType, { file: badType })
  const family = sniffFamily(bytes)
  if (!family) return invalid(badType, { file: badType })
  // Poze și PDF: tipul real decide. HEIC și HEIF sunt același fel de fișier; telefoanele le declară când așa, când așa.
  if (isAllowedMimeType(family)) {
    const sameFamily = family === declared || (family.startsWith('image/hei') && declared.startsWith('image/hei'))
    return sameFamily ? ok({ mimeType: family, sizeBytes: bytes.byteLength }) : invalid(badType, { file: badType })
  }
  // Word, Excel, CSV, text: tipul declarat, dacă se potrivește cu ce arată octeții.
  return FAMILY_OF[declared] === family
    ? ok({ mimeType: declared, sizeBytes: bytes.byteLength })
    : invalid(badType, { file: badType })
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
  const checked = checkUpload(input.bytes, input.mimeType, input.visibility)
  if (!checked.ok) return checked
  const storageKey = newStorageKey(input.visibility, checked.data.mimeType)
  await writeStoredFile(storageKey, input.bytes, root)
  return ok({ storageKey, ...checked.data })
}

/**
 * Scrie octeții la o cheie dată (de `saveFile` sau de copierea din Payload, care își păstrează cheile
 * la re-rulare). Nu verifică tipul: asta e treaba celui care cheamă.
 */
export const writeStoredFile = async (
  storageKey: string,
  bytes: Uint8Array,
  root: string = storageRoot(),
): Promise<void> => {
  const full = storagePath(storageKey, root)
  await mkdir(path.dirname(full), { recursive: true })
  // `wx`: nu suprascrie niciodată un fișier existent. 0o640: îl citesc doar contul abonamentului și grupul lui.
  await writeFile(full, bytes, { flag: 'wx', mode: 0o640 })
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
