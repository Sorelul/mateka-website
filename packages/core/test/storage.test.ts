import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  checkUpload,
  deleteStoredFile,
  extensionForMimeType,
  fileResponseHeaders,
  isStorageKey,
  MAX_FILE_BYTES,
  newStorageKey,
  readStoredFile,
  saveFile,
  sniffMimeType,
  storagePath,
  storageRoot,
} from '../src/storage'

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
const PDF = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n')
const HEIC = Uint8Array.from([0, 0, 0, 24, ...new TextEncoder().encode('ftypheic'), 0, 0, 0, 0])
const TEXT = new TextEncoder().encode('<script>alert(1)</script>')
const GIF = new TextEncoder().encode('GIF89a\u0001\u0000\u0001\u0000')
const AVIF = Uint8Array.from([0, 0, 0, 28, ...new TextEncoder().encode('ftypavif'), 0, 0, 0, 0])
const ZIP = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0])
const OLE = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])
const CSV = new TextEncoder().encode('nume;telefon\nIon;0700 000 001\n')

let root: string

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'mateka-storage-test-'))
})

afterAll(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('tipul real al fișierului', () => {
  it('recunoaște pozele și PDF-urile după primii octeți', () => {
    expect(sniffMimeType(PNG)).toBe('image/png')
    expect(sniffMimeType(PDF)).toBe('application/pdf')
    expect(sniffMimeType(HEIC)).toBe('image/heic')
    expect(sniffMimeType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg')
    expect(sniffMimeType(TEXT)).toBeNull()
    expect(sniffMimeType(GIF)).toBe('image/gif')
    expect(sniffMimeType(AVIF)).toBe('image/avif')
    // Word/Excel/CSV nu au tip doar din octeți: au nevoie și de ce declară browserul.
    expect(sniffMimeType(ZIP)).toBeNull()
    expect(sniffMimeType(OLE)).toBeNull()
  })

  it('cheile noi au forma acceptată și extensia tipului', () => {
    const key = newStorageKey('private', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(key).toMatch(/^private\/[0-9a-f]{2}\/[0-9a-f]{32}\.xlsx$/)
    expect(isStorageKey(key)).toBe(true)
    expect(extensionForMimeType('image/avif')).toBe('avif')
  })
})

describe('checkUpload', () => {
  it('refuză tipurile nepermise, chiar declarate ca poze', () => {
    for (const [bytes, type] of [
      [TEXT, 'text/html'],
      [TEXT, 'image/png'],
      [PNG, 'image/gif'],
      [PNG, 'application/pdf'],
    ] as const) {
      const result = checkUpload(bytes, type)
      expect(result.ok, type).toBe(false)
      if (!result.ok) {
        expect(result.error.code).toBe('invalid')
        expect(result.error.fields?.file).toBe(
          'Se pot încărca poze (JPG, PNG, WEBP, HEIC, GIF, AVIF), PDF-uri și documente Word, Excel, CSV sau text.',
        )
      }
    }
  })

  it('primește documentele doar dacă octeții se potrivesc cu tipul declarat', () => {
    const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    const XLS = 'application/vnd.ms-excel'
    expect(checkUpload(ZIP, DOCX)).toEqual({ ok: true, data: { mimeType: DOCX, sizeBytes: ZIP.byteLength } })
    expect(checkUpload(OLE, XLS)).toEqual({ ok: true, data: { mimeType: XLS, sizeBytes: OLE.byteLength } })
    expect(checkUpload(CSV, 'text/csv; charset=utf-8').ok).toBe(true)
    expect(checkUpload(CSV, 'text/plain').ok).toBe(true)
    // Un ZIP declarat PDF, un PDF declarat Word, un binar declarat CSV: refuzate.
    expect(checkUpload(ZIP, 'application/pdf').ok).toBe(false)
    expect(checkUpload(PDF, DOCX).ok).toBe(false)
    expect(checkUpload(Uint8Array.from([0x61, 0, 0x62]), 'text/csv').ok).toBe(false)
  })

  it('în public intră doar poze', () => {
    const pdf = checkUpload(PDF, 'application/pdf', 'public')
    expect(pdf.ok).toBe(false)
    if (!pdf.ok) expect(pdf.error.fields?.file).toBe('Aici se pot pune doar poze: JPG, PNG, WEBP, HEIC, GIF sau AVIF.')
    expect(checkUpload(CSV, 'text/csv', 'public').ok).toBe(false)
    expect(checkUpload(PNG, 'image/png', 'public').ok).toBe(true)
    expect(checkUpload(GIF, 'image/gif', 'public').ok).toBe(true)
  })

  it('refuză peste 10 MB și fișierele goale', () => {
    const big = new Uint8Array(MAX_FILE_BYTES + 1)
    big.set(PNG)
    const tooBig = checkUpload(big, 'image/png')
    expect(tooBig.ok).toBe(false)
    if (!tooBig.ok) expect(tooBig.error.message).toMatch(/prea mare: cel mult 10 MB/)
    expect(checkUpload(new Uint8Array(0), 'image/png').ok).toBe(false)
  })

  it('primește HEIC declarat ca HEIF (telefoanele le amestecă)', () => {
    expect(checkUpload(HEIC, 'image/heif')).toEqual({ ok: true, data: { mimeType: 'image/heic', sizeBytes: HEIC.byteLength } })
  })
})

describe('saveFile / readStoredFile / deleteStoredFile', () => {
  it('salvează sub o cheie aleatorie, citește înapoi, șterge', async () => {
    const saved = await saveFile({ visibility: 'private', bytes: PDF, mimeType: 'application/pdf' }, root)
    expect(saved.ok).toBe(true)
    if (!saved.ok) return
    expect(saved.data.storageKey).toMatch(/^private\/[0-9a-f]{2}\/[0-9a-f]{32}\.pdf$/)
    expect(saved.data.sizeBytes).toBe(PDF.byteLength)
    const full = storagePath(saved.data.storageKey, root)
    expect(full.startsWith(root)).toBe(true)
    expect(Buffer.compare(await readStoredFile(saved.data.storageKey, root), Buffer.from(PDF))).toBe(0)
    await deleteStoredFile(saved.data.storageKey, root)
    expect(existsSync(full)).toBe(false)
  })

  it('nu scrie nimic pentru un fișier refuzat', async () => {
    const result = await saveFile({ visibility: 'public', bytes: TEXT, mimeType: 'image/png' }, root)
    expect(result.ok).toBe(false)
  })

  it('cheile din afara folderului sunt imposibile', async () => {
    for (const key of [
      '../secret.txt',
      'public/../../secret.pdf',
      'private/ab/../../../etc/passwd',
      'private\\ab\\0123456789abcdef0123456789abcdef.pdf',
      '/etc/passwd',
      'C:/Windows/win.ini',
      'other/ab/0123456789abcdef0123456789abcdef.pdf',
      'public/ab/0123456789abcdef0123456789abcdef.exe',
    ]) {
      expect(() => storagePath(key, root), key).toThrow('Cheie de fișier nevalidă.')
      await expect(readStoredFile(key, root), key).rejects.toThrow('Cheie de fișier nevalidă.')
      await expect(deleteStoredFile(key, root), key).rejects.toThrow('Cheie de fișier nevalidă.')
    }
  })

  it('STORAGE_DIR trebuie să existe și să fie cale absolută', () => {
    const previous = process.env.STORAGE_DIR
    try {
      delete process.env.STORAGE_DIR
      expect(() => storageRoot()).toThrow(/Lipsește STORAGE_DIR/)
      process.env.STORAGE_DIR = './storage'
      expect(() => storageRoot()).toThrow(/cale absolută/)
    } finally {
      if (previous === undefined) delete process.env.STORAGE_DIR
      else process.env.STORAGE_DIR = previous
    }
  })
})

describe('fileResponseHeaders', () => {
  it('descărcare cu numele original, fără ghicirea tipului și fără scripturi', () => {
    const headers = fileResponseHeaders({ mimeType: 'application/pdf', sizeBytes: 10, originalName: 'Contract ș "1".pdf' })
    expect(headers['X-Content-Type-Options']).toBe('nosniff')
    expect(headers['Content-Security-Policy']).toBe('sandbox')
    expect(headers['Content-Disposition']).toBe(
      `attachment; filename="Contract _ _1_.pdf"; filename*=UTF-8''Contract%20%C8%99%20%221%22.pdf`,
    )
  })

  it('un nume cu CR/LF, ghilimele sau backslash nu rupe headerul', () => {
    const headers = fileResponseHeaders(
      { mimeType: 'image/png', sizeBytes: 1, originalName: 'a"\r\nSet-Cookie: x=1\\b.png' },
      'inline',
    )
    const value = headers['Content-Disposition']!
    expect(value).not.toMatch(/[\r\n]/)
    expect(value).toBe(`inline; filename="a___Set-Cookie: x=1_b.png"; filename*=UTF-8''a%22%0D%0ASet-Cookie%3A%20x%3D1%5Cb.png`)
  })

  it("în filename* se codează și '()*", () => {
    const headers = fileResponseHeaders({ mimeType: 'application/pdf', sizeBytes: 1, originalName: "Ofertă (v2)*'final'.pdf" })
    expect(headers['Content-Disposition']).toContain(`filename*=UTF-8''Ofert%C4%83%20%28v2%29%2A%27final%27.pdf`)
  })
})
