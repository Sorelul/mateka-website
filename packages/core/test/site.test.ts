/**
 * Citirile site-ului public (`src/site`): doar ce se vede pe site, prețul doar la „Preț afișat”,
 * datele de pe site fără câmpurile interne, pozele publice după id și după numele vechi din Payload.
 */
import { randomBytes } from 'node:crypto'

import type { Db } from '@mateka/db'
import {
  brands,
  categories,
  files,
  productImages,
  productLengths,
  products,
  productSlugRedirects,
  siteSettings,
} from '@mateka/db/schema'
import type { FileLegacySource, FileVisibility } from '@mateka/db/values'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  findProductRedirect,
  getSiteProduct,
  listHomeBrands,
  listProductRedirects,
  listSiteCategories,
  listSiteProducts,
} from '../src/site/catalog'
import { findLegacyMediaFileId, getPublicImageFile, withoutSizeSuffix } from '../src/site/files'
import { EMPTY_PUBLIC_SETTINGS, getPublicSiteSettings } from '../src/site/settings'
import { slugify } from '../src/search'
import { testDb, unique } from './helpers'
import { insertCategory } from './products-fixtures'

let db: Db

/** Prețul intern de la „Cere ofertă”: nu trebuie să apară nicăieri în ce citește site-ul. */
const INTERNAL_PRICE = 7_654_321

const hex = () => randomBytes(16).toString('hex')

const insertFile = async (
  options: {
    visibility?: FileVisibility
    mimeType?: string
    alt?: string | null
    legacySource?: FileLegacySource
    legacyFilename?: string
  } = {},
) => {
  const name = hex()
  const visibility = options.visibility ?? 'public'
  const [row] = await db
    .insert(files)
    .values({
      visibility,
      storageKey: `${visibility}/${name.slice(0, 2)}/${name}.webp`,
      originalName: 'poza.webp',
      mimeType: options.mimeType ?? 'image/webp',
      sizeBytes: 1234,
      width: 800,
      height: 600,
      alt: options.alt === undefined ? 'Poza de test' : options.alt,
      legacySource: options.legacySource ?? null,
      legacyId: options.legacySource ? Math.floor(Math.random() * 1_000_000_000) : null,
      legacyFilename: options.legacyFilename ?? null,
    })
    .returning({ id: files.id, storageKey: files.storageKey })
  return row!
}

type ProductInsert = typeof products.$inferInsert

const insertProduct = async (categoryId: number, overrides: Partial<ProductInsert> = {}) => {
  const title = overrides.title ?? unique('Produs site')
  const [row] = await db
    .insert(products)
    .values({
      title,
      slug: `${slugify(title)}-${hex().slice(0, 6)}`,
      categoryId,
      published: true,
      supplierCode: `COD-INTERN-${hex().slice(0, 4)}`,
      searchText: 'text intern de cautare',
      ...overrides,
    })
    .returning({ id: products.id, slug: products.slug })
  return row!
}

let categoryId: number
let parentId: number
let visible: { id: number; slug: string }
let quoteWithPrice: { id: number; slug: string }
let priced: { id: number; slug: string }
let pricedZero: { id: number; slug: string }
let lumber: { id: number; slug: string }
let hidden: { id: number; slug: string }
let archived: { id: number; slug: string }
let firstImage: { id: number }
let secondImage: { id: number }
let descriptionImage: { id: number }
let privateImage: { id: number }

beforeAll(async () => {
  db = testDb()
  const parent = await insertCategory(db, unique('Categorie părinte'))
  parentId = parent.id
  const category = await insertCategory(db, unique('Categorie site'), parentId)
  categoryId = category.id
  const [brand] = await db
    .insert(brands)
    .values({ name: unique('Marcă'), slug: `marca-${hex().slice(0, 8)}` })
    .returning({ id: brands.id })

  visible = await insertProduct(categoryId, {
    brandId: brand!.id,
    shortDescription: 'Text scurt',
    specs: [{ label: 'Culoare', value: 'Gri' }],
    priceUnit: 'palet',
    descriptionHtml: '<p>Bun</p><script>alert(1)</script>',
  })
  quoteWithPrice = await insertProduct(categoryId, {
    saleMode: 'quote',
    priceBani: INTERNAL_PRICE,
    priceNote: 'notă internă de preț',
    priceUnit: 'sac',
    availability: 'on_order',
  })
  priced = await insertProduct(categoryId, { saleMode: 'price', priceBani: 70_000, priceUnit: 'palet', priceNote: 'de la' })
  pricedZero = await insertProduct(categoryId, { saleMode: 'price', priceBani: 0, priceUnit: 'buc' })
  lumber = await insertProduct(categoryId, {
    kind: 'lumber',
    lumberType: 'scandura',
    thicknessCm: 2.5,
    widthCm: 15,
    saleMode: 'price',
    priceBani: 145_000,
    priceUnit: 'm3',
  })
  hidden = await insertProduct(categoryId, { published: false })
  archived = await insertProduct(categoryId, { archivedAt: new Date('2026-11-01T10:00:00Z') })

  await db.insert(productLengths).values([
    { productId: lumber.id, lengthM: 6, position: 2 },
    { productId: lumber.id, lengthM: 3, position: 0 },
    { productId: lumber.id, lengthM: 4.5, position: 1 },
  ])

  firstImage = await insertFile({ alt: '' })
  secondImage = await insertFile()
  descriptionImage = await insertFile()
  privateImage = await insertFile({ visibility: 'private', mimeType: 'application/pdf' })
  await db.insert(productImages).values([
    { productId: visible.id, fileId: secondImage.id, placement: 'gallery', position: 1 },
    { productId: visible.id, fileId: firstImage.id, placement: 'gallery', position: 0 },
    { productId: visible.id, fileId: descriptionImage.id, placement: 'description', position: 0 },
    { productId: visible.id, fileId: privateImage.id, placement: 'gallery', position: 2 },
  ])

  await db.insert(productSlugRedirects).values([
    { oldSlug: `vechi-${hex().slice(0, 8)}`, productId: visible.id },
    { oldSlug: `vechi-ascuns-${hex().slice(0, 8)}`, productId: hidden.id },
  ])
})

afterAll(async () => {
  await db.$client.end()
})

describe('produsele de pe site', () => {
  it('doar cele publicate și nescoase din vânzare', async () => {
    const ids = (await listSiteProducts(db)).map((product) => product.id)
    expect(ids).toEqual(expect.arrayContaining([visible.id, quoteWithPrice.id, priced.id, lumber.id]))
    expect(ids).not.toContain(hidden.id)
    expect(ids).not.toContain(archived.id)
    expect(await getSiteProduct(db, hidden.slug)).toBeNull()
    expect(await getSiteProduct(db, archived.slug)).toBeNull()
    expect(await getSiteProduct(db, 'nu-exista-deloc')).toBeNull()
  })

  it('prețul apare doar la „Preț afișat”; la „Cere ofertă” prețul intern nu se citește deloc', async () => {
    const list = await listSiteProducts(db)
    const byId = new Map(list.map((product) => [product.id, product]))
    expect(byId.get(quoteWithPrice.id)!.price).toBeNull()
    expect(byId.get(visible.id)!.price).toBeNull()
    expect(byId.get(priced.id)!.price).toEqual({ bani: 70_000, unit: 'palet', note: 'de la' })
    // Un preț 0 nu se arată.
    expect(byId.get(pricedZero.id)!.price).toBeNull()
    // Cheresteaua își alege prețul ca orice produs.
    expect(byId.get(lumber.id)!.price).toEqual({ bani: 145_000, unit: 'm3', note: null })

    const page = await getSiteProduct(db, quoteWithPrice.slug)
    expect(page!.price).toBeNull()
    for (const data of [list, page]) {
      const json = JSON.stringify(data)
      expect(json).not.toContain(String(INTERNAL_PRICE))
      expect(json).not.toContain('notă internă de preț')
    }
    // Unitatea în care se vinde rămâne (eticheta cantității).
    expect(page!.unit).toBe('sac')
  })

  it('fără câmpurile interne (furnizor, coduri, text de căutare)', async () => {
    const page = await getSiteProduct(db, visible.slug)
    const json = JSON.stringify([page, await listSiteProducts(db)])
    expect(json).not.toContain('COD-INTERN')
    expect(json).not.toContain('text intern de cautare')
    expect(Object.keys(page!)).not.toEqual(expect.arrayContaining(['supplierId']))
  })

  it('pagina produsului: marcă, descriere curățată, poze în ordine, doar cele publice', async () => {
    const page = await getSiteProduct(db, visible.slug)
    expect(page!.brand?.name).toMatch(/^Marcă/)
    expect(page!.brandName).toBe(page!.brand?.name)
    expect(page!.descriptionHtml).toBe('<p>Bun</p>')
    expect(page!.gallery.map((image) => image.id)).toEqual([firstImage.id, secondImage.id])
    expect(page!.descriptionImages.map((image) => image.id)).toEqual([descriptionImage.id])
    // `alt` gol vine null: site-ul pune titlul.
    expect(page!.gallery[0]).toEqual({ id: firstImage.id, alt: null, width: 800, height: 600 })
    expect(page!.image?.id).toBe(firstImage.id)
    expect(page!.specs).toEqual([{ label: 'Culoare', value: 'Gri' }])
    expect(page!.shortDescription).toBe('Text scurt')
    expect(typeof page!.updatedAt).toBe('string')

    const summary = (await listSiteProducts(db)).find((product) => product.id === visible.id)
    expect(summary!.image?.id).toBe(firstImage.id)
    expect(summary!.brandName).toBe(page!.brand?.name)
  })

  it('cheresteaua: dimensiunile și lungimile în ordinea din admin', async () => {
    const product = (await listSiteProducts(db)).find((item) => item.id === lumber.id)
    expect(product!.lumber).toEqual({ type: 'scandura', thicknessCm: 2.5, widthCm: 15, lengthsM: [3, 4.5, 6] })
    expect((await listSiteProducts(db)).find((item) => item.id === visible.id)!.lumber).toBeNull()
  })

  it('disponibilitatea și zilele vin așa cum sunt', async () => {
    const product = await getSiteProduct(db, quoteWithPrice.slug)
    expect(product!.availability).toBe('on_order')
    expect(product!.leadTimeDays).toBeNull()
  })

  it('adresele vechi trimit doar la produse care se văd', async () => {
    const redirects = await db.select().from(productSlugRedirects)
    const toVisible = redirects.find((row) => row.productId === visible.id)!
    const toHidden = redirects.find((row) => row.productId === hidden.id)!
    expect(await findProductRedirect(db, toVisible.oldSlug)).toBe(visible.slug)
    expect(await findProductRedirect(db, toHidden.oldSlug)).toBeNull()
    expect(await findProductRedirect(db, 'nu-exista')).toBeNull()

    const all = await listProductRedirects(db)
    expect(all).toContainEqual({ oldSlug: toVisible.oldSlug, slug: visible.slug })
    expect(all.map((row) => row.oldSlug)).not.toContain(toHidden.oldSlug)
  })
})

describe('categorii și mărci', () => {
  it('categoriile, cu părintele și poza', async () => {
    const image = await insertFile({ alt: 'Poza categoriei' })
    const withImage = await insertCategory(db, unique('Categorie cu poză'))
    await db.update(categories).set({ imageId: image.id, description: '  ' }).where(eq(categories.id, withImage.id))

    const list = await listSiteCategories(db)
    const child = list.find((category) => category.id === categoryId)!
    expect(child.parentId).toBe(parentId)
    const found = list.find((category) => category.id === withImage.id)!
    expect(found.image).toEqual({ id: image.id, alt: 'Poza categoriei', width: 800, height: 600 })
    expect(found.description).toBeNull()
    expect(typeof found.updatedAt).toBe('string')
  })

  it('pe prima pagină doar mărcile bifate', async () => {
    const [shown] = await db
      .insert(brands)
      .values({ name: unique('Marcă vizibilă'), slug: `v-${hex().slice(0, 8)}`, showOnHome: true })
      .returning({ id: brands.id })
    const [notShown] = await db
      .insert(brands)
      .values({ name: unique('Marcă ascunsă'), slug: `a-${hex().slice(0, 8)}`, showOnHome: false })
      .returning({ id: brands.id })
    const ids = (await listHomeBrands(db)).map((brand) => brand.id)
    expect(ids).toContain(shown!.id)
    expect(ids).not.toContain(notShown!.id)
  })
})

describe('datele de pe site', () => {
  it('fără rândul 1: totul gol', async () => {
    await db.delete(siteSettings)
    expect(await getPublicSiteSettings(db)).toEqual(EMPTY_PUBLIC_SETTINGS)
  })

  it('fără câmpurile interne; câmpurile goale devin null', async () => {
    await db.delete(siteSettings)
    await db.insert(siteSettings).values({
      id: 1,
      address: 'Str. Taberei 47',
      phones: [{ number: '0700 000 001' }, { number: '  ' }, { number: '0700 000 002', label: 'Depozit' }],
      email: '',
      openingHours: ['Luni–Vineri 08–17', '', 'Sâmbătă 08–13'],
      quoteNotificationEmails: ['intern@example.com'],
      sendClientConfirmation: false,
    })
    const settings = await getPublicSiteSettings(db)
    expect(Object.keys(settings).sort()).toEqual(Object.keys(EMPTY_PUBLIC_SETTINGS).sort())
    expect(JSON.stringify(settings)).not.toContain('intern@example.com')
    expect(settings.address).toBe('Str. Taberei 47')
    expect(settings.email).toBeNull()
    expect(settings.phones).toEqual([{ number: '0700 000 001' }, { number: '0700 000 002', label: 'Depozit' }])
    expect(settings.openingHours).toEqual(['Luni–Vineri 08–17', 'Sâmbătă 08–13'])
    await db.delete(siteSettings)
  })
})

describe('pozele publice', () => {
  it('după id: doar pozele publice', async () => {
    const image = await getPublicImageFile(db, String(firstImage.id))
    expect(image?.id).toBe(firstImage.id)
    expect(image?.mimeType).toBe('image/webp')
    expect(await getPublicImageFile(db, privateImage.id)).toBeNull()
    const privatePhoto = await insertFile({ visibility: 'private' })
    expect(await getPublicImageFile(db, privatePhoto.id)).toBeNull()
    // Marcat „public”, dar cu cheia sub `private/`: nu se servește.
    const [mislabelled] = await db
      .insert(files)
      .values({
        visibility: 'public',
        storageKey: `private/ab/${hex()}.webp`,
        originalName: 'poza.webp',
        mimeType: 'image/webp',
        sizeBytes: 10,
        legacySource: 'media',
        legacyId: Math.floor(Math.random() * 1_000_000_000),
        legacyFilename: `gresit-${hex().slice(0, 8)}.webp`,
      })
      .returning({ id: files.id, legacyFilename: files.legacyFilename })
    expect(await getPublicImageFile(db, mislabelled!.id)).toBeNull()
    expect(await findLegacyMediaFileId(db, mislabelled!.legacyFilename!)).toBeNull()
    for (const bad of ['abc', '-1', '0', '1.5', '99999999999', '../etc/passwd', null]) {
      expect(await getPublicImageFile(db, bad)).toBeNull()
    }
  })

  it('după numele vechi din Payload, cu sau fără mărime', async () => {
    const tag = hex().slice(0, 8)
    const plain = await insertFile({ legacySource: 'media', legacyFilename: `pavaj-${tag}.webp` })
    // Un nume vechi care conține chiar „-300x211”: numele exact câștigă.
    const sized = await insertFile({ legacySource: 'media', legacyFilename: `bordura-${tag}-300x211-1.webp` })
    const attachment = await insertFile({
      visibility: 'private',
      legacySource: 'quote-attachments',
      legacyFilename: `lista-${tag}.webp`,
    })

    expect(await findLegacyMediaFileId(db, `pavaj-${tag}.webp`)).toBe(plain.id)
    expect(await findLegacyMediaFileId(db, `pavaj-${tag}-300x200.webp`)).toBe(plain.id)
    expect(await findLegacyMediaFileId(db, `bordura-${tag}-300x211-1.webp`)).toBe(sized.id)
    expect(await findLegacyMediaFileId(db, `lista-${tag}.webp`)).toBeNull()
    expect(attachment.id).toBeGreaterThan(0)
    expect(await findLegacyMediaFileId(db, 'nu-exista.webp')).toBeNull()
    expect(await findLegacyMediaFileId(db, '')).toBeNull()
    expect(await findLegacyMediaFileId(db, '../public/x.webp')).toBeNull()
  })

  it('numele cu mărime', () => {
    expect(withoutSizeSuffix('poza-300x200.webp')).toBe('poza.webp')
    expect(withoutSizeSuffix('DSC0640-1-1024x768.jpg')).toBe('DSC0640-1.jpg')
    expect(withoutSizeSuffix('poza.webp')).toBeNull()
    expect(withoutSizeSuffix('bordura-300x211-1.webp')).toBeNull()
  })
})
