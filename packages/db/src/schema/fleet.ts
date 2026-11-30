/**
 * Mașinile firmei (camioane, dube, stivuitoare, remorci) și actele lor cu termen: ITP, RCA, CASCO,
 * rovinieta, ISCIR. Fiecare act reînnoit e un rând nou; cel valabil acum e cel cu `validUntil` cel mai
 * târziu, pe (mașină, fel, `labelKey`). Seria închisă („Nu se mai reînnoiește”) nu mai dă alertă.
 * Alertele (pe Acasă) se calculează pe ziua din București.
 *
 * În CHECK-uri numele coloanelor sunt scrise de mână (snake_case).
 */
import { sql } from 'drizzle-orm'
import { check, date, index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'

import { users } from './auth'
import { bani, idColumn, moment, timestamps, version } from './columns'
import type { VehicleDocumentKind, VehicleKind } from './values'

export const vehicles = pgTable(
  'vehicles',
  {
    id: idColumn(),
    /** Numărul de înmatriculare, cum l-a scris omul („TL 12 ABC”). Un stivuitor poate să nu aibă. */
    plate: text(),
    /** Numărul fără spații și cratime, cu litere mari („TL12ABC”), pentru unicitate și căutare. */
    plateKey: text(),
    /** Cum îi spun colegii: „Duba mare”, „Stivuitorul”. */
    name: text(),
    kind: text().$type<VehicleKind>().notNull().default('camion'),
    brand: text(),
    model: text(),
    year: integer(),
    vin: text(),
    /** Kilometrii (sau orele, la stivuitor) scriși ultima dată, opțional. */
    km: integer(),
    kmUpdatedAt: moment(),
    note: text(),
    /** Vândută sau scoasă din folosință: nu mai apare în listă și nu mai dă alerte. */
    archivedAt: moment(),
    /** Număr, nume, marcă, model, fără diacritice (normalizeSearch). */
    searchText: text().notNull().default(''),
    version: version(),
    ...timestamps(),
  },
  (t) => [
    // Doar la mașinile în folosință: un număr păstrat poate trece pe o mașină nouă după ce cea veche e scoasă.
    uniqueIndex('vehicles_plate_key_unique').on(t.plateKey).where(sql`archived_at IS NULL`),
    check('vehicles_plate_or_name_check', sql`plate IS NOT NULL OR name IS NOT NULL`),
    check('vehicles_plate_key_check', sql`(plate IS NULL) = (plate_key IS NULL)`),
    check('vehicles_year_check', sql`year BETWEEN 1950 AND 2100`),
    check('vehicles_km_check', sql`km >= 0`),
  ],
)

export const vehicleDocuments = pgTable(
  'vehicle_documents',
  {
    id: idColumn(),
    vehicleId: integer()
      .notNull()
      .references(() => vehicles.id, { onDelete: 'cascade' }),
    kind: text().$type<VehicleDocumentKind>().notNull(),
    /** Doar la „altul”: ce act e („Verificare extinctor”). */
    label: text(),
    /** Eticheta fără diacritice, cu litere mici (normalizeSearch), ca „Extinctor” și „extinctor” să fie același act. */
    labelKey: text(),
    /**
     * „Nu se mai reînnoiește” (un CASCO la care s-a renunțat): pus pe ultimul act din serie, oprește
     * alerta. Un act nou de același fel pornește iar seria.
     */
    closedAt: moment(),
    /** Ziua de la care e valabil (opțional) și ultima zi în care e valabil, ca „AAAA-LL-ZZ”. */
    validFrom: date({ mode: 'string' }),
    validUntil: date({ mode: 'string' }).notNull(),
    /** Seria poliței, numărul raportului ITP. */
    reference: text(),
    /** Asigurătorul, stația ITP. */
    provider: text(),
    costBani: bani(),
    note: text(),
    createdById: text()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    version: version(),
    ...timestamps(),
  },
  (t) => [
    index('vehicle_documents_vehicle_kind_idx').on(t.vehicleId, t.kind, t.labelKey, t.validUntil),
    index('vehicle_documents_valid_until_idx').on(t.validUntil),
    index('vehicle_documents_created_by_id_idx').on(t.createdById),
    check('vehicle_documents_label_check', sql`(kind = 'altul') = (label IS NOT NULL)`),
    check('vehicle_documents_label_key_check', sql`(label IS NULL) = (label_key IS NULL)`),
    check('vehicle_documents_dates_check', sql`valid_from IS NULL OR valid_from <= valid_until`),
    check('vehicle_documents_cost_bani_check', sql`cost_bani >= 0`),
  ],
)
