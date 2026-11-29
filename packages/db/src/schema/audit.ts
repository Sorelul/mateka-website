/**
 * Istoricul: cine ce a schimbat („Cine ce a schimbat” la produs, oferte trimise, uniri de clienți,
 * drepturi). Un rând pe acțiune, scris de serviciu în aceeași tranzacție cu schimbarea.
 * Un singur tabel pentru toate modulele; un modul nou (stoc, flotă) doar adaugă o valoare la `entity`.
 */
import { index, jsonb, pgTable, text } from 'drizzle-orm/pg-core'

import { users } from './auth'
import { idColumn, moment } from './columns'
import type { AuditAction, AuditChanges, AuditEntity } from './values'

export const auditLog = pgTable(
  'audit_log',
  {
    id: idColumn(),
    at: moment().notNull().defaultNow(),
    /** Gol = sistemul (formularul de pe site, importuri, copierea datelor). */
    actorId: text().references(() => users.id, { onDelete: 'restrict' }),
    entity: text().$type<AuditEntity>().notNull(),
    /** Text, ca să încapă și id-urile text ale conturilor. */
    entityId: text().notNull(),
    action: text().$type<AuditAction>().notNull(),
    /** Pentru om, în română: „A schimbat prețul.”, „A trimis oferta pe WhatsApp.” */
    summary: text().notNull(),
    /** Câmpurile schimbate, cu valoarea veche și cea nouă; gol când nu e cazul. */
    changes: jsonb().$type<AuditChanges>(),
  },
  (t) => [
    // Istoricul unui lucru, cele mai noi primele.
    index('audit_log_entity_idx').on(t.entity, t.entityId, t.at),
    index('audit_log_at_idx').on(t.at),
    index('audit_log_actor_id_idx').on(t.actorId),
  ],
)
