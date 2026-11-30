/**
 * Stocul: mișcările (intrări, ieșiri, inventar, anulări) și stocul minim. Stocul de acum e suma
 * mișcărilor pe (produs, lungime). Mișcările nu se schimbă și nu se șterg: o greșeală se întoarce
 * cu o anulare, iar o numărătoare scrie diferența față de ce scria. (Doar `requestId` și `supplierId`
 * se golesc singure, dacă cererea sau furnizorul se șterg.)
 *
 * Cheresteaua se ține pe lungimi, în bucăți (`productLengthId` obligatoriu); restul produselor fără
 * lungime, în unitatea produsului (`products.priceUnit`, altfel bucăți). Serviciul de stoc ține regula,
 * cu rândul produsului blocat (`FOR UPDATE`), iar serviciul de produse nu lasă schimbate felul
 * produsului sau unitatea cât timp are mișcări.
 *
 * În CHECK-uri și în indexurile cu expresii numele coloanelor sunt scrise de mână (snake_case).
 */
import { sql } from 'drizzle-orm'
import {
  type AnyPgColumn,
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core'

import { users } from './auth'
import { productLengths, products, suppliers } from './catalog'
import { createdAt, idColumn, quantity, updatedAt, version } from './columns'
import { quoteRequests } from './requests'
import type { StockMovementKind } from './values'

export const stockMovements = pgTable(
  'stock_movements',
  {
    id: idColumn(),
    /** Un produs cu mișcări nu se poate șterge (doar scoate din vânzare). */
    productId: integer()
      .notNull()
      .references(() => products.id, { onDelete: 'restrict' }),
    /** Doar la cherestea. O lungime cu mișcări nu se poate scoate de la produs. */
    productLengthId: integer(),
    kind: text().$type<StockMovementKind>().notNull(),
    /** Cu semn: + intră, − iese. În bucăți la cherestea, în unitatea produsului la rest. */
    quantity: quantity().notNull(),
    /** Doar la inventar: cât s-a numărat (stocul de după). */
    countedQuantity: quantity(),
    /** Doar la anulare: mișcarea întoarsă. O mișcare se anulează o singură dată. */
    reversesId: integer().references((): AnyPgColumn => stockMovements.id, { onDelete: 'restrict' }),
    /** Ieșirea pentru o cerere (marfa vândută), opțional. */
    requestId: integer().references(() => quoteRequests.id, { onDelete: 'set null' }),
    /** De la cine a venit marfa, la intrare, opțional. */
    supplierId: integer().references(() => suppliers.id, { onDelete: 'set null' }),
    /** Numărul avizului sau al facturii. */
    reference: text(),
    note: text(),
    /**
     * Același număr pe toate mișcările trimise odată dintr-un formular (generat în browser). O
     * reîncercare după o eroare de rețea, cu același număr, nu mai scrie nimic a doua oară.
     */
    submissionId: text(),
    createdById: text()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    createdAt: createdAt(),
  },
  (t) => [
    // Lungimea trebuie să fie a aceluiași produs (cheie pe amândouă; fără lungime nu se verifică).
    foreignKey({
      name: 'stock_movements_product_length_fk',
      columns: [t.productLengthId, t.productId],
      foreignColumns: [productLengths.id, productLengths.productId],
    }).onDelete('restrict'),
    // Stocul pe (produs, lungime) și mișcările unei lungimi, în ordinea scrierii (după id: `now()` e
    // ora începutului tranzacției, deci două mișcări pot avea aceeași oră).
    index('stock_movements_product_length_idx').on(t.productId, t.productLengthId, t.id),
    // Mișcările unui produs, pe toate lungimile.
    index('stock_movements_product_id_idx').on(t.productId, t.id),
    index('stock_movements_created_at_idx').on(t.createdAt),
    index('stock_movements_request_id_idx').on(t.requestId),
    index('stock_movements_supplier_id_idx').on(t.supplierId),
    index('stock_movements_created_by_id_idx').on(t.createdById),
    index('stock_movements_submission_id_idx').on(t.submissionId),
    uniqueIndex('stock_movements_reverses_id_unique').on(t.reversesId),
    check(
      'stock_movements_kind_quantity_check',
      sql`(kind = 'intrare' AND quantity > 0)
        OR (kind = 'iesire' AND quantity < 0)
        OR (kind = 'inventar' AND counted_quantity IS NOT NULL)
        OR (kind = 'anulare' AND quantity <> 0)`,
    ),
    check('stock_movements_reverses_check', sql`(kind = 'anulare') = (reverses_id IS NOT NULL)`),
    check(
      'stock_movements_counted_check',
      sql`counted_quantity IS NULL OR (kind = 'inventar' AND counted_quantity >= 0)`,
    ),
  ],
)

/**
 * Sub cât nu trebuie să scadă stocul (alertă pe Acasă). Câte un rând pe (produs, lungime); la
 * produsele fără lungime, `productLengthId` e gol.
 */
export const stockMinimums = pgTable(
  'stock_minimums',
  {
    id: idColumn(),
    productId: integer()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    productLengthId: integer(),
    minQuantity: quantity().notNull(),
    version: version(),
    updatedAt: updatedAt(),
    updatedById: text().references(() => users.id, { onDelete: 'restrict' }),
  },
  (t) => [
    foreignKey({
      name: 'stock_minimums_product_length_fk',
      columns: [t.productLengthId, t.productId],
      foreignColumns: [productLengths.id, productLengths.productId],
    }).onDelete('cascade'),
    // Un singur minim pe (produs, lungime), și la produsele fără lungime (NULL-urile s-ar repeta).
    uniqueIndex('stock_minimums_product_length_unique').on(t.productId, sql`coalesce(product_length_id, 0)`),
    index('stock_minimums_updated_by_id_idx').on(t.updatedById),
    check('stock_minimums_min_quantity_check', sql`min_quantity > 0`),
  ],
)
