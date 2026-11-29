/**
 * Coloane folosite în mai multe tabele. Funcții, nu constante: fiecare tabel primește coloana lui.
 * Numele din baza de date vin din cheile TS, prin `casing: 'snake_case'` (createdAt → created_at).
 */
import { integer, numeric, timestamp } from 'drizzle-orm/pg-core'

/** Cheie numerică generată de Postgres. La copierea din Payload se păstrează id-urile vechi. */
export const idColumn = () => integer().primaryKey().generatedAlwaysAsIdentity()

/** Un moment, cu fus orar, la milisecundă (cât ține și un `Date` din JS). */
export const moment = () => timestamp({ withTimezone: true, precision: 3 })

/**
 * Numărul versiunii, pentru „cineva a schimbat între timp”: serviciul îl crește la fiecare
 * schimbare și refuză salvarea (sau trimiterea ofertei) dacă nu mai e cel citit.
 */
export const version = () => integer().notNull().default(1)

export const createdAt = () => moment().notNull().defaultNow()

export const updatedAt = () =>
  moment()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date())

export const timestamps = () => ({ createdAt: createdAt(), updatedAt: updatedAt() })

/** Bani, cu TVA, în bani (1 leu = 100). */
export const bani = () => integer()

/** Grosime, lățime: cm, cu două zecimale (2,5 cm). */
export const centimeters = () => numeric({ mode: 'number', precision: 7, scale: 2 })

/** Lungime: m, cu două zecimale. */
export const meters = () => numeric({ mode: 'number', precision: 7, scale: 2 })

/**
 * Volum: m³, cu șase zecimale. Numele coloanei se dă explicit: `casing` ar face din `volumeM3`
 * „volume_m_3”, iar CHECK-urile scrise de mână folosesc „volume_m3”.
 */
export const cubicMeters = (name: string) => numeric(name, { mode: 'number', precision: 12, scale: 6 })

/** Cantitate: bucăți la cherestea, dar și 2,5 kg sau 40,5 m² la alte produse. */
export const quantity = () => numeric({ mode: 'number', precision: 12, scale: 3 })
