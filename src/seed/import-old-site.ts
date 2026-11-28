/**
 * Importă produsele de pe site-ul vechi (WooCommerce, API-ul public „Store”) în Payload.
 * Cheresteaua nu se importă aici (vine din seed, grupată pe secțiuni); de la ea se preiau doar
 * adresele vechi, ca să redirecționeze spre produsele noi.
 *
 *   npm run import:old-site                         importă tot
 *   IMPORT_DRY_RUN=1 npm run import:old-site        doar afișează titlurile vechi → noi
 *   IMPORT_ONLY=slug-1,slug-2 npm run import:old-site   doar câteva produse (pilot)
 *   IMPORT_SKIP_IMAGES=1 npm run import:old-site    fără imagini
 *   IMPORT_UPDATE=1 npm run import:old-site         rescrie și produsele care există deja
 *
 * Se poate rula de mai multe ori. Produsele care există deja (după slug) se sar, ca să nu se piardă
 * ce s-a modificat în admin (preț, texte, poze); cu IMPORT_UPDATE=1 se rescriu, fără modul de vânzare
 * și preț. Imaginile nu se dublează (se recunosc după adresa sursă).
 */
import path from 'path'

import { convertHTMLToLexical, editorConfigFactory } from '@payloadcms/richtext-lexical'
import { JSDOM } from 'jsdom'
import { getPayload } from 'payload'
import sharp from 'sharp'

import { productDescriptionFeatures } from '../fields/richText'
import { formatSection, LUMBER_TYPES, type LumberType } from '../lib/lumber'
import { slugify } from '../lib/slugify'
import config from '../payload.config'

const OLD_SITE = 'https://matekaprodistribution.ro'
const LUMBER_CATEGORY = 23
const OTHER_CATEGORIES = [45, 44, 41] // materiale de construcții, finisaje, lemne de foc
const MAX_IMAGE_SIDE = 1600
const IMAGE_CONCURRENCY = 4

type StoreImage = { src: string; alt: string }
type StoreProduct = {
  id: number
  name: string
  slug: string
  description: string
  short_description: string
  images: StoreImage[]
  categories: { id: number; slug: string }[]
  is_in_stock: boolean
  prices: { price: string; currency_minor_unit: number }
}

const dryRun = Boolean(process.env.IMPORT_DRY_RUN)
const skipImages = Boolean(process.env.IMPORT_SKIP_IMAGES)
const updateExisting = Boolean(process.env.IMPORT_UPDATE)
const only = process.env.IMPORT_ONLY?.split(',').map((slug) => slug.trim()).filter(Boolean)

// ---------- Text ----------

const decodeEntities = (value: string): string => JSDOM.fragment(`<span>${value}</span>`).textContent ?? value

/** Ş/ţ cu sedilă → ș/ț cu virgulă (forma corectă în română). */
const fixRomanianLetters = (value: string): string =>
  value.replace(/Ş/g, 'Ș').replace(/ş/g, 'ș').replace(/Ţ/g, 'Ț').replace(/ţ/g, 'ț')

const ACRONYMS = new Set(['BL', 'BCA', 'BDZ', 'BDZN', 'BDZR'])
const BRANDS_UPPER = new Set(['TRUST', 'TOP'])
const CONNECTORS = new Set(['de', 'și', 'si', 'cu', 'din', 'la', 'pe', 'sau', 'tip'])
const TITLE_CASE_CATEGORIES = new Set(['sisteme-de-pavaj-si-borduri', 'bca'])

const isAllCaps = (value: string) => value === value.toLocaleUpperCase('ro-RO') && /\p{L}/u.test(value)

const capitalize = (word: string) =>
  word
    .split('’')
    .map((part, index) => (index > 0 && part.toLocaleLowerCase('ro-RO') === 'n' ? 'n' : part.charAt(0).toLocaleUpperCase('ro-RO') + part.slice(1)))
    .join('’')

/**
 * Numele scrise numai cu majuscule („RIGOLĂ ACOSTAMENT”) devin „Rigolă acostament”.
 * Codurile (BL 101, PL555, BDZT1), mărcile scrise cu majuscule (TOP, TRUST) și literele singure
 * (CADRU TIP P) rămân cum sunt. Pavajele, BCA-ul și Bostik primesc majusculă la fiecare cuvânt.
 */
const normalizeTitle = (raw: string, leafCategory: string): string => {
  const decoded = fixRomanianLetters(decodeEntities(raw)).replace(/’N’\s+/g, '’N’').replace(/\s+/g, ' ').trim()
  if (!isAllCaps(decoded)) return decoded
  const isBostik = decoded.startsWith('BOSTIK')
  const titleCase = isBostik || TITLE_CASE_CATEGORIES.has(leafCategory)
  return decoded
    .split(' ')
    .map((token, index) => {
      const bare = token.replace(/[^\p{L}\p{N}]/gu, '')
      if (/\d/.test(bare) || bare.length === 1 || ACRONYMS.has(bare) || BRANDS_UPPER.has(bare)) return token
      const lower = token.toLocaleLowerCase('ro-RO')
      if (index === 0) return capitalize(lower)
      if (lower === 'si') return 'și'
      if (CONNECTORS.has(lower)) return lower
      return titleCase ? capitalize(lower) : lower
    })
    .join(' ')
}

const htmlToText = (html: string): string => {
  const dom = new JSDOM(`<body>${html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|li|div|h\d)>/gi, '\n')}</body>`)
  return (dom.window.document.body.textContent ?? '')
    .replace(/ /g, ' ')
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
}

/** Curăță HTML-ul din Elementor/WooCommerce: scoate imaginile (le întoarce separat), clasele și paragrafele goale. */
const cleanDescription = (html: string): { html: string; imageSources: string[] } => {
  const { document } = new JSDOM(`<body>${html}</body>`).window
  const imageSources = [...document.querySelectorAll('img')]
    .map((img) => img.getAttribute('src'))
    .filter((src): src is string => Boolean(src))
  document.querySelectorAll('img').forEach((img) => img.remove())
  document.querySelectorAll('[class], [style], [id]').forEach((element) => {
    element.removeAttribute('class')
    element.removeAttribute('style')
    element.removeAttribute('id')
  })
  // Titlul produsului e H1 și secțiunile paginii sunt H2: titlurile din descriere coboară un nivel.
  document.querySelectorAll('h2, h3, h4, h5, h6').forEach((heading) => {
    const level = Math.min(6, Number(heading.tagName.slice(1)) + 1)
    const replacement = document.createElement(`h${level}`)
    replacement.innerHTML = heading.innerHTML
    heading.replaceWith(replacement)
  })
  document.querySelectorAll('p, div, span, h3, h4, h5, h6').forEach((element) => {
    const hasContent = (element.textContent ?? '').replace(/ /g, '').trim().length > 0
    if (!hasContent && !element.querySelector('table, ul, ol')) element.remove()
  })
  return { html: document.body.innerHTML.trim(), imageSources }
}

// ---------- Rețea ----------

const fetchCategoryProducts = async (categoryId: number): Promise<StoreProduct[]> => {
  const products: StoreProduct[] = []
  for (let page = 1; ; page += 1) {
    const response = await fetch(`${OLD_SITE}/wp-json/wc/store/v1/products?category=${categoryId}&per_page=100&page=${page}`)
    if (!response.ok) throw new Error(`Store API ${categoryId}/${page}: ${response.status}`)
    const batch = (await response.json()) as StoreProduct[]
    products.push(...batch)
    if (batch.length < 100) return products
  }
}

const runPool = async <T>(items: T[], limit: number, worker: (item: T) => Promise<void>) => {
  const queue = [...items]
  await Promise.all(
    Array.from({ length: Math.min(limit, queue.length) }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) await worker(item)
    }),
  )
}

// ---------- Start ----------

const payload = await getPayload({ config })

const otherProducts = [
  ...new Map((await Promise.all(OTHER_CATEGORIES.map(fetchCategoryProducts))).flat().map((p) => [p.id, p])).values(),
].filter((product) => !only || only.includes(product.slug))
const lumberProducts = await fetchCategoryProducts(LUMBER_CATEGORY)

const { docs: categories } = await payload.find({ collection: 'categories', limit: 200, depth: 0, pagination: false })
const categoryBySlug = new Map(categories.map((category) => [category.slug, category]))
const leafCategoryOf = (product: StoreProduct) => {
  const known = product.categories.map((c) => categoryBySlug.get(c.slug)).filter((c) => c !== undefined)
  return known.find((category) => category.parent) ?? known[0]
}

// Verificări înainte de a scrie ceva.
const problems: string[] = []
for (const product of otherProducts) {
  if (slugify(product.slug) !== product.slug) problems.push(`slug schimbat de hook: ${product.slug} → ${slugify(product.slug)}`)
  if (!leafCategoryOf(product)) problems.push(`fără categorie cunoscută: ${product.slug}`)
}
if (problems.length) {
  payload.logger.error(problems.join('\n'))
  process.exit(1)
}

if (dryRun) {
  for (const product of otherProducts) {
    const leaf = leafCategoryOf(product)
    payload.logger.info(`${leaf?.slug} | ${product.name} → ${normalizeTitle(product.name, leaf?.slug ?? '')}`)
  }
  payload.logger.info(`${otherProducts.length} produse (dry run, nimic scris)`)
  process.exit(0)
}

const { docs: brands } = await payload.find({ collection: 'brands', limit: 100, depth: 0, pagination: false })
const bostik = brands.find((brand) => brand.slug === 'bostik')

const mediaBySource = new Map<string, number>()
const importImage = async (source: string, alt: string): Promise<number | null> => {
  const cached = mediaBySource.get(source)
  if (cached) return cached
  const existing = await payload.find({ collection: 'media', where: { sourceUrl: { equals: source } }, limit: 1, depth: 0 })
  if (existing.docs[0]) {
    mediaBySource.set(source, existing.docs[0].id)
    return existing.docs[0].id
  }
  try {
    const response = await fetch(source)
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const original = Buffer.from(await response.arrayBuffer())
    const data = await sharp(original)
      .rotate()
      .resize({ width: MAX_IMAGE_SIDE, height: MAX_IMAGE_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer()
    const name = `${path.basename(new URL(source).pathname).replace(/\.[^.]+$/, '')}.webp`
    const doc = await payload.create({
      collection: 'media',
      data: { alt, sourceUrl: source },
      file: { data, mimetype: 'image/webp', name, size: data.length },
    })
    mediaBySource.set(source, doc.id)
    return doc.id
  } catch (error) {
    payload.logger.warn(`Imagine sărită (${source}): ${(error as Error).message}`)
    return null
  }
}

const importImages = async (sources: string[], alt: string): Promise<number[]> => {
  if (skipImages) return []
  const unique = [...new Set(sources)]
  const ids = new Map<string, number>()
  await runPool(unique, IMAGE_CONCURRENCY, async (source) => {
    const id = await importImage(source, alt)
    if (id) ids.set(source, id)
  })
  return unique.map((source) => ids.get(source)).filter((id): id is number => id !== undefined)
}

const editorConfig = await editorConfigFactory.fromFeatures({ config: payload.config, features: productDescriptionFeatures })

let created = 0
let updated = 0
let skipped = 0
for (const product of otherProducts) {
  const leaf = leafCategoryOf(product)!
  const title = normalizeTitle(product.name, leaf.slug ?? '')
  const existing = await payload.find({ collection: 'products', where: { slug: { equals: product.slug } }, limit: 1, depth: 0, draft: true })
  if (existing.docs[0] && !updateExisting) {
    skipped += 1
    continue
  }
  const { html, imageSources } = cleanDescription(product.description)
  const [images, descriptionImages] = await Promise.all([
    importImages(product.images.map((image) => image.src), title),
    importImages(imageSources, title),
  ])
  const data = {
    title,
    slug: product.slug,
    kind: 'standard' as const,
    category: leaf.id,
    brand: bostik && /bostik/i.test(product.name) ? bostik.id : undefined,
    images,
    descriptionImages,
    shortDescription: htmlToText(product.short_description) || undefined,
    description: html ? convertHTMLToLexical({ editorConfig, html, JSDOM }) : undefined,
    // Fără saleMode/preț aici: produsele noi primesc „doar la cerere” la creare, cele existente le păstrează.
    availability: product.is_in_stock ? ('in_stock' as const) : ('on_request' as const),
    _status: 'published' as const,
  }
  if (existing.docs[0]) {
    await payload.update({ collection: 'products', id: existing.docs[0].id, data })
    updated += 1
  } else {
    await payload.create({ collection: 'products', data: { ...data, saleMode: 'quote' } })
    created += 1
  }
  payload.logger.info(`✓ ${title} (${images.length} imagini, ${descriptionImages.length} sub descriere)`)
  const price = Number(product.prices.price) / 10 ** product.prices.currency_minor_unit
  if (price > 0) payload.logger.warn(`  avea preț pe site-ul vechi: ${price} lei (importat „doar la cerere”, unitatea e necunoscută)`)
}
payload.logger.info(`Produse: ${created} create, ${updated} actualizate, ${skipped} existente sărite`)

// Cheresteaua veche (un produs per dimensiune+lungime) → adresele vechi pe produsele grupate.
if (!only) {
  const typeByLabel = new Map(LUMBER_TYPES.map(({ label, value }) => [label.toLocaleLowerCase('ro-RO'), value]))
  const legacyByNewSlug = new Map<string, string[]>()
  const imageByNewSlug = new Map<string, string>()
  const unmatched: string[] = []
  for (const product of lumberProducts) {
    const name = decodeEntities(product.name)
    const type = typeByLabel.get(name.split(' ')[0].toLocaleLowerCase('ro-RO')) as LumberType | undefined
    const full = name.match(/([\d.,]+)\s*CM\s*x\s*([\d.,]+)\s*CM\s*x\s*([\d.,]+)\s*M/i)
    // „Scândură 2.5CM x 4M” (fără lățime în nume) era de 15 cm, conform atributelor.
    const short = name.match(/([\d.,]+)\s*CM\s*x\s*([\d.,]+)\s*M$/i)
    const dims = full
      ? [Number(full[1].replace(',', '.')), Number(full[2].replace(',', '.'))]
      : short
        ? [Number(short[1].replace(',', '.')), 15]
        : null
    if (!type || !dims) {
      unmatched.push(product.slug)
      continue
    }
    const [thickness, width] = dims.sort((a, b) => a - b)
    const label = LUMBER_TYPES.find((t) => t.value === type)!.label
    const newSlug = slugify(`${label} ${formatSection(thickness, width)}`)
    legacyByNewSlug.set(newSlug, [...(legacyByNewSlug.get(newSlug) ?? []), product.slug])
    const image = product.images[0]?.src
    if (image && !imageByNewSlug.has(newSlug)) imageByNewSlug.set(newSlug, image)
  }
  let mapped = 0
  for (const [newSlug, legacySlugs] of legacyByNewSlug) {
    const target = await payload.find({ collection: 'products', where: { slug: { equals: newSlug } }, limit: 1, depth: 0 })
    const doc = target.docs[0]
    if (!doc) {
      unmatched.push(...legacySlugs.map((slug) => `${slug} (lipsește ${newSlug})`))
      continue
    }
    // Poza de pe produsul vechi, doar dacă produsul nou nu are deja imagini puse de mână.
    const source = imageByNewSlug.get(newSlug)
    const imageId = !doc.images?.length && source ? await importImage(source, doc.title) : null
    await payload.update({
      collection: 'products',
      id: doc.id,
      data: imageId ? { legacySlugs, images: [imageId] } : { legacySlugs },
    })
    mapped += legacySlugs.length
  }
  payload.logger.info(`Cherestea: ${mapped} din ${lumberProducts.length} adrese vechi legate de produsele noi`)
  if (unmatched.length) payload.logger.warn(`Fără corespondent: ${unmatched.join(', ')}`)
}

process.exit(0)
