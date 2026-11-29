/**
 * Citirea din Payload, doar prin API-ul local, doar cu `find`/`findGlobal`/`count` (depth 0, fără
 * drepturi). Baza Payload e oricum deschisă doar pentru citire (copy-to-new-db.ts).
 */
import path from 'node:path'

import type { Payload } from 'payload'

import type {
  Brand,
  Category,
  Customer,
  CustomerFile,
  Media,
  Product,
  QuoteAttachment,
  QuoteRequest,
  SiteSetting,
  Supplier,
  User,
} from '../../payload-types'
import { relId } from './mapping'

export type UploadCollection = 'media' | 'quote-attachments' | 'customer-files'

export type UploadDoc = Media | QuoteAttachment | CustomerFile

export type SourceData = {
  users: User[]
  media: Media[]
  quoteAttachments: QuoteAttachment[]
  customerFiles: CustomerFile[]
  categories: Category[]
  brands: Brand[]
  suppliers: Supplier[]
  products: Product[]
  customers: Customer[]
  requests: QuoteRequest[]
  settings: SiteSetting
  /** Folderul de pe disc al fiecărei colecții cu fișiere. */
  uploadDirs: Record<UploadCollection, string>
  /** Produsele care au o ciornă mai nouă decât varianta publicată (se copiază varianta publicată). */
  productsWithNewerDraft: number[]
}

const all = async <T>(payload: Payload, collection: Parameters<Payload['find']>[0]['collection'], extra: object = {}): Promise<T[]> => {
  const result = await payload.find({
    collection,
    depth: 0,
    pagination: false,
    overrideAccess: true,
    sort: 'id',
    ...extra,
  })
  return result.docs as T[]
}

/** Folderul unei colecții cu fișiere: `upload.staticDir`, relativ la folderul din care rulează (apps/site). */
const uploadDir = (payload: Payload, collection: UploadCollection): string => {
  const upload = payload.collections[collection].config.upload
  const staticDir = (typeof upload === 'object' && upload.staticDir) || collection
  return path.resolve(process.cwd(), staticDir)
}

export const readSource = async (payload: Payload): Promise<SourceData> => {
  const [users, media, quoteAttachments, customerFiles, categories, brands, suppliers, products, customers, requests] =
    await Promise.all([
      all<User>(payload, 'users'),
      all<Media>(payload, 'media'),
      all<QuoteAttachment>(payload, 'quote-attachments'),
      all<CustomerFile>(payload, 'customer-files'),
      all<Category>(payload, 'categories'),
      all<Brand>(payload, 'brands'),
      all<Supplier>(payload, 'suppliers'),
      // Varianta din tabelul principal: cea publicată (sau ciorna, la un produs nepublicat niciodată).
      all<Product>(payload, 'products', { draft: false }),
      // Fără numărarea cererilor la fiecare client (afterRead) și fără lista lor (join).
      all<Customer>(payload, 'customers', { joins: false, context: { skipCustomerStats: true } }),
      all<QuoteRequest>(payload, 'quote-requests'),
    ])
  const settings = (await payload.findGlobal({ slug: 'site-settings', depth: 0, overrideAccess: true })) as SiteSetting

  // Ultima versiune a fiecărui produs: dacă e o ciornă peste o variantă publicată, ciorna nu se copiază.
  const drafts = await payload.findVersions({
    collection: 'products',
    where: { and: [{ latest: { equals: true } }, { 'version._status': { equals: 'draft' } }] },
    depth: 0,
    pagination: false,
    overrideAccess: true,
  })
  const publishedIds = new Set(products.filter((product) => product._status === 'published').map((product) => product.id))
  const productsWithNewerDraft = drafts.docs
    .map((version) => relId(version.parent))
    .filter((id): id is number => typeof id === 'number' && publishedIds.has(id))

  return {
    users,
    media,
    quoteAttachments,
    customerFiles,
    categories,
    brands,
    suppliers,
    products,
    customers,
    requests,
    settings,
    uploadDirs: {
      media: uploadDir(payload, 'media'),
      'quote-attachments': uploadDir(payload, 'quote-attachments'),
      'customer-files': uploadDir(payload, 'customer-files'),
    },
    productsWithNewerDraft,
  }
}
