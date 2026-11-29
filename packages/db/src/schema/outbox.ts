/**
 * Lucrări de făcut după o salvare, care pot eșua fără să strice salvarea: emailuri și anunțul către
 * site că s-a schimbat ceva (ARHITECTURA.md, „Site-ul după o modificare în admin”). Serviciul scrie
 * rândul în aceeași tranzacție cu schimbarea; un proces le ia pe cele scadente și le reîncearcă.
 */
import { sql } from 'drizzle-orm'
import { check, index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core'

import { createdAt, idColumn, moment } from './columns'
import type { OutboxKind, OutboxPayload } from './values'

export const outbox = pgTable(
  'outbox',
  {
    id: idColumn(),
    kind: text().$type<OutboxKind>().notNull(),
    payload: jsonb().$type<OutboxPayload>().notNull(),
    /** De câte ori s-a încercat. */
    attempts: integer().notNull().default(0),
    /** Când se încearcă din nou (crește după fiecare eșec). */
    nextAttemptAt: moment().notNull().defaultNow(),
    lastError: text(),
    /** Când a reușit; gol = încă de făcut. */
    doneAt: moment(),
    createdAt: createdAt(),
  },
  (t) => [
    // Ce e de făcut acum: doneAt gol, nextAttemptAt trecut.
    index('outbox_pending_idx').on(t.doneAt, t.nextAttemptAt),
    check('outbox_attempts_check', sql`attempts >= 0`),
  ],
)
