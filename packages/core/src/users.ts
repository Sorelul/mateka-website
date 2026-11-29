/**
 * Conturile echipei, partea pe care o folosesc login-ul și Echipa:
 * - `loadActor`: colegul recitit din bază la fiecare cerere (activ, administrator, bife);
 * - `endSessions` / `endPasswordLinks` / `deactivateUser`: un cont oprit iese imediat, din toate
 *   browserele, iar linkurile de parolă trimise înainte nu mai merg;
 * - `passwordChanged`: după „Schimbă parola” din Contul meu (îl cheamă hook-ul Better Auth);
 * - `hasAuthoredWork`: dacă un cont a lăsat urme în admin (și deci nu se poate șterge, doar opri).
 * Fără verificarea drepturilor: o face serviciul care le cheamă (de exemplu cel de la Echipa).
 */
import type { Db, DbOrTx } from '@mateka/db'
import { sessions, users, verifications } from '@mateka/db/schema'
import { and, eq, isNull, like, lt, or, sql } from 'drizzle-orm'

import { writeAudit } from './audit'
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
 * în aceeași tranzacție. Versiunea contului crește (e o schimbare din Echipa).
 * Chiar fără ștergerea sesiunilor, `loadActor` nu-l mai lasă la următoarea cerere; ștergerea îl scoate
 * și din Better Auth. Pentru Echipa: serviciul verifică întâi că actorul e administrator și scrie istoricul.
 */
export const deactivateUser = async (
  tx: DbOrTx,
  userId: string,
  now: Date,
): Promise<{ endedSessions: number; endedPasswordLinks: number }> => {
  await tx
    .update(users)
    .set({ active: false, version: sql`${users.version} + 1`, updatedAt: now })
    .where(eq(users.id, userId))
  return { endedSessions: await endSessions(tx, userId), endedPasswordLinks: await endPasswordLinks(tx, userId) }
}

/**
 * După ce omul și-a schimbat parola din Contul meu (`/change-password` în Better Auth): linkurile de
 * parolă încă nefolosite nu mai merg (unul cerut de altcineva cu „Am uitat parola” ar ocoli parola
 * nouă) și se scrie istoricul, în aceeași tranzacție. Celelalte sesiuni le închide Better Auth
 * (`revokeOtherSessions`). Îl cheamă hook-ul `after` din apps/admin/src/lib/auth.ts.
 */
export const passwordChanged = async (db: Db, userId: string, now: Date): Promise<void> => {
  await db.transaction(async (tx) => {
    await endPasswordLinks(tx, userId)
    await writeAudit(tx, {
      actorId: userId,
      entity: 'user',
      entityId: userId,
      action: 'update',
      summary: 'Și-a schimbat parola.',
      at: now,
    })
  })
}

type ReferenceRow = { schema_name: string; table_name: string; column_name: string }

/**
 * Dacă un cont a lăsat ceva în admin: e autorul unui rând dintr-un tabel care ține cheia spre el cu
 * `restrict` (istoric, note, cereri, oferte trimise, fișiere, datele de pe site…). Un astfel de cont
 * nu se poate șterge, doar opri. Tabelele se citesc din Postgres, nu dintr-o listă scrisă aici, ca
 * tabelele noi (stoc, flotă) să fie prinse singure. Ștergerea se sprijină tot pe cheile din bază
 * (eroarea 23503); asta e doar ca ecranul să știe dinainte ce poate oferi.
 */
export const hasAuthoredWork = async (db: DbOrTx, userId: string): Promise<boolean> => {
  const references = await db.execute<ReferenceRow>(sql`
    SELECT n.nspname AS schema_name, cl.relname AS table_name, a.attname AS column_name
    FROM pg_constraint c
    JOIN pg_class cl ON cl.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = cl.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f'
      AND c.confrelid = 'public.users'::regclass
      AND c.confdeltype IN ('r', 'a')
    ORDER BY 1, 2, 3`)
  if (references.rows.length === 0) return false
  const checks = references.rows.map(
    (ref) =>
      sql`EXISTS (SELECT 1 FROM ${sql.identifier(ref.schema_name)}.${sql.identifier(ref.table_name)} WHERE ${sql.identifier(ref.column_name)} = ${userId})`,
  )
  const result = await db.execute<{ found: boolean }>(sql`SELECT (${sql.join(checks, sql` OR `)}) AS found`)
  return Boolean(result.rows[0]?.found)
}

/** „Ultima intrare”: se scrie cel mult o dată la 5 minute, fără să schimbe `updatedAt`. */
export const touchLastSeen = async (db: Db, userId: string, now: Date): Promise<void> => {
  const threshold = new Date(now.getTime() - 5 * 60_000)
  await db
    .update(users)
    .set({ lastSeenAt: now, updatedAt: sql`${users.updatedAt}` })
    .where(and(eq(users.id, userId), or(isNull(users.lastSeenAt), lt(users.lastSeenAt, threshold))))
}
