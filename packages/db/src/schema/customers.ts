/**
 * Clienții, cu telefoanele, emailurile, notele și fișierele lor.
 *
 * Același telefon = același client, dar ca regulă a aplicației, nu ca restricție în bază: un număr
 * normalizat e unic doar la același client. Motive: un telefon de birou poate fi la mai mulți
 * oameni, potrivirea de azi marchează „de verificat” când numărul apare la doi clienți, iar
 * copierea datelor de azi nu are voie să cadă pe o dublură. Indexul pe număr ține căutarea rapidă.
 * La unire, telefoanele pe care clientul păstrat le are deja se sar.
 *
 * Câte cereri are clientul și când a fost ultima nu se țin aici: se numără din cereri.
 */
import { sql } from 'drizzle-orm'
import { index, integer, pgTable, primaryKey, text, uniqueIndex } from 'drizzle-orm/pg-core'

import { users } from './auth'
import { createdAt, idColumn, timestamps, version } from './columns'
import { files } from './files'
import type { CustomerKind, CustomerSource } from './values'

export const customers = pgTable('customers', {
  id: idColumn(),
  name: text().notNull(),
  kind: text().$type<CustomerKind>().notNull().default('person'),
  company: text(),
  cui: text(),
  address: text(),
  /** Ce vrei să știi dintr-o privire: „client fidel”, „livrare doar dimineața”. */
  tags: text().array().notNull().default(sql`'{}'`),
  source: text().$type<CustomerSource>().notNull().default('manual'),
  /** Primul telefon, așa cum e scris, pentru listă. Îl ține la zi serviciul. */
  primaryPhone: text(),
  /** Nume, firmă, CUI, telefoane (scrise și normalizate), emailuri; fără diacritice. */
  searchText: text().notNull().default(''),
  version: version(),
  ...timestamps(),
})

export const customerPhones = pgTable(
  'customer_phones',
  {
    id: idColumn(),
    customerId: integer()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    /** Cum l-a scris omul: „0722 523 308”. */
    number: text().notNull(),
    /**
     * Doar cifre, cu prefixul țării: „40722523308” (+40 722 523 308, 0040…, 0722… dau același rezultat).
     * Gol pentru ce nu arată a telefon (un interior scurt): rămâne, dar nu recunoaște clientul.
     */
    normalized: text(),
  },
  (t) => [
    index('customer_phones_normalized_idx').on(t.normalized),
    uniqueIndex('customer_phones_customer_normalized_unique').on(t.customerId, t.normalized),
  ],
)

export const customerEmails = pgTable(
  'customer_emails',
  {
    id: idColumn(),
    customerId: integer()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    email: text().notNull(),
    /** Cu litere mici, fără spații; gol dacă nu arată a email. Unic doar la același client, ca telefonul: dublurile se sar. */
    normalized: text(),
  },
  (t) => [
    index('customer_emails_normalized_idx').on(t.normalized),
    uniqueIndex('customer_emails_customer_normalized_unique').on(t.customerId, t.normalized),
  ],
)

export const customerNotes = pgTable(
  'customer_notes',
  {
    id: idColumn(),
    customerId: integer()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    authorId: text().references(() => users.id, { onDelete: 'restrict' }),
    text: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('customer_notes_customer_id_idx').on(t.customerId, t.createdAt)],
)

/** Contracte, facturi, poze, schițe. Fișierele sunt private (le servește doar adminul). */
export const customerFiles = pgTable(
  'customer_files',
  {
    customerId: integer()
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    fileId: integer()
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    /** „Contract 2026”, „Factura 1043”. Gol = se arată numele fișierului. */
    title: text(),
    note: text(),
  },
  (t) => [
    primaryKey({ name: 'customer_files_pk', columns: [t.customerId, t.fileId] }),
    index('customer_files_file_id_idx').on(t.fileId),
  ],
)
