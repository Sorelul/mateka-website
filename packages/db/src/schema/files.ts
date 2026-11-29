/**
 * Toate fișierele păstrate în `STORAGE_DIR`: poze de produse (publice) și fișiere de la clienți
 * (private). Ce e legat de ce stă în tabelele de legătură (product_images, customer_files,
 * quote_request_files), nu aici.
 */
import { index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'

import { users } from './auth'
import { createdAt, idColumn } from './columns'
import type { FileLegacySource, FileVisibility } from './values'

export const files = pgTable(
  'files',
  {
    /** Id nou: cele trei colecții Payload aveau fiecare numerotarea ei. */
    id: idColumn(),
    visibility: text().$type<FileVisibility>().notNull(),
    /** Calea relativă la `STORAGE_DIR`, cu nume aleatoriu: „public/ab/abcd1234.webp”. */
    storageKey: text().notNull(),
    /** Numele cu care a venit fișierul; la descărcare îl primește înapoi. */
    originalName: text().notNull(),
    mimeType: text().notNull(),
    sizeBytes: integer().notNull(),
    /** Doar la imagini. */
    width: integer(),
    height: integer(),
    /** Ce se vede în imagine, pentru Google și cititoare de ecran. Doar la pozele publice. */
    alt: text(),
    /** Adresa originală a imaginilor importate, ca importul să nu le dubleze. */
    sourceUrl: text(),
    uploadedById: text().references(() => users.id, { onDelete: 'restrict' }),

    // Doar la fișierele copiate din Payload; goale la cele noi.
    /** Colecția Payload de unde vine. */
    legacySource: text().$type<FileLegacySource>(),
    /** Id-ul din colecția Payload: copierea se poate relua fără dubluri și leagă pozele de produse. */
    legacyId: integer(),
    /** Numele din Payload, pentru redirectul de la /api/media/file/<nume> la adresa nouă. */
    legacyFilename: text(),

    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('files_storage_key_unique').on(t.storageKey),
    index('files_source_url_idx').on(t.sourceUrl),
    uniqueIndex('files_legacy_id_unique').on(t.legacySource, t.legacyId),
    uniqueIndex('files_legacy_filename_unique').on(t.legacySource, t.legacyFilename),
  ],
)
