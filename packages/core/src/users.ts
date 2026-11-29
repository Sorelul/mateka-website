/**
 * Conturile echipei, partea pe care o folosesc login-ul și Echipa:
 * - `loadActor`: colegul recitit din bază la fiecare cerere (activ, administrator, bife);
 * - `endSessions` / `endPasswordLinks` / `deactivateUser`: un cont oprit iese imediat, din toate
 *   browserele, iar linkurile de parolă trimise înainte nu mai merg.
 * Fără verificarea drepturilor: o face serviciul care le cheamă (de exemplu cel de la Echipa).
 */
import type { Db, DbOrTx } from '@mateka/db'
import { sessions, users, verifications } from '@mateka/db/schema'
import { and, eq, isNull, like, lt, or, sql } from 'drizzle-orm'

import type { Actor } from './services/context'

/** Colegul cu id-ul din sesiune, dacă există și poate intra; altfel null (cererea e tratată ca anonimă). */
export const loadActor = async (db: Db, userId: string): Promise<Actor | null> => {
  const [row] = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      isAdmin: users.isAdmin,
      active: users.active,
      role: users.role,
      permissions: users.permissions,
    })
    .from(users)
    .where(eq(users.id, userId))
  if (!row || !row.active) return null
  return row
}

/** Închide toate sesiunile unui cont. Întoarce câte au fost. */
export const endSessions = async (db: DbOrTx, userId: string): Promise<number> => {
  const deleted = await db.delete(sessions).where(eq(sessions.userId, userId)).returning({ id: sessions.id })
  return deleted.length
}

/** Prefixul codurilor de resetare din `verifications` (Better Auth: `reset-password:<cod>`, valoarea = id-ul contului). */
const RESET_PREFIX = 'reset-password:'

/**
 * Anulează toate linkurile de parolă încă nefolosite ale contului (cont nou sau parolă uitată).
 * Se cheamă după ce omul și-a pus parola și când contul e oprit. Întoarce câte au fost.
 */
export const endPasswordLinks = async (db: DbOrTx, userId: string): Promise<number> => {
  const deleted = await db
    .delete(verifications)
    .where(and(like(verifications.identifier, `${RESET_PREFIX}%`), eq(verifications.value, userId)))
    .returning({ id: verifications.id })
  return deleted.length
}

/**
 * Oprește contul („Poate intra” = nu), îi închide sesiunile și îi anulează linkurile de parolă,
 * în aceeași tranzacție.
 * Chiar fără ștergerea sesiunilor, `loadActor` nu-l mai lasă la următoarea cerere; ștergerea îl scoate
 * și din Better Auth. Pentru Echipa: serviciul verifică întâi că actorul e administrator și scrie istoricul.
 */
export const deactivateUser = async (
  tx: DbOrTx,
  userId: string,
  now: Date,
): Promise<{ endedSessions: number; endedPasswordLinks: number }> => {
  await tx.update(users).set({ active: false, updatedAt: now }).where(eq(users.id, userId))
  return { endedSessions: await endSessions(tx, userId), endedPasswordLinks: await endPasswordLinks(tx, userId) }
}

/** „Ultima intrare”: se scrie cel mult o dată la 5 minute, fără să schimbe `updatedAt`. */
export const touchLastSeen = async (db: Db, userId: string, now: Date): Promise<void> => {
  const threshold = new Date(now.getTime() - 5 * 60_000)
  await db
    .update(users)
    .set({ lastSeenAt: now, updatedAt: sql`${users.updatedAt}` })
    .where(and(eq(users.id, userId), or(isNull(users.lastSeenAt), lt(users.lastSeenAt, threshold))))
}
