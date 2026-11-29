/**
 * Verificările de după copiere (docs/admin-nou/copiere.md, „Ce se verifică”): numărul de rânduri,
 * fișierele de pe disc, descrierile, cheresteaua, adresele vechi, pozele, secvențele și o probă de
 * produse comparate câmp cu câmp cu Payload. Arată doar id-uri și numere, fără date personale.
 */
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { sanitizeProductHtml } from '@mateka/core/html'
import {
  customerEmails,
  files,
  productImages,
  productLengths,
  products,
  productSlugRedirects,
  siteSettings,
  users,
} from '@mateka/db/schema'
import { eq, inArray, isNotNull, sql } from 'drizzle-orm'

import type { Product } from '../../payload-types'
import type { CopyContext } from './context'
import { legacyKey, sha256, storedHash } from './files'
import { LEDGER_SLUG, ledgerKey } from './ledger'
import { lexicalHasText } from './lexical'
import { relIds, toBani, type MappedProduct } from './mapping'
import type { Entity } from './options'
import { maxId, nextSequenceValue, type SequenceTable } from './sequences'
import type { Problems } from './problems'
import type { SourceData } from './source'

export type Check = { name: string; ok: boolean; detail: string }

/**
 * Produsele pe care adminul nou le-ar refuza la următoarea salvare (se copiază așa cum sunt, dar
 * cine le deschide trebuie să completeze). Avertismente, cu id-urile; merge și la probă.
 */
export const warnProductsAdminWouldReject = (problems: Problems, mapped: ReadonlyMap<number, MappedProduct>): void => {
  const rows = [...mapped.values()].map((product) => product.row)
  const groups: [string, number[]][] = [
    ['au „Preț afișat” fără preț', rows.filter((row) => row.saleMode === 'price' && row.priceBani == null).map((row) => row.id)],
    ['au „Preț afișat” fără unitate', rows.filter((row) => row.saleMode === 'price' && row.priceUnit == null).map((row) => row.id)],
    ['sunt „La comandă” fără numărul de zile', rows.filter((row) => row.availability === 'on_order' && row.leadTimeDays == null).map((row) => row.id)],
  ]
  for (const [what, ids] of groups) {
    if (ids.length > 0) problems.warn('products', null, `${ids.length} produse ${what}: adminul le-ar cere completate la următoarea salvare (${ids.join(', ')})`)
  }
}

const SEQUENCE_OF: Partial<Record<Entity, SequenceTable>> = {
  categories: 'categories',
  brands: 'brands',
  suppliers: 'suppliers',
  products: 'products',
  customers: 'customers',
  requests: 'quote_requests',
}

const idsIn = async (ctx: CopyContext, table: string): Promise<Set<number>> => {
  const result = await ctx.db.execute<{ id: number }>(sql`select id from ${sql.identifier(table)}`)
  return new Set(result.rows.map((row) => row.id))
}

const countCheck = (name: string, expected: number[], present: Set<number>): Check => {
  const missing = expected.filter((id) => !present.has(id))
  return {
    name,
    ok: missing.length === 0,
    detail: `${expected.length - missing.length} din ${expected.length}${missing.length ? `; lipsesc id-urile ${missing.slice(0, 20).join(', ')}` : ''}`,
  }
}

/** Câmpurile unui produs comparate cu Payload, direct din documentul Payload (nu prin mapping.ts). */
const compareProduct = (
  doc: Product,
  row: typeof products.$inferSelect,
  lengths: number[],
  redirects: string[],
  images: { placement: string; position: number; legacyId: number | null }[],
): string[] => {
  const differs: string[] = []
  const same = (field: string, a: unknown, b: unknown) => {
    if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) differs.push(field)
  }
  const blank = (value: string | null | undefined) => (value?.trim() ? value.trim() : null)
  same('title', row.title, doc.title)
  same('slug', row.slug, doc.slug)
  same('kind', row.kind, doc.kind === 'lumber' ? 'lumber' : 'product')
  same('categoryId', row.categoryId, typeof doc.category === 'number' ? doc.category : doc.category?.id)
  same('brandId', row.brandId, typeof doc.brand === 'number' ? doc.brand : (doc.brand?.id ?? null))
  same('shortDescription', row.shortDescription, blank(doc.shortDescription))
  same('saleMode', row.saleMode, doc.saleMode === 'online' ? 'price' : doc.saleMode)
  same('priceBani', row.priceBani, toBani(doc.price))
  same('priceUnit', row.priceUnit, doc.priceUnit)
  same('priceNote', row.priceNote, blank(doc.priceNote))
  same('availability', row.availability, doc.availability)
  same('leadTimeDays', row.leadTimeDays, doc.leadTimeDays)
  same('supplierCode', row.supplierCode, blank(doc.supplierSku))
  same('sku', row.sku, blank(doc.sku))
  same('lockedFields', row.lockedFields, doc.lockedFields ?? [])
  same('metaTitle', row.metaTitle, blank(doc.seo?.metaTitle))
  same('metaDescription', row.metaDescription, blank(doc.seo?.metaDescription))
  same('published', row.published, doc._status === 'published')
  same('specs', row.specs, (doc.specs ?? []).map(({ label, value }) => ({ label, value })))
  same('createdAt', row.createdAt.toISOString(), new Date(doc.createdAt).toISOString())
  same('updatedAt', row.updatedAt.toISOString(), new Date(doc.updatedAt).toISOString())
  if (doc.kind === 'lumber') {
    same('lumberType', row.lumberType, doc.lumber?.lumberType)
    same('thicknessCm', row.thicknessCm, doc.lumber?.thicknessCm)
    same('widthCm', row.widthCm, doc.lumber?.widthCm)
    same('lengths', lengths, doc.lumber?.lengthsM ?? [])
  }
  same('redirects', [...redirects].sort(), [...(doc.legacySlugs ?? [])].sort())
  const legacyOf = (placement: string) =>
    images
      .filter((image) => image.placement === placement)
      .sort((a, b) => a.position - b.position)
      .map((image) => image.legacyId)
  same('images', legacyOf('gallery'), relIds(doc.images))
  same('descriptionImages', legacyOf('description'), relIds(doc.descriptionImages))
  same('descriptionHtml', Boolean(row.descriptionHtml), lexicalHasText(doc.description))
  return differs
}

/** 5 produse răspândite pe toată lista, cu cel puțin unul de cherestea și unul cu descriere. */
const sampleProducts = (docs: Product[]): Product[] => {
  if (docs.length <= 5) return docs
  const picked = [0, 1, 2, 3, 4].map((index) => docs[Math.floor((index * (docs.length - 1)) / 4)]!)
  const lumber = docs.find((doc) => doc.kind === 'lumber')
  if (lumber && !picked.some((doc) => doc.kind === 'lumber')) picked[4] = lumber
  const described = docs.find((doc) => doc.kind !== 'lumber' && lexicalHasText(doc.description) && !picked.includes(doc))
  if (described && !picked.some((doc) => lexicalHasText(doc.description))) picked[3] = described
  return picked
}

export const runChecks = async (
  ctx: CopyContext,
  source: SourceData,
  entities: ReadonlySet<Entity>,
  mappedProducts: Map<number, MappedProduct> | null,
  storageRoot: string,
): Promise<{ checks: Check[]; sample: { id: number; differs: string[] }[] }> => {
  const checks: Check[] = []
  const sample: { id: number; differs: string[] }[] = []
  const has = (entity: Entity) => entities.has(entity)

  // Numărul de rânduri: fiecare document Payload are rândul lui în baza nouă.
  if (has('users')) {
    checks.push({
      name: 'conturi',
      ok: source.users.every((user) => ctx.userIds.has(user.id)),
      detail: `${source.users.filter((user) => ctx.userIds.has(user.id)).length} din ${source.users.length} au cont în baza nouă`,
    })
    const upper = await ctx.db.select({ id: users.id }).from(users).where(sql`${users.email} <> lower(${users.email})`)
    checks.push({ name: 'emailuri de cont cu litere mici', ok: upper.length === 0, detail: `${upper.length} cu litere mari` })
  }
  if (has('files')) {
    const stored = await ctx.db.select().from(files).where(isNotNull(files.legacySource))
    const keys = new Set(stored.map((row) => legacyKey(row.legacySource!, row.legacyId!)))
    const groups = [
      ['media', ctx.delta ? [] : source.media],
      ['quote-attachments', source.quoteAttachments],
      ['customer-files', source.customerFiles],
    ] as const
    const sourceFiles = new Map<string, string>()
    for (const [name, docs] of groups) {
      if (ctx.delta && name === 'media') continue
      for (const doc of docs) if (doc.filename) sourceFiles.set(legacyKey(name, doc.id), path.join(source.uploadDirs[name], doc.filename))
      // Cele șterse în adminul nou (în registru, fără rând) nu trebuie să existe.
      const expected = docs.filter((doc) => keys.has(legacyKey(name, doc.id)) || !ctx.ledger.has(ledgerKey(name, doc.id)))
      const missing = expected.filter((doc) => !keys.has(legacyKey(name, doc.id))).map((doc) => doc.id)
      checks.push({
        name: `fișiere ${name}`,
        ok: missing.length === 0,
        detail: `${expected.length - missing.length} din ${expected.length}${missing.length ? `; lipsesc ${missing.slice(0, 20).join(', ')}` : ''}`,
      })
    }
    // Octeții: fișierul din STORAGE_DIR are același sha256 ca cel din Payload.
    const badDisk: number[] = []
    for (const row of stored) {
      const onDisk = await storedHash(row.storageKey, storageRoot)
      const sourcePath = sourceFiles.get(legacyKey(row.legacySource!, row.legacyId!))
      if (onDisk === null) badDisk.push(row.id)
      else if (sourcePath && existsSync(sourcePath) && sha256(await readFile(sourcePath)) !== onDisk) badDisk.push(row.id)
    }
    const noType = stored.filter((row) => !row.mimeType || !(row.sizeBytes > 0))
    checks.push({
      name: 'fișiere pe disc, identice cu cele din Payload (sha256)',
      ok: badDisk.length === 0,
      detail: `${stored.length - badDisk.length} din ${stored.length}${badDisk.length ? `; probleme la files.id ${badDisk.slice(0, 20).join(', ')}` : ''}`,
    })
    checks.push({ name: 'fișiere cu tip și mărime', ok: noType.length === 0, detail: `${noType.length} fără tip sau mărime` })
  }
  for (const [entity, table, docs] of [
    ['categories', 'categories', source.categories],
    ['brands', 'brands', source.brands],
    ['suppliers', 'suppliers', source.suppliers],
    ['products', 'products', source.products],
    ['customers', 'customers', source.customers],
    ['requests', 'quote_requests', source.requests],
  ] as const) {
    if (!has(entity)) continue
    const present = await idsIn(ctx, table)
    // Cele șterse (sau unite) în adminul nou sunt în registru, fără rând: nu lipsesc.
    const expected = docs.map((doc) => doc.id).filter((id) => present.has(id) || !ctx.ledger.has(ledgerKey(LEDGER_SLUG[entity], id)))
    checks.push(countCheck(entity, expected, present))
  }
  if (has('settings')) {
    const [row] = await ctx.db.select({ id: siteSettings.id }).from(siteSettings)
    checks.push({ name: 'date de pe site', ok: Boolean(row), detail: row ? 'rândul 1 există' : 'lipsește rândul 1' })
  }

  if (has('products') && mappedProducts) {
    // Conținutul se verifică la produsele scrise acum; cele păstrate (lucrate în admin) pot diferi de Payload.
    const writtenDocs = source.products.filter((doc) => ctx.written.products.has(doc.id))
    const ids = writtenDocs.map((doc) => doc.id)
    const rows = ids.length ? await ctx.db.select().from(products).where(inArray(products.id, ids)) : []
    const byId = new Map(rows.map((row) => [row.id, row]))

    // Descrierile: curățate și ne-goale acolo unde Payload avea text.
    const described = writtenDocs.filter((doc) => lexicalHasText(doc.description))
    const empty = described.filter((doc) => !byId.get(doc.id)?.descriptionHtml).map((doc) => doc.id)
    const dirty = rows.filter((row) => row.descriptionHtml && sanitizeProductHtml(row.descriptionHtml) !== row.descriptionHtml).map((row) => row.id)
    checks.push({
      name: 'descrieri HTML ne-goale',
      ok: empty.length === 0,
      detail: `${described.length - empty.length} din ${described.length} produse cu descriere${empty.length ? `; goale: ${empty.join(', ')}` : ''}`,
    })
    checks.push({ name: 'descrieri HTML curățate', ok: dirty.length === 0, detail: dirty.length ? `necurățate: ${dirty.join(', ')}` : 'toate trec prin sanitizeProductHtml neschimbate' })

    // Cheresteaua și lungimile.
    const lengthRows = ids.length ? await ctx.db.select().from(productLengths).where(inArray(productLengths.productId, ids)) : []
    const lengthsOf = (id: number) =>
      lengthRows
        .filter((row) => row.productId === id)
        .sort((a, b) => a.position - b.position)
        .map((row) => Number(row.lengthM))
    const lumberDocs = writtenDocs.filter((doc) => doc.kind === 'lumber')
    const lumberRows = rows.filter((row) => row.kind === 'lumber')
    const wrongLengths = lumberDocs.filter((doc) => JSON.stringify(lengthsOf(doc.id)) !== JSON.stringify(mappedProducts.get(doc.id)?.lengths ?? [])).map((doc) => doc.id)
    checks.push({
      name: 'cherestea și lungimi',
      ok: lumberRows.length === lumberDocs.length && wrongLengths.length === 0,
      detail: `${lumberRows.length} produse de cherestea (Payload: ${lumberDocs.length}), ${lengthRows.length} lungimi${wrongLengths.length ? `; diferă la ${wrongLengths.join(', ')}` : ''}`,
    })

    // Adresele vechi.
    const redirectRows = ids.length ? await ctx.db.select().from(productSlugRedirects).where(inArray(productSlugRedirects.productId, ids)) : []
    const expectedRedirects = ids.reduce((sum, id) => sum + (mappedProducts.get(id)?.legacySlugs.length ?? 0), 0)
    const clash = await ctx.db
      .select({ oldSlug: productSlugRedirects.oldSlug })
      .from(productSlugRedirects)
      .innerJoin(products, eq(products.slug, productSlugRedirects.oldSlug))
    checks.push({
      name: 'adrese vechi',
      ok: redirectRows.length === expectedRedirects && clash.length === 0,
      detail: `${redirectRows.length} din ${expectedRedirects}; ${clash.length} egale cu un slug de acum`,
    })

    // Pozele: legăturile, în ordine, spre fișierele copiate.
    const imageRows = ids.length
      ? await ctx.db
          .select({ productId: productImages.productId, placement: productImages.placement, position: productImages.position, legacyId: files.legacyId })
          .from(productImages)
          .innerJoin(files, eq(files.id, productImages.fileId))
          .where(inArray(productImages.productId, ids))
      : []
    const expectedImages = ids.reduce((sum, id) => sum + (mappedProducts.get(id)?.images.length ?? 0), 0)
    checks.push({ name: 'poze de produs', ok: imageRows.length === expectedImages, detail: `${imageRows.length} legături din ${expectedImages}` })

    // Proba: 5 produse, câmp cu câmp.
    const redirectsOf = (id: number) => redirectRows.filter((row) => row.productId === id).map((row) => row.oldSlug)
    for (const doc of sampleProducts(writtenDocs)) {
      const row = byId.get(doc.id)
      sample.push({
        id: doc.id,
        differs: row ? compareProduct(doc, row, lengthsOf(doc.id), redirectsOf(doc.id), imageRows.filter((image) => image.productId === doc.id)) : ['lipsește'],
      })
    }
    checks.push({
      name: 'probă: produse comparate câmp cu câmp',
      ok: sample.every((entry) => entry.differs.length === 0),
      detail: sample.map((entry) => `${entry.id}: ${entry.differs.length ? `diferă (${entry.differs.join(', ')})` : 'ok'}`).join('; '),
    })
  }

  if (has('customers')) {
    const duplicated = await ctx.db
      .select({ customerId: customerEmails.customerId })
      .from(customerEmails)
      .groupBy(customerEmails.customerId, sql`lower(${customerEmails.email})`)
      .having(sql`count(*) > 1`)
    checks.push({ name: 'clienți fără emailuri dublate', ok: duplicated.length === 0, detail: `${duplicated.length} clienți cu emailuri dublate` })
  }

  // Secvențele: următorul id e peste cel mai mare (cu rezerva de 1000 la cereri și clienți).
  for (const entity of ['categories', 'brands', 'suppliers', 'products', 'customers', 'requests'] as const) {
    const table = SEQUENCE_OF[entity]
    if (!has(entity) || !table) continue
    const { next } = await nextSequenceValue(ctx.db, table)
    const highest = await maxId(ctx.db, table)
    checks.push({ name: `secvența ${table}`, ok: next > highest, detail: `următorul id ${next}, cel mai mare ${highest}` })
  }

  return { checks, sample }
}
