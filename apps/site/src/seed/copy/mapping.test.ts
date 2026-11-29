/**
 * Transformările copierii, fără bază de date: pașii cererilor, banii, începutul pus de formular în
 * mesaj, Lexical → HTML, conturile, produsele și cererile.
 */
import { describe, expect, it } from 'vitest'

import type { Product, QuoteRequest, User } from '../../payload-types'
import { lexicalToHtml } from './lexical'
import { mapProduct, mapRequest, mapStage, mapUser, parseRequestMessage, toBani } from './mapping'
import { eatenFlagsError, parseCopyArgs } from './options'
import { decide } from './plan'
import type { Report } from './problems'

const text = (value: string, format = 0) => ({ type: 'text', version: 1, text: value, format, detail: 0, mode: 'normal', style: '' })
const paragraph = (...children: object[]) => ({ type: 'paragraph', version: 1, format: '', indent: 0, direction: 'ltr', children })
const cell = (headerState: number, children: object[], colSpan?: number) => ({ type: 'tablecell', version: 1, headerState, colSpan, children })
const root = (...children: object[]) => ({ root: { type: 'root', version: 1, format: '', indent: 0, direction: 'ltr', children } })

const paths = { products: new Map([[5, '/produs/scandura-2-5-x-15']]), categories: new Map([[2, '/catalog/cherestea/dulap']]) }

const collect = () => {
  const problems: { level: string; reason: string }[] = []
  const report: Report = (level, reason) => problems.push({ level, reason })
  return { problems, report }
}

describe('lei → bani', () => {
  it('înmulțește cu 100 și rotunjește la ban, fără erori de virgulă mobilă', () => {
    expect(toBani(45.5)).toBe(4550)
    expect(toBani(1.005)).toBe(101)
    expect(toBani(12.345)).toBe(1235)
    expect(toBani(0.1 + 0.2)).toBe(30)
    expect(toBani(0)).toBe(0)
    expect(toBani(null)).toBeNull()
    expect(toBani(undefined)).toBeNull()
  })
})

describe('ce se face cu un document Payload (rândul din baza nouă și registrul)', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 10, minute))
  const source = { createdAt: at(0), updatedAt: at(10) }
  const ledger = (minute: number) => ({ targetId: '7', sourceUpdatedAt: at(minute) })

  it('lipsă și fără registru → adaugă; lipsă, dar în registru → șters în admin, nu se adaugă la loc', () => {
    expect(decide(undefined, source, undefined)).toBe('insert')
    expect(decide(undefined, source, ledger(10))).toBe('deleted')
  })

  it('neatins → neschimbat sau actualizat; altă dată de creare → alt lucru', () => {
    expect(decide({ createdAt: at(0), updatedAt: at(10), version: 1 }, source, ledger(10))).toBe('same')
    expect(decide({ createdAt: at(0), updatedAt: at(5), version: 1 }, source, ledger(5))).toBe('update')
    expect(decide({ createdAt: at(0), updatedAt: at(5), version: 1 }, source, undefined)).toBe('update')
    expect(decide({ createdAt: at(1), updatedAt: at(10), version: 1 }, source, ledger(10))).toBe('collision')
  })

  it('lucrat doar în admin → păstrat; lucrat și în Payload după copiere → conflict', () => {
    expect(decide({ createdAt: at(0), updatedAt: at(20), version: 2 }, source, ledger(10))).toBe('kept')
    expect(decide({ createdAt: at(0), updatedAt: at(10), version: 1, adminChangedAt: at(15) }, source, ledger(10))).toBe('kept')
    expect(decide({ createdAt: at(0), updatedAt: at(10), version: 1, editedInAdmin: true }, source, ledger(10))).toBe('kept')
    // Payload schimbat după copiere (registrul e la 5), chiar dacă schimbarea din admin e mai nouă.
    expect(decide({ createdAt: at(0), updatedAt: at(20), version: 2 }, source, ledger(5))).toBe('conflict')
    expect(decide({ createdAt: at(0), updatedAt: at(5), version: 1, editedInAdmin: true }, source, ledger(5))).toBe('conflict')
  })

  it('conflictul rămâne la fiecare rulare: registrul nu înaintează până nu-l rezolvă un om', () => {
    const edited = { createdAt: at(0), updatedAt: at(20), version: 2 }
    const before = ledger(5)
    expect(decide(edited, source, before)).toBe('conflict')
    // A doua rulare: același registru (conflictul nu l-a mutat), același rezultat.
    expect(decide(edited, source, before)).toBe('conflict')
    // `--keep-admin` mută registrul la versiunea de acum din Payload: de acum, păstrat.
    expect(decide(edited, source, { ...before, sourceUpdatedAt: source.updatedAt })).toBe('kept')
  })

  it('lucrat în admin, dar fără registru (copiat înainte de registru) → conflict separat', () => {
    expect(decide({ createdAt: at(0), updatedAt: at(20), version: 2 }, source, undefined)).toBe('unlogged')
  })
})

describe('opțiunile', () => {
  const parse = (...argv: string[]) => {
    const parsed = parseCopyArgs(argv)
    if (!parsed.ok) throw new Error(parsed.error)
    return parsed.options
  }

  it('fără --write e o probă; cu --write scrie', () => {
    expect(parse().dryRun).toBe(true)
    expect(parse('--', '--dry-run').dryRun).toBe(true)
    expect(parse('--write').dryRun).toBe(false)
    expect(parse('--write', '--delta').entities).toEqual(new Set(['users', 'files', 'customers', 'requests']))
  })

  it('--keep-admin merge doar cu --write și doar cu entități copiate la rularea asta', () => {
    expect([...parse('--write', '--keep-admin=requests:12,customers:3,requests:13').keepAdmin]).toEqual([
      ['requests', new Set(['12', '13'])],
      ['customers', new Set(['3'])],
    ])
    expect(parseCopyArgs(['--keep-admin=requests:12'])).toMatchObject({ ok: false })
    expect(parseCopyArgs(['--write', '--keep-admin=files:3'])).toMatchObject({ ok: false })
    expect(parseCopyArgs(['--write', '--keep-admin=requests:abc'])).toMatchObject({ ok: false })
    expect(parseCopyArgs(['--write', '--only=products', '--keep-admin=requests:12'])).toMatchObject({ ok: false })
  })

  it('refuză argumentele necunoscute și --write împreună cu --dry-run', () => {
    expect(parseCopyArgs(['--wirte'])).toMatchObject({ ok: false })
    expect(parseCopyArgs(['--write', '--dry-run'])).toMatchObject({ ok: false })
    expect(parseCopyArgs(['--only=produse'])).toMatchObject({ ok: false })
  })

  it('observă opțiunile mâncate de npm (fără `--` înainte)', () => {
    expect(eatenFlagsError({ npm_config_write: 'true' })).toBe('Pune `--` înainte de opțiuni: npm run copy:new-db -- --write')
    expect(eatenFlagsError({ npm_config_dry_run: 'true' })).not.toBeNull()
    expect(eatenFlagsError({ npm_config_keep_admin: 'requests:1' })).not.toBeNull()
    expect(eatenFlagsError({ npm_config_cache: '/tmp' })).toBeNull()
  })
})

describe('„Unde am rămas”', () => {
  it('traduce fiecare stare Payload', () => {
    expect(mapStage('new')).toBe('sunat')
    expect(mapStage('in_progress')).toBe('oferta')
    expect(mapStage('quoted')).toBe('asteapta')
    expect(mapStage('won')).toBe('castigata')
    expect(mapStage('lost')).toBe('pierduta')
    expect(mapStage('altceva')).toBeNull()
  })
})

describe('începutul pus de formular în mesaj', () => {
  it('„Vrea ajutor cu lista” devine needsHelp + ce construiește, iar mesajul rămâne fără el', () => {
    expect(parseRequestMessage('Vrea ajutor cu lista. Ce construiește: o magazie 3 x 4 m\n\nSunați după ora 17.')).toEqual({
      needsHelp: true,
      projectNote: 'o magazie 3 x 4 m',
      smallOrderConfirmed: false,
      message: 'Sunați după ora 17.',
    })
    expect(parseRequestMessage('Vrea ajutor cu lista. Ce construiește: un gard')).toEqual({
      needsHelp: true,
      projectNote: 'un gard',
      smallOrderConfirmed: false,
      message: null,
    })
  })

  it('confirmarea listei mici devine smallOrderConfirmed', () => {
    expect(parseRequestMessage('A confirmat în formular că vrea doar atât.\n\nMulțumesc!')).toEqual({
      needsHelp: false,
      projectNote: null,
      smallOrderConfirmed: true,
      message: 'Mulțumesc!',
    })
    expect(parseRequestMessage('A confirmat în formular că vrea doar atât.').message).toBeNull()
  })

  it('un mesaj obișnuit (sau gol) rămâne cum e', () => {
    expect(parseRequestMessage('Aveți și Vrea ajutor cu lista.?')).toEqual({
      needsHelp: false,
      projectNote: null,
      smallOrderConfirmed: false,
      message: 'Aveți și Vrea ajutor cu lista.?',
    })
    expect(parseRequestMessage(null)).toEqual({ needsHelp: false, projectNote: null, smallOrderConfirmed: false, message: null })
    expect(parseRequestMessage('Vrea ajutor cu lista. Ce construiește: x\r\n\r\ny').message).toBe('y')
  })
})

describe('Lexical → HTML', () => {
  const description = root(
    paragraph(text('Tare ', 1), text('și frumos', 3), { type: 'linebreak', version: 1 }, text('rând nou')),
    { type: 'heading', version: 1, tag: 'h6', children: [text('Titlu')] },
    paragraph(
      { type: 'link', version: 3, fields: { linkType: 'custom', url: 'https://example.com/a?b=1&c=2', newTab: true }, children: [text('link')] },
      text(' și '),
      { type: 'link', version: 3, fields: { linkType: 'internal', doc: { relationTo: 'products', value: 5 } }, children: [text('produs')] },
      text(' și '),
      { type: 'link', version: 3, fields: { linkType: 'custom', url: 'javascript:alert(1)' }, children: [text('rău')] },
    ),
    {
      type: 'list',
      version: 1,
      listType: 'bullet',
      tag: 'ul',
      start: 1,
      children: [
        { type: 'listitem', version: 1, value: 1, children: [text('unu')] },
        { type: 'listitem', version: 1, value: 2, children: [text('doi')] },
      ],
    },
    {
      type: 'table',
      version: 1,
      children: [
        { type: 'tablerow', version: 1, children: [cell(1, [paragraph(text('Cap'))], 2)] },
        { type: 'tablerow', version: 1, children: [cell(0, [paragraph(text('a'))]), cell(0, [paragraph(text('b'))])] },
      ],
    },
    { type: 'upload', version: 3, relationTo: 'media', value: 3, fields: null },
    paragraph(),
  )

  it('păstrează paragrafele, îngroșat/cursiv, titlul (ca h3), linkurile, listele și tabelele', () => {
    const { html } = lexicalToHtml(description, paths)
    expect(html).toContain('<p><strong>Tare </strong><em><strong>și frumos</strong></em><br />rând nou</p>')
    expect(html).toContain('<h3>Titlu</h3>')
    expect(html).toContain('<a href="https://example.com/a?b=1&amp;c=2">link</a>')
    expect(html).toContain('<a href="/produs/scandura-2-5-x-15">produs</a>')
    expect(html).toContain('<ul><li>unu</li><li>doi</li></ul>')
    expect(html).toContain(
      '<table><tbody><tr><th colspan="2"><p>Cap</p></th></tr><tr><td><p>a</p></td><td><p>b</p></td></tr></tbody></table>',
    )
  })

  it('nu lasă nimic periculos sau din afara listei: fără div, class, style, target, javascript:, <p> în jurul tabelului', () => {
    const { html } = lexicalToHtml(description, paths)
    expect(html).not.toMatch(/<div|class=|style=|target=|rel=|javascript:|<p><table|<h6|<img|<span/)
    expect(html.endsWith('</table>')).toBe(true)
  })

  it('raportează ce nu se copiază (poza din text, linkul intern fără adresă)', () => {
    expect(lexicalToHtml(description, paths).notes).toEqual(['poză în text (nu se copiază; pozele de sub descriere sunt separat)'])
    const missing = lexicalToHtml(
      root(paragraph({ type: 'link', version: 3, fields: { linkType: 'internal', doc: { relationTo: 'products', value: 99 } }, children: [text('vechi')] })),
      paths,
    )
    expect(missing.html).toBe('<p>vechi</p>')
    expect(missing.notes[0]).toContain('link intern')
  })

  it('o descriere goală sau lipsă dă text gol', () => {
    expect(lexicalToHtml(null, paths).html).toBe('')
    expect(lexicalToHtml(root(paragraph()), paths).html).toBe('')
  })
})

describe('conturi', () => {
  const base = { createdAt: '2026-01-01T10:00:00.000Z', updatedAt: '2026-02-01T10:00:00.000Z', collection: 'users' } as const

  it('administratorul: rolul admin, email cu litere mici, nume din email când lipsește', () => {
    const row = mapUser({ ...base, id: 3, email: 'Sorin@Example.RO', isAdmin: true } as User)
    expect(row).toMatchObject({ id: 'payload-3', email: 'sorin@example.ro', name: 'sorin', role: 'admin', isAdmin: true, active: true, emailVerified: true })
  })

  it('bifele care se potrivesc cu o presetare dau rolul ei; altfel „altfel”, doar cu bifele true', () => {
    const sales = mapUser({
      ...base,
      id: 4,
      email: 'a@b.ro',
      name: 'Ana',
      active: false,
      permissions: {
        cereri: { read: true, create: true, update: true, delete: false },
        clienti: { read: true, create: true, update: true },
        produse: { read: true },
        categorii: { read: true },
      },
    } as User)
    expect(sales).toMatchObject({ role: 'vanzari', active: false, isAdmin: false })
    const custom = mapUser({ ...base, id: 5, email: 'c@d.ro', permissions: { produse: { read: true, update: true, delete: null } } } as unknown as User)
    expect(custom.role).toBe('altfel')
    expect(custom.permissions).toEqual({ produse: { read: true, update: true } })
  })
})

describe('produse', () => {
  it('cheresteaua: lungimile fără dubluri, online → price, adresele vechi fără slug-ul de acum, pozele în ordine', () => {
    const { problems, report } = collect()
    const mapped = mapProduct(
      {
        id: 7,
        title: 'Scândură 2,5 × 15',
        slug: 'scandura-2-5-x-15',
        legacySlugs: ['scandura-veche', 'scandura-2-5-x-15', 'scandura-veche'],
        kind: 'lumber',
        category: 2,
        images: [11, 12, 11],
        descriptionImages: [12],
        lumber: { lumberType: 'scandura', thicknessCm: 2.5, widthCm: 15, lengthsM: [4, 3, 4] },
        saleMode: 'online',
        price: 1299.99,
        availability: 'in_stock',
        _status: 'published',
        createdAt: '2026-01-01T10:00:00.000Z',
        updatedAt: '2026-02-01T10:00:00.000Z',
      } as unknown as Product,
      { categoryNames: () => ({ category: 'Dulapi', parentCategory: 'Cherestea' }), brandName: () => null, paths },
      report,
    )
    expect(mapped.row).toMatchObject({ kind: 'lumber', saleMode: 'price', priceBani: 129999, published: true, thicknessCm: 2.5 })
    expect(mapped.lengths).toEqual([4, 3])
    expect(mapped.legacySlugs).toEqual(['scandura-veche'])
    expect(mapped.images).toEqual([
      { mediaId: 11, placement: 'gallery', position: 0 },
      { mediaId: 12, placement: 'gallery', position: 1 },
      { mediaId: 12, placement: 'description', position: 0 },
    ])
    expect(mapped.row.searchText).toContain('2.5x15')
    expect(problems.map((problem) => problem.level)).toEqual(['warning'])
  })
})

describe('cereri', () => {
  const request = {
    id: 12,
    status: 'quoted',
    name: 'Ion',
    phone: '0722 523 308',
    email: 'Ion@Example.ro',
    delivery: 'city',
    address: 'Str. 1',
    message: 'Vrea ajutor cu lista. Ce construiește: o terasă\n\nSunați seara.',
    customer: 3,
    items: [
      { kind: null, product: 7, label: null, thicknessCm: 2.5, widthCm: 15, lengthM: 4, quantity: 10, volumeM3: 0.15, unitPrice: 1200, priceBasis: null, lineTotal: 180 },
      { kind: 'product', product: 8, label: 'Ciment', quantity: 2, unitPrice: 45.5, lineTotal: 91 },
      { kind: 'product', product: 99, label: 'Șters', quantity: 0 },
    ],
    totalPieces: 10,
    totalVolumeM3: 0.15,
    offer: { deliveryCost: 50, validDays: null, total: 321, note: 'Livrăm marți', sentAt: '2026-03-02T09:00:00.000Z', sentVia: null, validUntil: '2026-03-09T09:00:00.000Z' },
    attachments: [4, 4],
    internalNotes: '  A sunat de două ori  ',
    consentAt: '2026-03-01T08:00:00.000Z',
    source: { page: '/oferta', referrer: '', utmSource: 'google', ipHash: 'abc' },
    createdAt: '2026-03-01T08:00:00.000Z',
    updatedAt: '2026-03-02T09:00:00.000Z',
  } as unknown as QuoteRequest

  const lookups = {
    product: (id: number) =>
      id === 7 ? { title: 'Scândură 2,5 × 15', priceUnit: null } : id === 8 ? { title: 'Ciment', priceUnit: 'sac' as const } : null,
  }

  it('pasul, contactul, mesajul, banii, rândurile, oferta trimisă, notița și fișierele', () => {
    const { problems, report } = collect()
    const mapped = mapRequest(request, lookups, report)
    expect(mapped.row).toMatchObject({
      id: 12,
      stage: 'asteapta',
      stageChangedAt: new Date('2026-03-02T09:00:00.000Z'),
      origin: 'site',
      email: 'ion@example.ro',
      phoneNormalized: '40722523308',
      needsHelp: true,
      projectNote: 'o terasă',
      smallOrderConfirmed: false,
      message: 'Sunați seara.',
      customerId: 3,
      offerDeliveryCostBani: 5000,
      offerTotalBani: 32100,
      offerValidDays: 7,
      offerSentVia: 'email',
      source: { page: '/oferta', utmSource: 'google' },
      ipHash: 'abc',
      version: 1,
    })
    expect(mapped.items).toHaveLength(2)
    expect(mapped.items[0]).toMatchObject({ position: 0, kind: 'lumber', label: 'Scândură 2,5 × 15', unitPriceBani: 120000, lineTotalBani: 18000, priceBasis: 'm3', unit: null })
    expect(mapped.items[1]).toMatchObject({ position: 1, kind: 'product', unit: 'sac', unitPriceBani: 4550, lineTotalBani: 9100 })
    expect(mapped.offerSend).toMatchObject({ sentVia: 'email', recipient: 'ion@example.ro', totalBani: 32100, sentById: null })
    expect(mapped.offerSend?.content.items).toHaveLength(2)
    expect(mapped.offerSend?.content).toMatchObject({ delivery: 'city', deliveryCostBani: 5000, note: 'Livrăm marți', validDays: 7 })
    expect(mapped.note).toEqual({ text: 'A sunat de două ori', createdAt: new Date('2026-03-02T09:00:00.000Z') })
    expect(mapped.attachments).toEqual([4])
    expect(problems.filter((problem) => problem.level === 'error')).toHaveLength(1)
    expect(problems.some((problem) => problem.reason.includes('fără canal'))).toBe(true)
  })

  it('o cerere fără acord e de la telefon; „Nouă” devine „De sunat”, cu momentul ultimei schimbări', () => {
    const mapped = mapRequest({ ...request, status: 'new', consentAt: null, offer: {}, message: null } as QuoteRequest, lookups, () => {})
    expect(mapped.row).toMatchObject({ stage: 'sunat', origin: 'telefon', stageChangedAt: new Date('2026-03-02T09:00:00.000Z'), message: null })
    expect(mapped.offerSend).toBeNull()
  })
})
