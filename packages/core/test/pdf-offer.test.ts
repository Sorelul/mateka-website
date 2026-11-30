/**
 * Oferta în PDF: aceiași octeți pentru aceeași intrare (și la altă oră din aceeași zi), fontul cu
 * diacriticele românești inclus în fișier, reducerea tăiată, o trimitere veche (fără firmă și fără
 * reducere) și o ofertă lungă, pe mai multe pagini. Fără bază de date.
 */
import { writeFileSync } from 'node:fs'
import path from 'node:path'

import type { OfferSendContent } from '@mateka/db/values'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { pdfFontPath } from '../src/pdf/fonts'
import { offerPdfFileName, renderOfferPdf, type OfferPdfInput } from '../src/pdf/offer'

const company = {
  name: 'Firmă de test SRL',
  cif: 'RO00000000',
  regCom: 'J00/000/2000',
  registeredAddress: 'Str. Test 1, Tulcea',
  depotAddress: 'Str. Test 2, Tulcea',
  phones: ['0700 000 001'],
  email: 'depozit@example.com',
}

const content: OfferSendContent = {
  items: [
    {
      kind: 'lumber',
      label: 'Dulap 5 × 15 cm · 4 m',
      quantity: 20,
      unit: null,
      lengthM: 4,
      volumeM3: 0.6,
      priceBasis: 'm3',
      unitPriceBani: 145_000,
      lineTotalBani: 87_000,
      listUnitPriceBani: 160_000,
      listLineTotalBani: 96_000,
    },
    {
      kind: 'product',
      label: 'Șuruburi țâțâni, cutie mică',
      quantity: 2,
      unit: 'sac',
      lengthM: null,
      volumeM3: null,
      priceBasis: 'm3',
      unitPriceBani: 4_500,
      lineTotalBani: 9_000,
      listUnitPriceBani: null,
      listLineTotalBani: null,
    },
  ],
  delivery: 'city',
  address: 'Str. Test 4, Tulcea',
  deliveryCostBani: 15_000,
  note: 'Livrăm joi, între 8 și 12. Mulțumim că ne-ați ales!',
  validDays: 7,
  company,
}

const input = (overrides: Partial<OfferPdfInput> = {}): OfferPdfInput => ({
  requestId: 123,
  sendNumber: 2,
  content,
  totalBani: 111_000,
  issuedAt: new Date('2026-11-30T09:15:00Z'),
  validUntil: new Date('2026-12-07T09:15:00Z'),
  client: { name: 'Test local', phone: '0700 000 010', email: 'test.local@example.com' },
  ...overrides,
})

/** Un PDF necomprimat, ca text (latin1: fiecare octet un caracter). */
const plain = async (value: OfferPdfInput) => (await renderOfferPdf(value, { compress: false })).toString('latin1')

/** Ce coduri Unicode are fiecare glif inclus, din tabelul ToUnicode al fontului (poziția 0 e glif-ul gol). */
const toUnicodeEntries = (pdf: string): string[][] => {
  const tables: string[][] = []
  for (const match of pdf.matchAll(/beginbfrange\n([\s\S]*?)\nendbfrange/g)) {
    const entries: string[] = []
    for (const range of match[1]!.matchAll(/\[([^\]]*)\]/g)) entries.push(...[...range[1]!.matchAll(/<([^>]*)>/g)].map((entry) => entry[1]!))
    tables.push(entries)
  }
  return tables
}

/** O valoare din dicționarul /Info (pdfkit le scrie ca obiecte separate: `/Author 16 0 R`). */
const infoValue = (pdf: string, key: string): string | null => {
  const ref = new RegExp(`/${key} (\\d+) 0 R`).exec(pdf)?.[1]
  if (!ref) return null
  return new RegExp(`\\n${ref} 0 obj\\n([^\\n]*)\\nendobj`).exec(pdf)?.[1] ?? null
}

/** Datele din metadate: CreationDate și ModDate. */
const infoDates = (pdf: string) => ['CreationDate', 'ModDate'].map((key) => infoValue(pdf, key)?.replace(/[()]/g, ''))

/** Dacă e pus MATEKA_PDF_OUT, testele scriu PDF-urile acolo, ca să fie văzute cu ochii. */
const keep = (name: string, bytes: Buffer) => {
  const folder = process.env.MATEKA_PDF_OUT
  if (folder) writeFileSync(path.join(folder, name), bytes)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('PDF-ul ofertei', () => {
  it('aceeași intrare dă aceiași octeți, și la altă oră din aceeași zi', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T09:00:00Z'))
    const first = await renderOfferPdf(input())
    vi.setSystemTime(new Date('2026-11-30T16:42:13.500Z'))
    const second = await renderOfferPdf(input({ issuedAt: new Date('2026-11-30T16:40:00Z'), validUntil: new Date('2026-12-07T16:40:00Z') }))
    expect(second.equals(first)).toBe(true)
    expect(first.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    keep('oferta-reducere.pdf', first)

    // Altă zi: alt PDF (data ofertei e alta).
    const nextDay = await renderOfferPdf(input({ issuedAt: new Date('2026-12-01T09:15:00Z') }))
    expect(nextDay.equals(first)).toBe(false)
  })

  it('data din metadate e ziua din București a trimiterii, fără ora', async () => {
    // 23:30 la București pe 30 noiembrie e încă 30 noiembrie (21:30 UTC).
    const pdf = await plain(input({ issuedAt: new Date('2026-11-30T21:30:00Z') }))
    expect(infoDates(pdf)).toEqual(['D:20261130000000Z', 'D:20261130000000Z'])
    // 00:30 la București pe 1 decembrie (22:30 UTC pe 30 noiembrie).
    expect(infoDates(await plain(input({ issuedAt: new Date('2026-11-30T22:30:00Z') })))).toEqual(['D:20261201000000Z', 'D:20261201000000Z'])
  })

  it('fontul Barlow e inclus, cu ș, ț, ă, â, î (nu glif-ul gol)', async () => {
    const pdf = await plain(input())
    expect(pdf).toContain('/FontFile2')
    expect(pdf).toMatch(/\/BaseFont \/[A-Z]{6}\+Barlow/)
    expect(pdf).not.toContain('/Helvetica')
    const glyphs = toUnicodeEntries(pdf).flatMap((entries) => entries.map((entry, index) => ({ entry, index })))
    for (const code of ['0219', '021b', '0103', '00e2', '00ee', '0218', '021a']) {
      const found = glyphs.filter((glyph) => glyph.entry === code)
      expect(found.length, `U+${code.toUpperCase()}`).toBeGreaterThan(0)
      expect(found.every((glyph) => glyph.index > 0)).toBe(true)
    }
  })

  it('o trimitere veche, fără firmă și fără reducere, se face ca înainte: doar „Mateka Pro Distribution”', async () => {
    const old: OfferSendContent = {
      items: content.items.map(({ listUnitPriceBani: _list, listLineTotalBani: _total, ...item }) => item),
      delivery: 'pickup',
      address: null,
      deliveryCostBani: 0,
      note: null,
      validDays: 7,
    }
    const bytes = await renderOfferPdf(input({ content: old, totalBani: 96_000 }), { compress: false })
    const pdf = bytes.toString('latin1')
    keep('oferta-veche.pdf', await renderOfferPdf(input({ content: old, totalBani: 96_000 })))
    // Titlul și autorul (texte cu diacritice: UTF-16 în metadate).
    const utf16 = (text: string) => Buffer.from(`﻿${text}`, 'utf16le').swap16().toString('latin1')
    expect(pdf).toContain(utf16('Ofertă de preț nr. 123-2'))
    expect(infoValue(pdf, 'Author')).toBe('(Mateka Pro Distribution)')
    expect(pdf).not.toContain(company.name)
  })

  it('o ofertă lungă (200 de rânduri, mesaj de 2.000 de caractere) trece pe mai multe pagini', async () => {
    const many: OfferSendContent = {
      ...content,
      items: Array.from({ length: 200 }, (_, index) => ({
        ...content.items[index % 2]!,
        label: `${content.items[index % 2]!.label} — rândul ${index + 1}, cu o descriere lungă ca să treacă pe două rânduri în coloană`,
      })),
      note: 'Mesaj lung ș ț. '.repeat(125),
    }
    const bytes = await renderOfferPdf(input({ content: many }))
    keep('oferta-lunga.pdf', bytes)
    keep('oferta-30.pdf', await renderOfferPdf(input({ content: { ...many, items: many.items.slice(0, 30), note: content.note } })))
    const pages = bytes.toString('latin1').match(/\/Type \/Page\b/g) ?? []
    expect(pages.length).toBeGreaterThan(5)
  })

  it('oferta în lucru (ajunge la client pe WhatsApp): „Ofertă de preț nr. <cerere>”, fără „previzualizare”', async () => {
    const bytes = await renderOfferPdf(input({ sendNumber: null }))
    keep('oferta-in-lucru.pdf', bytes)
    const pdf = await plain(input({ sendNumber: null }))
    const utf16 = (text: string) => Buffer.from(`\ufeff${text}`, 'utf16le').swap16().toString('latin1')
    expect(infoValue(pdf, 'Title')).toBe(`(${utf16('Ofertă de preț nr. 123')})`)
    expect(pdf).not.toContain(utf16('previzualizare').slice(2))
    expect(offerPdfFileName(123, null)).toBe('oferta-mateka-123.pdf')
    expect(offerPdfFileName(123, 2)).toBe('oferta-mateka-123-2.pdf')
  })

  it('capitalul social apare doar când e în instantaneu', async () => {
    // Textul din pagină e scris cu glife (nu se poate căuta); se vede în lungimea rândului de identitate: alt PDF.
    const withCapital = await renderOfferPdf(input({ content: { ...content, company: { ...company, shareCapital: '200 lei' } } }))
    const without = await renderOfferPdf(input())
    const nullCapital = await renderOfferPdf(input({ content: { ...content, company: { ...company, shareCapital: null } } }))
    expect(withCapital.equals(without)).toBe(false)
    expect(nullCapital.equals(without)).toBe(true)
    keep('oferta-capital.pdf', withCapital)
  })

  it('fontul se găsește prin numele pachetului, din folderul de lucru', () => {
    expect(pdfFontPath('regular').replace(/\\/g, '/')).toMatch(/packages\/core\/assets\/fonts\/Barlow-Regular\.ttf$/)
  })
})
