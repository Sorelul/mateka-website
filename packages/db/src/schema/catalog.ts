/**
 * Catalogul: categorii, mărci, furnizori, produse, lungimile de cherestea, adresele vechi și pozele.
 * Fără ciorne și versiuni: produsul are un singur rând, iar `published` e comutatorul „Se vede pe site”.
 * Ce s-a schimbat și cine a schimbat stă în `audit_log`.
 *
 * În CHECK-uri numele coloanelor sunt scrise de mână (snake_case): `casing` nu se aplică în SQL scris direct.
 */
import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

import { bani, centimeters, createdAt, idColumn, meters, moment, timestamps, version } from './columns'
import { files } from './files'
import type {
  Availability,
  LockableField,
  LumberType,
  PriceUnit,
  ProductImagePlacement,
  ProductKind,
  ProductSpec,
  SaleMode,
  SupplierImportSource,
} from './values'

export const categories = pgTable(
  'categories',
  {
    id: idColumn(),
    title: text().notNull(),
    /** Partea din adresă: /catalog/cherestea/dulap. */
    slug: text().notNull(),
    /** Categoria de deasupra; goală = categorie principală. Nu se poate șterge cât are subcategorii. */
    parentId: integer().references((): AnyPgColumn => categories.id, { onDelete: 'restrict' }),
    /** Numerele mici apar primele. */
    sortOrder: integer().notNull().default(0),
    description: text(),
    imageId: integer().references(() => files.id, { onDelete: 'set null' }),
    metaTitle: text(),
    metaDescription: text(),
    version: version(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('categories_slug_unique').on(t.slug), index('categories_parent_id_idx').on(t.parentId)],
)

export const brands = pgTable(
  'brands',
  {
    id: idColumn(),
    name: text().notNull(),
    slug: text().notNull(),
    logoId: integer().references(() => files.id, { onDelete: 'set null' }),
    website: text(),
    description: text(),
    showOnHome: boolean().notNull().default(true),
    sortOrder: integer().notNull().default(0),
    version: version(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('brands_slug_unique').on(t.slug)],
)

/** De la cine vin produsele (sursa importurilor). Nu apare pe site. */
export const suppliers = pgTable(
  'suppliers',
  {
    id: idColumn(),
    name: text().notNull(),
    slug: text().notNull(),
    website: text(),
    importSource: text().$type<SupplierImportSource>().notNull().default('none'),
    /** Persoana de contact, telefon, email: text liber. */
    contact: text(),
    notes: text(),
    /**
     * Numele normalizat (normalizeSearch: fără diacritice, litere mici, spații strânse). Indexul unic
     * oprește doi furnizori cu același nume chiar dacă doi colegi îi adaugă în aceeași clipă.
     */
    nameKey: text().notNull(),
    /** Text pentru căutarea din admin, fără diacritice (normalizeSearch): nume, site, contact. */
    searchText: text().notNull().default(''),
    version: version(),
    ...timestamps(),
  },
  (t) => [uniqueIndex('suppliers_slug_unique').on(t.slug), uniqueIndex('suppliers_name_key_unique').on(t.nameKey)],
)

export const products = pgTable(
  'products',
  {
    id: idColumn(),
    title: text().notNull(),
    /** Adresa: /produs/<slug>. Adresele vechi sunt în `product_slug_redirects`. */
    slug: text().notNull(),
    kind: text().$type<ProductKind>().notNull().default('product'),
    /** Poate lipsi la un produs ascuns; fără categorie nu se poate publica. */
    categoryId: integer().references(() => categories.id, { onDelete: 'restrict' }),
    brandId: integer().references(() => brands.id, { onDelete: 'set null' }),

    // Descriere
    /** Textul scurt de sub nume, fără formatare. */
    shortDescription: text(),
    /** HTML curățat de editor (îngroșat, cursiv, h3, listă, link, tabel). */
    descriptionHtml: text(),
    specs: jsonb().$type<ProductSpec[]>().notNull().default([]),

    // Cherestea (doar la kind = 'lumber'); lungimile sunt în `product_lengths`.
    lumberType: text().$type<LumberType>(),
    thicknessCm: centimeters(),
    widthCm: centimeters(),
    /** Esența lemnului, opțional. */
    species: text(),

    // Preț: se alege la fiecare produs, inclusiv la cherestea (prețul afișat sau „Cere ofertă”).
    saleMode: text().$type<SaleMode>().notNull().default('quote'),
    /** Cu TVA, pe `priceUnit`. Gol = fără preț. */
    priceBani: bani(),
    /** Pe ce e prețul. Gol = site-ul nu arată unitatea. */
    priceUnit: text().$type<PriceUnit>(),
    /** De exemplu „de la”. */
    priceNote: text(),

    // Disponibilitate
    availability: text().$type<Availability>().notNull().default('in_stock'),
    /** „Îl aducem în N zile”, doar la availability = 'on_order'. */
    leadTimeDays: integer(),

    // Furnizor și importuri
    supplierId: integer().references(() => suppliers.id, { onDelete: 'set null' }),
    /** Codul produsului la furnizor; unic la același furnizor. */
    supplierCode: text(),
    /** Codul nostru intern (apare și în datele structurate pentru Google). */
    sku: text(),
    lockedFields: text().array().$type<LockableField[]>().notNull().default(sql`'{}'`),

    // Google
    metaTitle: text(),
    metaDescription: text(),

    /** „Se vede pe site”. Un produs nou nu apare până nu e pornit. */
    published: boolean().notNull().default(false),
    /** Scos din vânzare: nu mai apare nicăieri, dar rămâne pentru cererile vechi și stoc. */
    archivedAt: moment(),
    /** Text pentru căutarea din admin, fără diacritice (normalizeSearch): nume, categorie, marcă, coduri, dimensiuni. */
    searchText: text().notNull().default(''),
    version: version(),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex('products_slug_unique').on(t.slug),
    index('products_category_id_idx').on(t.categoryId),
    index('products_brand_id_idx').on(t.brandId),
    // Mai multe produse fără furnizor sau fără cod sunt permise (NULL-urile nu se ciocnesc).
    uniqueIndex('products_supplier_code_unique').on(t.supplierId, t.supplierCode),
    check('products_price_bani_check', sql`price_bani >= 0`),
    check('products_lead_time_days_check', sql`lead_time_days >= 1`),
    check('products_thickness_cm_check', sql`thickness_cm > 0`),
    check('products_width_cm_check', sql`width_cm > 0`),
    // Site-ul pune fiecare produs publicat într-o categorie.
    check('products_published_category_check', sql`NOT published OR category_id IS NOT NULL`),
  ],
)

/**
 * Lungimile de cherestea pe care le aveți (3, 4, 5, 6 m), câte un rând: au id stabil, ca stocul
 * de mai târziu să se lege de (produs, lungime). Cererile își copiază lungimea aleasă, fără cheie aici.
 */
export const productLengths = pgTable(
  'product_lengths',
  {
    id: idColumn(),
    productId: integer()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    lengthM: meters().notNull(),
    position: integer().notNull().default(0),
    /**
     * Scoasă de la produs, dar păstrată pentru mișcările de stoc vechi. Nu mai apare pe site, în cereri
     * sau la produs; adăugată din nou (aceeași lungime), rândul revine.
     */
    archivedAt: moment(),
  },
  (t) => [
    uniqueIndex('product_lengths_product_length_unique').on(t.productId, t.lengthM),
    // Pentru cheile din stoc pe (lungime, produs): lungimea aleasă trebuie să fie a produsului.
    uniqueIndex('product_lengths_id_product_unique').on(t.id, t.productId),
    check('product_lengths_length_m_check', sql`length_m > 0`),
  ],
)

/**
 * Adrese vechi de produs (/produs/<oldSlug>) care trimit la produsul de acum. Serviciul verifică
 * să nu fie egală cu un `products.slug` de acum (altfel două pagini ar avea aceeași adresă) și
 * adaugă singur slug-ul vechi aici când se schimbă slug-ul unui produs.
 */
export const productSlugRedirects = pgTable(
  'product_slug_redirects',
  {
    oldSlug: text().primaryKey(),
    productId: integer()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [index('product_slug_redirects_product_id_idx').on(t.productId)],
)

/**
 * Pozele unui produs, în ordine. Același fișier poate apărea la mai multe produse
 * (azi 24 de poze sunt folosite de mai multe produse), deci legătura e separată de fișier.
 */
export const productImages = pgTable(
  'product_images',
  {
    productId: integer()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    fileId: integer()
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    placement: text().$type<ProductImagePlacement>().notNull().default('gallery'),
    /** 0 = prima; în galerie, prima apare în catalog. */
    position: integer().notNull().default(0),
  },
  (t) => [
    primaryKey({ name: 'product_images_pk', columns: [t.productId, t.placement, t.fileId] }),
    index('product_images_file_id_idx').on(t.fileId),
  ],
)
