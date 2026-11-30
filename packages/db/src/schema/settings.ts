/**
 * „Date de pe site”: un singur rând (id = 1), cu ce poate schimba proprietarul fără cod.
 * Câmpurile goale nu apar pe site. Listele sunt jsonb, citite întregi.
 */
import { sql } from 'drizzle-orm'
import { boolean, check, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core'

import { users } from './auth'
import { updatedAt, version } from './columns'
import type { SitePhone } from './values'

export const siteSettings = pgTable(
  'site_settings',
  {
    id: integer().primaryKey().default(1),

    // Contact
    address: text(),
    phones: jsonb().$type<SitePhone[]>().notNull().default([]),
    whatsapp: text(),
    email: text(),
    /** Programul, câte un rând: „Luni–Vineri 08–17”, „Sâmbătă 08–13”. Primul apare în antet. */
    openingHours: jsonb().$type<string[]>().notNull().default([]),
    mapsUrl: text(),
    wazeUrl: text(),
    facebookUrl: text(),
    instagramUrl: text(),

    // Firma: subsolul site-ului, paginile legale, oferta (PDF)
    /** Numele din registru: „MATEKA PRO DISTRIBUTION SRL”. */
    companyName: text(),
    /** Codul fiscal, cu RO la plătitorii de TVA: „RO33266263”. */
    companyCif: text(),
    /** Numărul de la Registrul Comerțului: „J2014000218361”. */
    companyRegCom: text(),
    /** Sediul social din registru; poate fi altul decât `address` (depozitul). */
    companyRegisteredAddress: text(),
    /** Capitalul social, cum se scrie pe oferte și pe site: „200 lei”. */
    companyShareCapital: text(),

    // Texte
    /** „în 2 ore lucrătoare”. */
    responseTime: text(),
    /** Termenul general pentru produsele aduse la comandă: „3–5 zile lucrătoare”. */
    onOrderLeadTime: text(),
    deliveryInfo: text(),

    // Notificări (nu apar pe site)
    /** Cine primește emailul la o cerere nouă. Gol = emailul de contact. */
    quoteNotificationEmails: jsonb().$type<string[]>().notNull().default([]),
    /** Clientul primește o confirmare pe email, dacă și-a lăsat adresa. */
    sendClientConfirmation: boolean().notNull().default(true),

    version: version(),
    updatedAt: updatedAt(),
    updatedById: text().references(() => users.id, { onDelete: 'restrict' }),
  },
  // Nume de coloană scris direct: `casing` nu se aplică în SQL-ul scris de mână.
  () => [check('site_settings_single_row', sql`id = 1`)],
)
