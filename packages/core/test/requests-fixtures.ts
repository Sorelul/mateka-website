/** Date de probă pentru testele cererilor: produse, datele de pe site, un folder de stocare, momente proprii. */
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Db } from '@mateka/db'
import { productLengths, products, siteSettings } from '@mateka/db/schema'
import type { LumberType, PriceUnit, ProductKind, SaleMode } from '@mateka/db/values'
import { eq } from 'drizzle-orm'

import type { SiteQuoteInput } from '../src/services/requests-site'
import { slugify } from '../src/search'
import { unique } from './helpers'
import { insertCategory } from './products-fixtures'

export const PDF = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n')
export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
/** Un document Word vechi (OLE): îl primesc clienții, dar nu și cererile. */
export const DOC = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])

let phoneCounter = 0
let phonePrefix = '100'
/**
 * Fiecare fișier de test își alege prefixul lui (trei cifre, diferite între fișiere): baza e comună, iar
 * același număr în două fișiere ar lega cererile de același client.
 */
export const usePhonePrefix = (prefix: string) => {
  if (!/^\d{3}$/.test(prefix)) throw new Error('Prefixul are trei cifre.')
  phonePrefix = prefix
}
/** Un telefon unic „0700 ppp nnn” (zona de test), scris cu spații, și forma lui normalizată. */
export const newPhone = () => {
  phoneCounter += 1
  const tail = `${phonePrefix}${String(phoneCounter).padStart(3, '0')}`
  return { written: `0700 ${tail.slice(0, 3)} ${tail.slice(3)}`, normalized: `40700${tail}` }
}

let emailCounter = 0
export const newEmail = () => {
  emailCounter += 1
  return `test.local.${Date.now().toString(36)}${emailCounter}@example.com`
}

let dayCounter = 0
/**
 * Un moment doar al testului: în trecut, câte trei zile între apeluri, într-un an doar al fișierului de
 * test (după prefixul lui de telefon: „101” → 2001), ca limitele pe IP și pe confirmări (ferestre de o
 * oră / o zi) să nu numere cererile altor teste sau ale altor fișiere.
 */
export const privateNow = (): Date => {
  dayCounter += 1
  const year = 2000 + (Number(phonePrefix) - 100)
  return new Date(Date.UTC(year, 0, 1, 9, 0, 0) + dayCounter * 3 * 24 * 60 * 60 * 1000)
}

export type TestProduct = {
  id: number
  title: string
  slug: string
}

/** Un produs scris direct în bază (cu categorie), publicat implicit; cherestea cu lungimile date. */
export const insertProduct = async (
  db: Db,
  options: {
    kind?: ProductKind
    title?: string
    published?: boolean
    archived?: boolean
    saleMode?: SaleMode
    priceBani?: number | null
    priceUnit?: PriceUnit | null
    lumberType?: LumberType | null
    thicknessCm?: number | null
    widthCm?: number | null
    lengthsM?: number[]
  } = {},
): Promise<TestProduct> => {
  const kind = options.kind ?? 'product'
  const title = options.title ?? unique(kind === 'lumber' ? 'Dulap test' : 'Produs test')
  const category = await insertCategory(db)
  const [row] = await db
    .insert(products)
    .values({
      title,
      slug: `${slugify(title)}-${Math.random().toString(36).slice(2, 8)}`,
      kind,
      categoryId: category.id,
      saleMode: options.saleMode ?? 'price',
      priceBani: options.priceBani === undefined ? 4500 : options.priceBani,
      priceUnit: options.priceUnit === undefined ? (kind === 'lumber' ? 'm3' : 'buc') : options.priceUnit,
      lumberType: kind === 'lumber' ? (options.lumberType === undefined ? 'dulap' : options.lumberType) : null,
      thicknessCm: kind === 'lumber' ? (options.thicknessCm === undefined ? 5 : options.thicknessCm) : null,
      widthCm: kind === 'lumber' ? (options.widthCm === undefined ? 15 : options.widthCm) : null,
      published: options.published ?? true,
      archivedAt: options.archived ? new Date('2026-01-01T00:00:00Z') : null,
      searchText: title.toLowerCase(),
    })
    .returning({ id: products.id, title: products.title, slug: products.slug })
  const lengths = kind === 'lumber' ? (options.lengthsM ?? [3, 4, 6]) : []
  if (lengths.length > 0) {
    await db.insert(productLengths).values(lengths.map((lengthM, position) => ({ productId: row!.id, lengthM, position })))
  }
  return row!
}

/** „Date de pe site” pentru emailuri: rândul 1, scris sau înlocuit. */
export const setSiteSettings = async (
  db: Db,
  values: Partial<typeof siteSettings.$inferInsert> = {},
): Promise<void> => {
  const row = {
    address: 'Str. Test 1, Tulcea',
    phones: [{ number: '0700 000 001' }],
    email: 'depozit@example.com',
    openingHours: ['Luni–Vineri 08–17'],
    responseTime: 'în 2 ore lucrătoare',
    quoteNotificationEmails: ['cereri@example.com'],
    sendClientConfirmation: true,
    ...values,
  }
  const [existing] = await db.select({ id: siteSettings.id }).from(siteSettings).where(eq(siteSettings.id, 1))
  if (existing) await db.update(siteSettings).set(row).where(eq(siteSettings.id, 1))
  else await db.insert(siteSettings).values({ id: 1, ...row })
}

/** O cerere de pe site bună, de completat cu ce schimbă testul. */
export const siteInput = (overrides: Partial<SiteQuoteInput> = {}): SiteQuoteInput => ({
  name: 'Test local',
  phone: newPhone().written,
  email: null,
  delivery: 'pickup',
  address: null,
  message: null,
  projectNote: null,
  smallOrderConfirmed: false,
  consent: true,
  lumber: [],
  products: [],
  attachment: null,
  source: { page: '/oferta' },
  ipHash: `ip-${Math.random().toString(36).slice(2, 12)}`,
  ...overrides,
})

/** Un folder de stocare doar pentru fișierul de test; `files()` = toate fișierele de pe disc din el. */
export const tempStorage = async (prefix: string) => {
  const root = await mkdtemp(path.join(tmpdir(), prefix))
  const files = async (): Promise<string[]> => {
    const found: string[] = []
    const walk = async (dir: string) => {
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) await walk(full)
        else found.push(full)
      }
    }
    await walk(root)
    return found
  }
  return { root, files, remove: () => rm(root, { recursive: true, force: true }) }
}
