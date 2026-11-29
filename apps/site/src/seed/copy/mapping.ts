/**
 * Ce devine fiecare document Payload în baza nouă (docs/admin-nou/schema.md, „Din Payload în baza nouă”).
 * Funcții pure: fără Payload, fără bază de date, fără disc. Legăturile spre fișiere rămân pe id-ul
 * vechi (`mediaId`, `legacyId`); le traduce în `files.id` cel care scrie (write.ts).
 */
import { cleanPermissions, permissionsForRole, roleForPermissions } from '@mateka/core/permissions'
import { displayWebsite } from '@mateka/core/forms/suppliers'
import { normalizeEmail, normalizePhone, normalizeSearch, slugify, buildSearchText } from '@mateka/core/search'
import { customerSearchText } from '@mateka/core/services/customers-common'
import { productSearchText } from '@mateka/core/services/products-shared'
import type {
  brands,
  categories,
  customers,
  products,
  quoteOfferSends,
  quoteRequestItems,
  quoteRequests,
  siteSettings,
  suppliers,
  users,
} from '@mateka/db/schema'
import type {
  DeliveryMode,
  OfferChannel,
  OfferSendContent,
  PriceUnit,
  ProductImagePlacement,
  QuoteRequestSource,
  QuoteStage,
  UserPermissions,
} from '@mateka/db/values'

import type {
  Brand,
  Category,
  Customer,
  CustomerFile,
  Product,
  QuoteRequest,
  SiteSetting,
  Supplier,
  User,
} from '../../payload-types'
import { lexicalHasText, lexicalToHtml, type InternalPaths } from './lexical'
import type { Report } from './problems'
import { requestSearchText } from './search-text'

// ——— Bucăți comune ———

/**
 * Un rând copiat: cu id-ul din Payload (Drizzle îl scoate din tipul de inserare, fiind generat de
 * Postgres; copierea îl scrie cu `overridingSystemValue()`) și cu momentele din Payload, obligatorii.
 */
export type Copied<Row, Id = number> = Row & { id: Id; createdAt: Date; updatedAt: Date }

/** Id-ul unei legături Payload: la depth 0 e număr, uneori documentul întreg. */
export const relId = (value: unknown): number | null => {
  if (typeof value === 'number') return value
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'number') return (value as { id: number }).id
  return null
}

export const relIds = (values: unknown): number[] =>
  Array.isArray(values) ? values.map(relId).filter((id): id is number => id !== null) : []

/** Lei → bani, rotunjit la ban (1,005 lei → 101 bani; `toFixed` scapă de erorile de virgulă mobilă). */
export const toBani = (lei: number | null | undefined): number | null =>
  lei === null || lei === undefined || !Number.isFinite(lei) ? null : Math.round(Number((lei * 100).toFixed(4)))

const text = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim()
  return trimmed ? trimmed : null
}

const date = (value: string | null | undefined): Date | null => (value ? new Date(value) : null)

/** Un număr care trebuie să fie > 0 (CHECK în bază); 0 sau negativ devine gol. */
const positive = (value: number | null | undefined, report: Report, label: string): number | null => {
  if (value === null || value === undefined) return null
  if (value > 0) return value
  report('warning', `${label} ${value} nu e > 0: rămâne gol`)
  return null
}

/** Id-ul text, determinist, al unui cont copiat: o nouă rulare dă același rând. */
export const legacyUserId = (payloadId: number): string => `payload-${payloadId}`

// ——— Conturi ———

export type UserRow = Copied<typeof users.$inferInsert, string>

export const mapUser = (user: User): UserRow => {
  const email = user.email.trim().toLowerCase()
  const manual = cleanPermissions(user.permissions as unknown as UserPermissions)
  const role = roleForPermissions(Boolean(user.isAdmin), manual)
  const preset = permissionsForRole(role, manual)
  return {
    id: legacyUserId(user.id),
    name: text(user.name) ?? email.split('@')[0]!,
    email,
    emailVerified: true,
    image: null,
    isAdmin: preset.isAdmin,
    active: user.active !== false,
    role: preset.role,
    permissions: preset.permissions,
    lastSeenAt: null,
    version: 1,
    createdAt: new Date(user.createdAt),
    updatedAt: new Date(user.updatedAt),
  }
}

// ——— Categorii, mărci, furnizori ———

export type CategoryRow = Copied<typeof categories.$inferInsert>

export const mapCategory = (category: Category, report: Report): { row: CategoryRow; imageMediaId: number | null } => {
  const slug = text(category.slug) ?? slugify(category.title)
  if (!text(category.slug)) report('warning', 'categoria nu avea slug: făcut din nume')
  return {
    row: {
      id: category.id,
      title: category.title,
      slug,
      parentId: relId(category.parent),
      sortOrder: category.order ?? 0,
      description: text(category.description),
      imageId: null,
      metaTitle: text(category.seo?.metaTitle),
      metaDescription: text(category.seo?.metaDescription),
      version: 1,
      createdAt: new Date(category.createdAt),
      updatedAt: new Date(category.updatedAt),
    },
    imageMediaId: relId(category.image),
  }
}

export type BrandRow = Copied<typeof brands.$inferInsert>

export const mapBrand = (brand: Brand, report: Report): { row: BrandRow; logoMediaId: number | null } => {
  if (!text(brand.slug)) report('warning', 'marca nu avea slug: făcut din nume')
  return {
    row: {
      id: brand.id,
      name: brand.name,
      slug: text(brand.slug) ?? slugify(brand.name),
      logoId: null,
      website: text(brand.website),
      description: text(brand.description),
      showOnHome: brand.showOnHome ?? true,
      sortOrder: brand.order ?? 0,
      version: 1,
      createdAt: new Date(brand.createdAt),
      updatedAt: new Date(brand.updatedAt),
    },
    logoMediaId: relId(brand.logo),
  }
}

export type SupplierRow = Copied<typeof suppliers.$inferInsert>

export const mapSupplier = (supplier: Supplier, report: Report): SupplierRow => {
  if (!text(supplier.slug)) report('warning', 'furnizorul nu avea slug: făcut din nume')
  return {
    id: supplier.id,
    name: supplier.name,
    slug: text(supplier.slug) ?? slugify(supplier.name),
    website: text(supplier.website),
    importSource: supplier.importSource ?? 'none',
    contact: text(supplier.contact),
    notes: text(supplier.notes),
    nameKey: normalizeSearch(supplier.name),
    searchText: buildSearchText(supplier.name, displayWebsite(supplier.website ?? ''), supplier.contact),
    version: 1,
    createdAt: new Date(supplier.createdAt),
    updatedAt: new Date(supplier.updatedAt),
  }
}

// ——— Produse ———

export type ProductRow = Copied<typeof products.$inferInsert>

export type MappedProduct = {
  row: ProductRow
  /** Lungimile de cherestea, în ordine, fără dubluri (rotunjite la cm). */
  lengths: number[]
  /** Adresele vechi (/produs/<slug>), fără dubluri și fără slug-ul de acum. */
  legacySlugs: string[]
  images: { mediaId: number; placement: ProductImagePlacement; position: number }[]
  /** Payload avea text în descriere (HTML-ul copiat trebuie să nu fie gol). */
  hadDescription: boolean
}

export type ProductLookups = {
  /** Numele categoriei și al celei de deasupra (pentru textul de căutare, ca în admin). */
  categoryNames: (id: number) => { category: string | null; parentCategory: string | null }
  brandName: (id: number) => string | null
  paths: InternalPaths
}

const SALE_MODES = { quote: 'quote', price: 'price', online: 'price' } as const

/** Pozele, fără același fișier de două ori în același loc (cheia e produs + loc + fișier). */
const imageLinks = (ids: number[], placement: ProductImagePlacement) => {
  const seen = new Set<number>()
  return ids
    .filter((id) => !seen.has(id) && Boolean(seen.add(id)))
    .map((mediaId, position) => ({ mediaId, placement, position }))
}

export const mapProduct = (product: Product, lookups: ProductLookups, report: Report): MappedProduct => {
  const slug = text(product.slug) ?? slugify(product.title)
  if (!text(product.slug)) report('warning', 'produsul nu avea slug: făcut din nume')

  const isLumber = product.kind === 'lumber'
  const lumber = isLumber ? product.lumber : undefined
  const thicknessCm = positive(lumber?.thicknessCm, report, 'grosimea')
  const widthCm = positive(lumber?.widthCm, report, 'lățimea')

  const lengths: number[] = []
  for (const raw of isLumber ? (product.lumber?.lengthsM ?? []) : []) {
    const length = Math.round(raw * 100) / 100
    if (!(length > 0)) report('warning', `lungimea ${raw} nu e > 0: sărită`)
    else if (lengths.includes(length)) report('warning', `lungimea ${length} m apare de două ori: păstrată o dată`)
    else lengths.push(length)
  }

  const legacySlugs = [...new Set((product.legacySlugs ?? []).map((old) => old.trim()).filter(Boolean))].filter(
    (old) => old !== slug,
  )

  let leadTimeDays = product.leadTimeDays ?? null
  if (leadTimeDays !== null && leadTimeDays < 1) {
    report('warning', `termenul de ${leadTimeDays} zile nu e ≥ 1: rămâne gol`)
    leadTimeDays = null
  }

  const description = lexicalToHtml(product.description, lookups.paths)
  for (const note of description.notes) report('warning', `descriere: ${note}`)

  const categoryId = relId(product.category)
  const brandId = relId(product.brand)
  const supplierCode = text(product.supplierSku)
  const sku = text(product.sku)
  const price = product.price ?? null
  if (price !== null && price < 0) report('warning', 'prețul e negativ: rămâne gol')

  return {
    row: {
      id: product.id,
      title: product.title,
      slug,
      kind: isLumber ? 'lumber' : 'product',
      categoryId,
      brandId,
      shortDescription: text(product.shortDescription),
      descriptionHtml: description.html || null,
      specs: (product.specs ?? []).map((spec) => ({ label: spec.label, value: spec.value })),
      lumberType: lumber?.lumberType ?? null,
      thicknessCm,
      widthCm,
      species: text(lumber?.species),
      saleMode: SALE_MODES[product.saleMode] ?? 'quote',
      priceBani: price !== null && price >= 0 ? toBani(price) : null,
      priceUnit: product.priceUnit ?? null,
      priceNote: text(product.priceNote),
      availability: product.availability,
      leadTimeDays,
      supplierId: relId(product.supplier),
      supplierCode,
      sku,
      lockedFields: product.lockedFields ?? [],
      metaTitle: text(product.seo?.metaTitle),
      metaDescription: text(product.seo?.metaDescription),
      published: product._status === 'published',
      archivedAt: null,
      // Aceeași funcție ca serviciul de produse din admin, ca rândul copiat să se caute la fel.
      searchText: productSearchText(
        {
          title: product.title,
          kind: isLumber ? 'lumber' : 'product',
          sku,
          supplierCode,
          lumberType: lumber?.lumberType ?? null,
          thicknessCm,
          widthCm,
          species: text(lumber?.species),
          lengthsM: lengths,
        },
        {
          ...(categoryId === null ? {} : lookups.categoryNames(categoryId)),
          brand: brandId === null ? null : lookups.brandName(brandId),
        },
      ),
      version: 1,
      createdAt: new Date(product.createdAt),
      updatedAt: new Date(product.updatedAt),
    },
    lengths,
    legacySlugs,
    images: [
      ...imageLinks(relIds(product.images), 'gallery'),
      ...imageLinks(relIds(product.descriptionImages), 'description'),
    ],
    hadDescription: lexicalHasText(product.description),
  }
}

// ——— Clienți ———

export type CustomerRow = Copied<typeof customers.$inferInsert>

export type MappedCustomer = {
  row: CustomerRow
  phones: { number: string; normalized: string | null; position: number }[]
  emails: { email: string; normalized: string | null; position: number }[]
  notes: { text: string; authorPayloadId: number | null; createdAt: Date }[]
  files: { legacyId: number; title: string | null; note: string | null }[]
}

export const mapCustomer = (
  customer: Customer,
  fileMeta: ReadonlyMap<number, Pick<CustomerFile, 'title' | 'note' | 'filename'>>,
  report: Report,
): MappedCustomer => {
  const phones: MappedCustomer['phones'] = []
  const seenPhones = new Set<string>()
  for (const phone of customer.phones ?? []) {
    const number = phone.number.trim()
    if (!number) continue
    const normalized = normalizePhone(number)
    const key = normalized ?? `raw:${number}`
    if (seenPhones.has(key)) {
      report('warning', 'telefon dublat la același client: păstrat o dată')
      continue
    }
    seenPhones.add(key)
    phones.push({ number, normalized, position: phones.length })
  }

  const emails: MappedCustomer['emails'] = []
  const seenEmails = new Set<string>()
  for (const entry of customer.emails ?? []) {
    const email = entry.email.trim()
    if (!email) continue
    const normalized = normalizeEmail(email)
    const key = normalized ?? `raw:${email}`
    if (seenEmails.has(key)) {
      report('warning', 'email dublat la același client: păstrat o dată')
      continue
    }
    seenEmails.add(key)
    emails.push({ email, normalized, position: emails.length })
  }

  const notes = (customer.notes ?? [])
    .filter((note) => text(note.text))
    .map((note) => ({
      text: note.text,
      authorPayloadId: relId(note.author),
      createdAt: new Date(note.writtenAt ?? customer.createdAt),
    }))

  const files: MappedCustomer['files'] = []
  for (const legacyId of [...new Set(relIds(customer.files))]) {
    const meta = fileMeta.get(legacyId)
    if (!meta) {
      report('error', `fișierul de client ${legacyId} nu există în Payload: legătura se sare`)
      continue
    }
    // Payload pune numele fișierului ca titlu când titlul e gol; în baza nouă, gol = se arată numele fișierului.
    const title = text(meta.title)
    files.push({ legacyId, title: title && title !== meta.filename ? title : null, note: text(meta.note) })
  }

  return {
    row: {
      id: customer.id,
      name: customer.name,
      kind: customer.kind,
      company: text(customer.company),
      cui: text(customer.cui),
      address: text(customer.address),
      tags: (customer.tags ?? []).map((tag) => tag.trim()).filter(Boolean),
      source: customer.source ?? 'manual',
      primaryPhone: phones[0]?.number ?? text(customer.primaryPhone),
      // Aceeași funcție ca serviciul de clienți din admin.
      searchText: customerSearchText({ name: customer.name, company: text(customer.company), cui: text(customer.cui) }, phones, emails),
      version: 1,
      createdAt: new Date(customer.createdAt),
      updatedAt: new Date(customer.updatedAt),
    },
    phones,
    emails,
    notes,
    files,
  }
}

// ——— Cereri ———

/** „Unde am rămas”: valorile Payload → pașii de pe ecran. */
export const STAGE_BY_STATUS: Record<QuoteRequest['status'], QuoteStage> = {
  new: 'sunat',
  in_progress: 'oferta',
  quoted: 'asteapta',
  won: 'castigata',
  lost: 'pierduta',
}

export const mapStage = (status: string): QuoteStage | null =>
  (STAGE_BY_STATUS as Record<string, QuoteStage | undefined>)[status] ?? null

/** Începutul pus de formularul site-ului (HELP_REQUEST_PREFIX din apps/site/src/lib/quote-emails.ts). */
export const HELP_PREFIX = 'Vrea ajutor cu lista.'
const PROJECT_LABEL = 'Ce construiește:'
/** Rândul pus de formular când clientul a confirmat lista mică (apps/site/src/app/(frontend)/oferta/actions.ts). */
export const SMALL_ORDER_LINE = 'A confirmat în formular că vrea doar atât.'

export type ParsedMessage = {
  message: string | null
  needsHelp: boolean
  projectNote: string | null
  smallOrderConfirmed: boolean
}

/**
 * Formularul site-ului pune în fața mesajului, separat de el printr-un rând gol, fie „Vrea ajutor
 * cu lista. Ce construiește: …”, fie „A confirmat în formular că vrea doar atât.” (niciodată
 * amândouă). Le mută în câmpurile lor și le scoate din mesaj. Textul despre lucrare se oprește la
 * primul rând gol: dacă omul a pus el un rând gol în descriere, restul ajunge în mesaj (nu se pierde).
 */
export const parseRequestMessage = (raw: string | null | undefined): ParsedMessage => {
  const value = (raw ?? '').replace(/\r\n/g, '\n')
  if (value.startsWith(HELP_PREFIX)) {
    let rest = value.slice(HELP_PREFIX.length).replace(/^[ \t]+/, '')
    if (rest.startsWith(PROJECT_LABEL)) rest = rest.slice(PROJECT_LABEL.length)
    const split = rest.indexOf('\n\n')
    const project = (split === -1 ? rest : rest.slice(0, split)).trim()
    const message = split === -1 ? '' : rest.slice(split + 2).trim()
    return { message: message || null, needsHelp: true, projectNote: project || null, smallOrderConfirmed: false }
  }
  if (value.startsWith(SMALL_ORDER_LINE)) {
    const message = value.slice(SMALL_ORDER_LINE.length).trim()
    return { message: message || null, needsHelp: false, projectNote: null, smallOrderConfirmed: true }
  }
  return { message: value.trim() || null, needsHelp: false, projectNote: null, smallOrderConfirmed: false }
}

export type RequestRow = Copied<typeof quoteRequests.$inferInsert>
export type RequestItemRow = Omit<typeof quoteRequestItems.$inferInsert, 'requestId'>
export type OfferSendRow = Omit<typeof quoteOfferSends.$inferInsert, 'requestId'>

export type MappedRequest = {
  row: RequestRow
  items: RequestItemRow[]
  offerSend: OfferSendRow | null
  note: { text: string; createdAt: Date } | null
  attachments: number[]
}

export type RequestLookups = {
  /** Produsul din Payload (null dacă nu mai există). */
  product: (id: number) => { title: string; priceUnit: PriceUnit | null } | null
}

const sourceOf = (source: QuoteRequest['source']): QuoteRequestSource | null => {
  const entries = (['page', 'referrer', 'utmSource', 'utmMedium', 'utmCampaign'] as const)
    .map((key) => [key, text(source?.[key])] as const)
    .filter(([, value]) => value !== null)
  return entries.length > 0 ? (Object.fromEntries(entries) as QuoteRequestSource) : null
}

export const mapRequest = (request: QuoteRequest, lookups: RequestLookups, report: Report): MappedRequest => {
  const stage = mapStage(request.status)
  if (!stage) report('warning', `starea „${request.status}” necunoscută: pusă „De sunat”`)
  const offer = request.offer ?? {}
  const sentAt = date(offer.sentAt)
  const finalStage = stage ?? 'sunat'
  const email = text(request.email)?.toLowerCase() ?? null
  const phoneNormalized = normalizePhone(request.phone)
  const parsed = parseRequestMessage(request.message)

  const items: RequestItemRow[] = []
  for (const [index, item] of (request.items ?? []).entries()) {
    const itemReport: Report = (level, reason) => report(level, `rândul ${index + 1}: ${reason}`)
    if (!(item.quantity > 0)) {
      itemReport('error', `cantitatea ${item.quantity} nu e > 0: rândul se sare`)
      continue
    }
    const kind = item.kind ?? 'lumber'
    let productId = relId(item.product)
    const product = productId === null ? null : lookups.product(productId)
    if (productId !== null && !product) {
      itemReport('warning', `produsul ${productId} nu mai există: rândul rămâne fără produs`)
      productId = null
    }
    const volume = item.volumeM3 ?? null
    items.push({
      position: items.length,
      kind,
      productId,
      label: text(item.label) ?? product?.title ?? 'Rând fără descriere',
      thicknessCm: positive(item.thicknessCm, itemReport, 'grosimea'),
      widthCm: positive(item.widthCm, itemReport, 'lățimea'),
      lengthM: positive(item.lengthM, itemReport, 'lungimea'),
      quantity: item.quantity,
      unit: kind === 'product' ? (product?.priceUnit ?? null) : null,
      volumeM3: volume !== null && volume >= 0 ? volume : null,
      unitPriceBani: toBani(item.unitPrice),
      priceBasis: item.priceBasis ?? 'm3',
      lineTotalBani: toBani(item.lineTotal),
      addedById: null,
    })
  }

  let offerValidDays = offer.validDays ?? 7
  if (offerValidDays < 1) {
    report('warning', `oferta valabilă ${offerValidDays} zile: pusă 7`)
    offerValidDays = 7
  }
  const offerDeliveryCostBani = toBani(offer.deliveryCost)
  const offerTotalBani = toBani(offer.total)
  const delivery: DeliveryMode = request.delivery

  let offerSend: OfferSendRow | null = null
  let sentVia: OfferChannel | null = offer.sentVia ?? null
  if (sentAt) {
    if (!sentVia) {
      sentVia = email ? 'email' : 'whatsapp'
      report('warning', `oferta trimisă fără canal: pus „${sentVia}”`)
    }
    let totalBani = offerTotalBani
    if (totalBani === null) {
      totalBani = items.reduce((sum, item) => sum + (item.lineTotalBani ?? 0), 0) + (offerDeliveryCostBani ?? 0)
      report('warning', 'oferta trimisă fără total: refăcut din rânduri și transport')
    }
    const content: OfferSendContent = {
      items: items.map((item) => ({
        kind: item.kind,
        label: item.label,
        quantity: item.quantity,
        unit: item.unit ?? null,
        lengthM: item.lengthM ?? null,
        volumeM3: item.volumeM3 ?? null,
        priceBasis: item.priceBasis ?? 'm3',
        unitPriceBani: item.unitPriceBani ?? 0,
        lineTotalBani: item.lineTotalBani ?? 0,
      })),
      delivery,
      address: text(request.address),
      deliveryCostBani: offerDeliveryCostBani ?? 0,
      note: text(offer.note),
      validDays: offerValidDays,
    }
    offerSend = {
      sentAt,
      sentVia,
      sentById: null,
      recipient: sentVia === 'email' ? (email ?? request.phone) : request.phone,
      totalBani,
      validUntil: date(offer.validUntil),
      content,
    }
  }

  const updatedAt = new Date(request.updatedAt)
  return {
    row: {
      id: request.id,
      stage: finalStage,
      stageChangedAt: finalStage === 'asteapta' && sentAt ? sentAt : updatedAt,
      lostReason: null,
      lostNote: null,
      origin: request.consentAt ? 'site' : 'telefon',
      createdById: null,
      name: request.name,
      phone: request.phone,
      phoneNormalized,
      email,
      delivery,
      address: text(request.address),
      message: parsed.message,
      needsHelp: parsed.needsHelp,
      projectNote: parsed.projectNote,
      smallOrderConfirmed: parsed.smallOrderConfirmed,
      customerId: relId(request.customer),
      customerReview: text(request.customerReview),
      totalPieces: Math.max(0, Math.round(request.totalPieces ?? 0)),
      totalVolumeM3: Math.max(0, request.totalVolumeM3 ?? 0),
      offerDeliveryCostBani,
      offerValidDays,
      offerTotalBani,
      offerNote: text(offer.note),
      offerSentAt: sentAt,
      offerSentVia: sentAt ? sentVia : (offer.sentVia ?? null),
      offerValidUntil: date(offer.validUntil),
      offerSentById: null,
      consentAt: date(request.consentAt),
      source: sourceOf(request.source),
      ipHash: text(request.source?.ipHash),
      searchText: requestSearchText({
        name: request.name,
        phone: request.phone,
        phoneNormalized,
        email,
        itemLabels: items.map((item) => item.label),
      }),
      version: 1,
      createdAt: new Date(request.createdAt),
      updatedAt,
    },
    items,
    offerSend,
    note: text(request.internalNotes) ? { text: request.internalNotes!.trim(), createdAt: updatedAt } : null,
    attachments: [...new Set(relIds(request.attachments))],
  }
}

// ——— Datele de pe site ———

export type SiteSettingsRow = typeof siteSettings.$inferInsert & { updatedAt: Date }

export const mapSiteSettings = (settings: SiteSetting): SiteSettingsRow => ({
  id: 1,
  address: text(settings.address),
  phones: (settings.phones ?? [])
    .filter((phone) => text(phone.number))
    .map((phone) => (text(phone.label) ? { number: phone.number.trim(), label: text(phone.label)! } : { number: phone.number.trim() })),
  whatsapp: text(settings.whatsapp),
  email: text(settings.email),
  openingHours: (settings.openingHours ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean),
  mapsUrl: text(settings.mapsUrl),
  wazeUrl: text(settings.wazeUrl),
  facebookUrl: text(settings.facebookUrl),
  instagramUrl: text(settings.instagramUrl),
  responseTime: text(settings.responseTime),
  onOrderLeadTime: text(settings.onOrderLeadTime),
  deliveryInfo: text(settings.deliveryInfo),
  quoteNotificationEmails: (settings.quoteNotificationEmails ?? [])
    .map((entry) => text(entry.email))
    .filter((email): email is string => email !== null),
  sendClientConfirmation: settings.sendClientConfirmation ?? true,
  updatedAt: settings.updatedAt ? new Date(settings.updatedAt) : new Date(),
  updatedById: null,
  version: 1,
})

/** Adresa unei categorii pe site: /catalog/părinte/copil (ca în apps/site/src/lib/catalog.ts). */
export const categoryPath = (category: Category, byId: ReadonlyMap<number, Category>): string => {
  const parentId = relId(category.parent)
  const parent = parentId === null ? undefined : byId.get(parentId)
  return parent ? `/catalog/${parent.slug}/${category.slug}` : `/catalog/${category.slug}`
}
