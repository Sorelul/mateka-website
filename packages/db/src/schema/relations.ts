/**
 * Legăturile pentru `db.query` (with: { … }). Toate într-un singur fișier, ca fișierele cu tabele
 * să se importe într-o singură direcție. Când două tabele sunt legate prin mai multe chei, legătura
 * are `relationName`.
 */
import { relations } from 'drizzle-orm'

import { auditLog } from './audit'
import { accounts, sessions, users } from './auth'
import {
  brands,
  categories,
  productImages,
  productLengths,
  products,
  productSlugRedirects,
  suppliers,
} from './catalog'
import { customerEmails, customerFiles, customerNotes, customerPhones, customers } from './customers'
import { files } from './files'
import { quoteOfferSends, quoteRequestFiles, quoteRequestItems, quoteRequestNotes, quoteRequests } from './requests'
import { siteSettings } from './settings'
import { stockMinimums, stockMovements } from './stock'
import { vehicleDocuments, vehicles } from './fleet'

// ——— Conturi (cheile `sessions`, `accounts`, `user` sunt cele pe care le caută Better Auth la join-uri) ———

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  accounts: many(accounts),
}))

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, { fields: [sessions.userId], references: [users.id] }),
}))

export const accountsRelations = relations(accounts, ({ one }) => ({
  user: one(users, { fields: [accounts.userId], references: [users.id] }),
}))

// ——— Fișiere ———

export const filesRelations = relations(files, ({ one }) => ({
  uploadedBy: one(users, { fields: [files.uploadedById], references: [users.id] }),
}))

// ——— Catalog ———

export const categoriesRelations = relations(categories, ({ one, many }) => ({
  parent: one(categories, {
    fields: [categories.parentId],
    references: [categories.id],
    relationName: 'category_parent',
  }),
  children: many(categories, { relationName: 'category_parent' }),
  image: one(files, { fields: [categories.imageId], references: [files.id] }),
  products: many(products),
}))

export const brandsRelations = relations(brands, ({ one, many }) => ({
  logo: one(files, { fields: [brands.logoId], references: [files.id] }),
  products: many(products),
}))

export const suppliersRelations = relations(suppliers, ({ many }) => ({
  products: many(products),
}))

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, { fields: [products.categoryId], references: [categories.id] }),
  brand: one(brands, { fields: [products.brandId], references: [brands.id] }),
  supplier: one(suppliers, { fields: [products.supplierId], references: [suppliers.id] }),
  images: many(productImages),
  lengths: many(productLengths),
  slugRedirects: many(productSlugRedirects),
  requestItems: many(quoteRequestItems),
}))

export const productLengthsRelations = relations(productLengths, ({ one }) => ({
  product: one(products, { fields: [productLengths.productId], references: [products.id] }),
}))

export const productSlugRedirectsRelations = relations(productSlugRedirects, ({ one }) => ({
  product: one(products, { fields: [productSlugRedirects.productId], references: [products.id] }),
}))

export const productImagesRelations = relations(productImages, ({ one }) => ({
  product: one(products, { fields: [productImages.productId], references: [products.id] }),
  file: one(files, { fields: [productImages.fileId], references: [files.id] }),
}))

// ——— Clienți ———

export const customersRelations = relations(customers, ({ many }) => ({
  phones: many(customerPhones),
  emails: many(customerEmails),
  notes: many(customerNotes),
  files: many(customerFiles),
  requests: many(quoteRequests),
}))

export const customerPhonesRelations = relations(customerPhones, ({ one }) => ({
  customer: one(customers, { fields: [customerPhones.customerId], references: [customers.id] }),
}))

export const customerEmailsRelations = relations(customerEmails, ({ one }) => ({
  customer: one(customers, { fields: [customerEmails.customerId], references: [customers.id] }),
}))

export const customerNotesRelations = relations(customerNotes, ({ one }) => ({
  customer: one(customers, { fields: [customerNotes.customerId], references: [customers.id] }),
  author: one(users, { fields: [customerNotes.authorId], references: [users.id] }),
}))

export const customerFilesRelations = relations(customerFiles, ({ one }) => ({
  customer: one(customers, { fields: [customerFiles.customerId], references: [customers.id] }),
  file: one(files, { fields: [customerFiles.fileId], references: [files.id] }),
}))

// ——— Cereri ———

export const quoteRequestsRelations = relations(quoteRequests, ({ one, many }) => ({
  customer: one(customers, { fields: [quoteRequests.customerId], references: [customers.id] }),
  createdBy: one(users, {
    fields: [quoteRequests.createdById],
    references: [users.id],
    relationName: 'quote_request_created_by',
  }),
  offerSentBy: one(users, {
    fields: [quoteRequests.offerSentById],
    references: [users.id],
    relationName: 'quote_request_offer_sent_by',
  }),
  items: many(quoteRequestItems),
  offerSends: many(quoteOfferSends),
  notes: many(quoteRequestNotes),
  files: many(quoteRequestFiles),
}))

export const quoteOfferSendsRelations = relations(quoteOfferSends, ({ one }) => ({
  request: one(quoteRequests, { fields: [quoteOfferSends.requestId], references: [quoteRequests.id] }),
  sentBy: one(users, { fields: [quoteOfferSends.sentById], references: [users.id] }),
}))

export const quoteRequestItemsRelations = relations(quoteRequestItems, ({ one }) => ({
  request: one(quoteRequests, { fields: [quoteRequestItems.requestId], references: [quoteRequests.id] }),
  product: one(products, { fields: [quoteRequestItems.productId], references: [products.id] }),
  addedBy: one(users, { fields: [quoteRequestItems.addedById], references: [users.id] }),
}))

export const quoteRequestNotesRelations = relations(quoteRequestNotes, ({ one }) => ({
  request: one(quoteRequests, { fields: [quoteRequestNotes.requestId], references: [quoteRequests.id] }),
  author: one(users, { fields: [quoteRequestNotes.authorId], references: [users.id] }),
}))

export const quoteRequestFilesRelations = relations(quoteRequestFiles, ({ one }) => ({
  request: one(quoteRequests, { fields: [quoteRequestFiles.requestId], references: [quoteRequests.id] }),
  file: one(files, { fields: [quoteRequestFiles.fileId], references: [files.id] }),
}))

// ——— Restul ———

export const siteSettingsRelations = relations(siteSettings, ({ one }) => ({
  updatedBy: one(users, { fields: [siteSettings.updatedById], references: [users.id] }),
}))

export const auditLogRelations = relations(auditLog, ({ one }) => ({
  actor: one(users, { fields: [auditLog.actorId], references: [users.id] }),
}))

// ——— Stoc și mașini ———

export const stockMovementsRelations = relations(stockMovements, ({ one }) => ({
  product: one(products, { fields: [stockMovements.productId], references: [products.id] }),
  length: one(productLengths, { fields: [stockMovements.productLengthId], references: [productLengths.id] }),
  request: one(quoteRequests, { fields: [stockMovements.requestId], references: [quoteRequests.id] }),
  supplier: one(suppliers, { fields: [stockMovements.supplierId], references: [suppliers.id] }),
  createdBy: one(users, { fields: [stockMovements.createdById], references: [users.id] }),
}))

export const stockMinimumsRelations = relations(stockMinimums, ({ one }) => ({
  product: one(products, { fields: [stockMinimums.productId], references: [products.id] }),
  length: one(productLengths, { fields: [stockMinimums.productLengthId], references: [productLengths.id] }),
}))

export const vehiclesRelations = relations(vehicles, ({ many }) => ({
  documents: many(vehicleDocuments),
}))

export const vehicleDocumentsRelations = relations(vehicleDocuments, ({ one }) => ({
  vehicle: one(vehicles, { fields: [vehicleDocuments.vehicleId], references: [vehicles.id] }),
  createdBy: one(users, { fields: [vehicleDocuments.createdById], references: [users.id] }),
}))
