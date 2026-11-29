/**
 * Echipa: colegii, ce poate face fiecare, „Poate intra”, linkul de parolă, ștergerea unui cont făcut
 * din greșeală. Doar pentru administratori (ARHITECTURA.md, „Echipa (lane D)”):
 * - fiecare serviciu începe cu `requireAdmin` și scrie istoricul (`entity: 'user'`) în aceeași tranzacție;
 * - schimbările cer versiunea văzută (`WHERE id = ? AND version = ?`, altfel `conflict`);
 * - nimeni nu se scoate singur din administratori, nu se oprește și nu se șterge; ultimul administrator
 *   activ nu poate fi scos, oprit sau șters. Verificarea se face pe rânduri blocate (`FOR UPDATE`): toți
 *   administratorii activi plus ținta, în ordinea id-ului. Așa doi administratori nu se pot scoate unul
 *   pe altul în aceeași clipă: al doilea vede că nu mai e administrator și primește `forbidden`;
 * - un cont care a lucrat în admin nu se șterge (cheile spre el sunt `restrict`): se oprește;
 * - rolul și bifele se scriu cu `rightsToSave` (din `permissionsForRole`), deci „admin” ține
 *   `isAdmin = true`, iar celelalte `false` (baza o cere și ea: CHECK pe `users`). La aceeași presetare,
 *   bifele salvate rămân cum sunt, chiar dacă definiția rolului s-a schimbat între timp în cod;
 * - linkul de parolă îl face Better Auth (în apps/admin), deci serviciul îl primește ca funcție
 *   (`createLink`). Contul rămâne blocat cât se face linkul: o oprire în aceeași clipă așteaptă și apoi
 *   anulează și linkul nou; un link nou le anulează pe cele de dinainte.
 */
import { randomUUID } from 'node:crypto'

import type { DbOrTx } from '@mateka/db'
import { accounts, users } from '@mateka/db/schema'
import type { TeamRole, UserPermissions } from '@mateka/db/values'
import { and, asc, desc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { rightsToSave, roleLabel, TEAM_CONFLICT, TEAM_MESSAGES, teamMemberFormSchema } from '../forms/team'
import { deactivateUser, endPasswordLinks, hasAuthoredWork } from '../users'
import {
  conflict,
  fail,
  forbidden,
  idSchema,
  invalid,
  invalidInput,
  notFound,
  ok,
  requireAdmin,
  uniqueViolation,
  type Actor,
  type Failure,
  type Result,
  type ServiceContext,
} from './context'

export type TeamMemberListItem = {
  id: string
  name: string
  email: string
  role: TeamRole
  isAdmin: boolean
  /** „Poate intra”. */
  active: boolean
  lastSeenAt: Date | null
  /** Și-a pus parola (are rândul `credential` în `accounts`). */
  hasPassword: boolean
  /** E chiar administratorul care se uită. */
  isSelf: boolean
}

export type TeamList = { items: TeamMemberListItem[]; total: number; limit: number }

export type TeamMember = TeamMemberListItem & {
  permissions: UserPermissions
  version: number
  createdAt: Date
  /** E singurul administrator care poate intra (nu poate fi scos, oprit sau șters). */
  isLastActiveAdmin: boolean
  /** A lăsat ceva în admin (istoric, note, cereri…), deci contul nu se poate șterge, doar opri. */
  hasWork: boolean
}

/** Pentru Better Auth (apps/admin): face linkul de parolă și, dacă se poate, îl trimite pe email. */
export type PasswordLinkMaker = (
  email: string,
) => Promise<{ url: string; delivered: boolean; error: string | null } | null>

export type PasswordLinkResult = {
  email: string
  /** A plecat pe email (Resend). */
  delivered: boolean
  /** Linkul, doar când emailul n-a plecat: administratorul i-l dă omului. */
  url: string | null
  /**
   * De ce n-a plecat emailul: `not_configured` = serverul n-are cheia Resend; `failed` = Resend l-a
   * refuzat (motivul, în engleză, rămâne doar în logul serverului).
   */
  emailProblem: 'not_configured' | 'failed' | null
}

export const TEAM_LIST_LIMIT = 200

export { TEAM_CONFLICT, TEAM_MESSAGES }

const NOT_FOUND = 'Contul nu mai există. Poate l-a șters cineva între timp.'
const BAD_REFERENCE = 'Nu știm ce cont vrei să schimbi (sau ce variantă ai văzut). Reîncarcă pagina.'
const NO_LONGER_ADMIN = 'Nu mai ești administrator (sau contul tău a fost oprit între timp). Reîncarcă pagina.'

const hasWorkMessage = (name: string) =>
  `„${name}” a lucrat deja în admin (istoric, note, cereri), deci contul nu se poate șterge: ce a făcut trebuie să rămână. Oprește-i intrarea („Poate intra” = nu).`

/** Id-urile conturilor sunt text (Better Auth, `payload-<id>` la copiere). */
const userIdSchema = z.string().trim().min(1).max(100)
const refSchema = z.object({ id: userIdSchema, version: idSchema })

/** Postgres 23503: un rând din alt tabel ține cheia spre cont (`restrict`). */
const foreignKeyViolation = (error: unknown): boolean => {
  const cause = (error as { cause?: unknown })?.cause ?? error
  return (cause as { code?: string })?.code === '23503'
}

const credentialHolders = async (db: DbOrTx, ids: string[]): Promise<Set<string>> => {
  if (ids.length === 0) return new Set()
  const rows = await db
    .select({ userId: accounts.userId })
    .from(accounts)
    .where(and(eq(accounts.providerId, 'credential'), inArray(accounts.userId, ids)))
  return new Set(rows.map((row) => row.userId))
}

const isActiveAdmin = (row: { isAdmin: boolean; active: boolean }) => row.isAdmin && row.active

const lockedColumns = {
  id: users.id,
  name: users.name,
  email: users.email,
  role: users.role,
  isAdmin: users.isAdmin,
  active: users.active,
  permissions: users.permissions,
  version: users.version,
}

type LockedUser = { id: string; name: string; email: string; role: TeamRole; isAdmin: boolean; active: boolean; permissions: UserPermissions; version: number }

type Locked = { target: LockedUser; otherActiveAdmins: number }

/**
 * Blochează administratorii activi și ținta, în ordinea id-ului (aceeași ordine în orice tranzacție,
 * deci fără blocaje în cruce), apoi verifică: actorul e încă administrator activ, ținta există și are
 * versiunea văzută. Postgres recitește rândurile după ce le primește, deci un administrator scos între
 * timp nu mai apare în listă.
 */
const lockForChange = async (
  tx: DbOrTx,
  actor: Actor,
  targetId: string,
  version: number | null,
): Promise<Result<Locked>> => {
  const rows = await tx
    .select(lockedColumns)
    .from(users)
    .where(or(and(eq(users.isAdmin, true), eq(users.active, true)), eq(users.id, targetId)))
    .orderBy(asc(users.id))
    .for('update')
  const actorRow = rows.find((row) => row.id === actor.id)
  if (!actorRow || !isActiveAdmin(actorRow)) return forbidden(NO_LONGER_ADMIN)
  const target = rows.find((row) => row.id === targetId)
  if (!target) return notFound(NOT_FOUND)
  if (version !== null && target.version !== version) return conflict(TEAM_CONFLICT)
  const otherActiveAdmins = rows.filter((row) => row.id !== targetId && isActiveAdmin(row)).length
  return ok({ target, otherActiveAdmins })
}

/** Ținta ar înceta să fie administrator activ: nu pe sine, nu pe ultimul. */
const guardAdminLoss = (actor: Actor, locked: Locked, selfMessage: string): Failure | null => {
  if (!isActiveAdmin(locked.target)) return null
  if (locked.target.id === actor.id) return conflict(selfMessage)
  if (locked.otherActiveAdmins === 0) return conflict(TEAM_MESSAGES.lastAdmin)
  return null
}

/** Altcineva are deja emailul ăsta (comparat cu litere mici, ca să prindă și conturi vechi). */
const holderOfEmail = async (db: DbOrTx, email: string, exceptId?: string): Promise<string | null> => {
  const sameEmail = sql`lower(${users.email}) = ${email}`
  const [row] = await db
    .select({ name: users.name })
    .from(users)
    .where(exceptId ? and(sameEmail, ne(users.id, exceptId)) : sameEmail)
    .limit(1)
  return row?.name ?? null
}

const duplicateEmail = (holder: string | null): Failure =>
  fail('conflict', 'Există deja un cont cu emailul ăsta.', {
    email: holder
      ? `Emailul e deja al lui „${holder}”. Deschide contul lui din listă.`
      : 'Tocmai a făcut cineva un cont cu emailul ăsta. Reîncarcă pagina.',
  })

const readForm = (input: unknown) => {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const parsed = teamMemberFormSchema.safeParse({
    name: source.name ?? '',
    email: source.email ?? '',
    role: source.role,
    permissions: source.permissions ?? {},
  })
  if (!parsed.success) return invalidInput(parsed.error)
  const { name, email, role, permissions } = parsed.data
  return ok({ name, email, role, permissions: permissions as UserPermissions })
}

// ——— Citire ———

export const listTeam = async (ctx: ServiceContext): Promise<Result<TeamList>> => {
  const allowed = requireAdmin(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        role: users.role,
        isAdmin: users.isAdmin,
        active: users.active,
        lastSeenAt: users.lastSeenAt,
      })
      .from(users)
      // Cei care pot intra întâi, apoi după nume.
      .orderBy(desc(users.active), asc(sql`lower(${users.name})`), asc(users.id))
      .limit(TEAM_LIST_LIMIT),
    ctx.db.select({ total: sql<number>`count(*)::int` }).from(users),
  ])
  const withPassword = await credentialHolders(
    ctx.db,
    rows.map((row) => row.id),
  )
  return ok({
    items: rows.map((row) => ({ ...row, hasPassword: withPassword.has(row.id), isSelf: row.id === actor.id })),
    total: totals[0]?.total ?? 0,
    limit: TEAM_LIST_LIMIT,
  })
}

export const getTeamMember = async (ctx: ServiceContext, id: unknown): Promise<Result<TeamMember>> => {
  const allowed = requireAdmin(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = userIdSchema.safeParse(id)
  if (!parsed.success) return notFound(NOT_FOUND)

  const [row] = await ctx.db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isAdmin: users.isAdmin,
      active: users.active,
      permissions: users.permissions,
      lastSeenAt: users.lastSeenAt,
      version: users.version,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, parsed.data))
  if (!row) return notFound(NOT_FOUND)

  const [withPassword, admins, hasWork] = await Promise.all([
    credentialHolders(ctx.db, [row.id]),
    ctx.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.isAdmin, true), eq(users.active, true))),
    hasAuthoredWork(ctx.db, row.id),
  ])
  return ok({
    ...row,
    hasPassword: withPassword.has(row.id),
    isSelf: row.id === actor.id,
    isLastActiveAdmin: isActiveAdmin(row) && admins.every((admin) => admin.id === row.id),
    hasWork,
  })
}

// ——— Adăugare ———

/**
 * Face contul (fără parolă, activ, cu rolul ales). Linkul de parolă se trimite separat, după ce
 * tranzacția s-a salvat (`sendTeamPasswordLink`): Better Auth îl caută cu conexiunea lui.
 */
export const createTeamMember = async (ctx: ServiceContext, input: unknown): Promise<Result<{ id: string }>> => {
  const allowed = requireAdmin(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const form = readForm(input)
  if (!form.ok) return form
  const fields = { name: form.data.name, email: form.data.email, ...rightsToSave(form.data, null) }

  try {
    return await ctx.db.transaction(async (tx): Promise<Result<{ id: string }>> => {
      // Actorul, blocat: dacă tocmai a fost scos din administratori, nu mai face conturi.
      const [actorRow] = await tx
        .select({ isAdmin: users.isAdmin, active: users.active })
        .from(users)
        .where(eq(users.id, actor.id))
        .for('share')
      if (!actorRow || !isActiveAdmin(actorRow)) return forbidden(NO_LONGER_ADMIN)

      const holder = await holderOfEmail(tx, fields.email)
      if (holder) return duplicateEmail(holder)

      const id = randomUUID()
      await tx.insert(users).values({
        id,
        name: fields.name,
        email: fields.email,
        // Contul îl face administratorul; adresa o confirmă oricum linkul de parolă.
        emailVerified: true,
        active: true,
        role: fields.role,
        isAdmin: fields.isAdmin,
        permissions: fields.permissions,
        createdAt: ctx.now,
        updatedAt: ctx.now,
      })
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'user',
        entityId: id,
        action: 'create',
        summary: `A făcut cont pentru „${fields.name}” (${roleLabel(fields)}).`,
        changes: {
          name: { from: null, to: fields.name },
          email: { from: null, to: fields.email },
          role: { from: null, to: fields.role },
          isAdmin: { from: null, to: fields.isAdmin },
          permissions: { from: null, to: fields.permissions },
        },
        at: ctx.now,
      })
      return ok({ id })
    })
  } catch (error) {
    if (uniqueViolation(error) === 'users_email_unique') return duplicateEmail(null)
    throw error
  }
}

// ——— Schimbare ———

const FIELD_LABELS = {
  name: 'numele',
  email: 'emailul',
  rights: 'ce poate face',
} as const

/**
 * Numele, emailul, „Ce face în firmă” și bifele. `input` = câmpurile formularului plus `id` și `version`.
 * Un email schimbat anulează linkurile de parolă trimise la adresa veche (poate era greșită).
 */
export const updateTeamMember = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: string; version: number }>> => {
  const allowed = requireAdmin(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const form = readForm(input)
  if (!form.ok) return form
  const wanted = form.data

  try {
    return await ctx.db.transaction(async (tx): Promise<Result<{ id: string; version: number }>> => {
      const locked = await lockForChange(tx, actor, id, version)
      if (!locked.ok) return locked
      const { target } = locked.data
      const next = { name: wanted.name, email: wanted.email, ...rightsToSave(wanted, target) }

      if (!next.isAdmin) {
        const refused = guardAdminLoss(actor, locked.data, TEAM_MESSAGES.selfDemote)
        if (refused) return refused
      }

      const changes = diffChanges(
        { name: target.name, email: target.email, role: target.role, isAdmin: target.isAdmin, permissions: target.permissions },
        { name: next.name, email: next.email, role: next.role, isAdmin: next.isAdmin, permissions: next.permissions },
      )
      if (!changes) return ok({ id, version })

      if (changes.email) {
        const holder = await holderOfEmail(tx, next.email, id)
        if (holder) return duplicateEmail(holder)
      }

      const [saved] = await tx
        .update(users)
        .set({
          name: next.name,
          email: next.email,
          role: next.role,
          isAdmin: next.isAdmin,
          permissions: next.permissions,
          version: sql`${users.version} + 1`,
          updatedAt: ctx.now,
        })
        .where(and(eq(users.id, id), eq(users.version, version)))
        .returning({ version: users.version })
      // Cu rândul blocat nu se poate întâmpla; dacă totuși se întâmplă, nu s-a scris nimic.
      if (!saved) return conflict(TEAM_CONFLICT)

      if (changes.email) await endPasswordLinks(tx, id)

      const parts: string[] = []
      if (changes.role || changes.isAdmin || changes.permissions) {
        const before = roleLabel(target)
        const after = roleLabel(next)
        parts.push(before === after ? `${FIELD_LABELS.rights} (bifele)` : `${FIELD_LABELS.rights} (${before} → ${after})`)
      }
      if (changes.name) parts.push(FIELD_LABELS.name)
      if (changes.email) parts.push(FIELD_LABELS.email)
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'user',
        entityId: id,
        action: 'update',
        summary: `A schimbat contul „${next.name}”: ${parts.join(', ')}.`,
        changes,
        at: ctx.now,
      })
      return ok({ id, version: saved.version })
    })
  } catch (error) {
    if (uniqueViolation(error) === 'users_email_unique') return duplicateEmail(null)
    throw error
  }
}

const activeSchema = z.object({ active: z.boolean() })

/**
 * „Poate intra”. Oprirea trece prin `deactivateUser`: sesiunile și linkurile de parolă dispar odată.
 * `input` = `{ id, version, active }`.
 */
export const setTeamMemberActive = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: string; version: number; endedSessions: number }>> => {
  const allowed = requireAdmin(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data
  const wanted = activeSchema.safeParse(input)
  if (!wanted.success) return invalid('Nu știm dacă vrei să-l lași să intre sau nu. Reîncarcă pagina.')
  const active = wanted.data.active

  return ctx.db.transaction(async (tx): Promise<Result<{ id: string; version: number; endedSessions: number }>> => {
    const locked = await lockForChange(tx, actor, id, version)
    if (!locked.ok) return locked
    const { target } = locked.data
    if (target.active === active) return ok({ id, version, endedSessions: 0 })

    if (!active) {
      const refused =
        target.id === actor.id ? conflict(TEAM_MESSAGES.selfDeactivate) : guardAdminLoss(actor, locked.data, TEAM_MESSAGES.selfDeactivate)
      if (refused) return refused

      const ended = await deactivateUser(tx, id, ctx.now)
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'user',
        entityId: id,
        action: 'update',
        summary: `A oprit contul „${target.name}”: nu mai poate intra.`,
        changes: {
          active: { from: true, to: false },
          sessions: { from: ended.endedSessions, to: 0 },
          passwordLinks: { from: ended.endedPasswordLinks, to: 0 },
        },
        at: ctx.now,
      })
      return ok({ id, version: version + 1, endedSessions: ended.endedSessions })
    }

    const [saved] = await tx
      .update(users)
      .set({ active: true, version: sql`${users.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(users.id, id), eq(users.version, version)))
      .returning({ version: users.version })
    if (!saved) return conflict(TEAM_CONFLICT)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'user',
      entityId: id,
      action: 'update',
      summary: `A pornit din nou contul „${target.name}”: poate intra.`,
      changes: { active: { from: false, to: true } },
      at: ctx.now,
    })
    return ok({ id, version: saved.version, endedSessions: 0 })
  })
}

// ——— Ștergere ———

/**
 * Șterge un cont făcut din greșeală (de exemplu cu emailul greșit), doar dacă n-a lucrat deloc în admin.
 * Cheile spre cont sunt `restrict`: dacă a lăsat ceva (istoric, note, cereri), Postgres refuză
 * (23503), tranzacția se anulează și răspunsul e `conflict`, cu sfatul să-l oprească.
 */
export const deleteTeamMember = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: string; name: string }>> => {
  const allowed = requireAdmin(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce cont vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  let name = ''
  try {
    return await ctx.db.transaction(async (tx): Promise<Result<{ id: string; name: string }>> => {
      const locked = await lockForChange(tx, actor, id, version)
      if (!locked.ok) return locked
      const { target } = locked.data
      name = target.name
      if (target.id === actor.id) return conflict(TEAM_MESSAGES.selfDelete)
      const refused = guardAdminLoss(actor, locked.data, TEAM_MESSAGES.selfDelete)
      if (refused) return refused

      // Linkurile de parolă nu țin cheie spre cont (`verifications.value` e text): le ștergem noi. Sesiunile și
      // parola se șterg odată cu contul (cascade); orice altceva (istoric, note…) oprește ștergerea.
      await endPasswordLinks(tx, id)
      await tx.delete(users).where(eq(users.id, id))
      const { version: _version, id: _id, ...snapshot } = target
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'user',
        entityId: id,
        action: 'delete',
        summary: `A șters contul „${target.name}” (${target.email}).`,
        changes: Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [key, { from: value, to: null }])),
        at: ctx.now,
      })
      return ok({ id, name: target.name })
    })
  } catch (error) {
    if (foreignKeyViolation(error)) return conflict(hasWorkMessage(name))
    throw error
  }
}

// ——— Linkul de parolă ———

/** Better Auth n-a făcut linkul: tranzacția se anulează (inclusiv anularea linkurilor vechi). */
class LinkNotMade extends Error {}

/**
 * „Trimite-i link să-și pună parola” (cont nou sau parolă uitată), bun 24 de ore. Linkul îl face
 * Better Auth prin `createLink`; dacă emailul n-a plecat, linkul se întoarce, ca administratorul să i-l
 * dea omului. Totul într-o tranzacție, cu actorul și contul blocate:
 * - linkurile de dinainte se anulează (merge doar ultimul);
 * - o oprire a contului în aceeași clipă așteaptă tranzacția și apoi anulează și linkul nou;
 * - istoricul se scrie odată cu ea.
 */
export const sendTeamPasswordLink = async (
  ctx: ServiceContext,
  input: unknown,
  createLink: PasswordLinkMaker,
): Promise<Result<PasswordLinkResult>> => {
  const allowed = requireAdmin(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = z.object({ id: userIdSchema }).safeParse(input)
  if (!parsed.success) return invalid(BAD_REFERENCE)
  const id = parsed.data.id

  try {
    return await ctx.db.transaction(async (tx): Promise<Result<PasswordLinkResult>> => {
      // În ordinea id-ului, ca la celelalte schimbări din Echipa (fără blocaje în cruce).
      const rows = await tx
        .select({ id: users.id, name: users.name, email: users.email, isAdmin: users.isAdmin, active: users.active })
        .from(users)
        .where(inArray(users.id, [...new Set([actor.id, id])]))
        .orderBy(asc(users.id))
        .for('update')
      const actorRow = rows.find((row) => row.id === actor.id)
      if (!actorRow || !isActiveAdmin(actorRow)) return forbidden(NO_LONGER_ADMIN)
      const target = rows.find((row) => row.id === id)
      if (!target) return notFound(NOT_FOUND)
      if (!target.active) return conflict(TEAM_MESSAGES.inactiveLink)

      await endPasswordLinks(tx, id)
      const link = await createLink(target.email)
      if (!link) throw new LinkNotMade()
      // Motivul de la Resend e în engleză și tehnic: rămâne în log, pe ecran apare doar „n-a plecat”.
      if (link.error) console.warn(`[echipa] Emailul cu linkul de parolă n-a plecat: ${link.error}`)
      const emailProblem = link.delivered ? null : link.error ? 'failed' : 'not_configured'

      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'user',
        entityId: id,
        action: 'invite',
        summary: link.delivered
          ? `A trimis pe email linkul de parolă pentru „${target.name}”.`
          : `A făcut linkul de parolă pentru „${target.name}” (emailul n-a plecat, linkul s-a arătat pe ecran).`,
        at: ctx.now,
      })
      return ok({ email: target.email, delivered: link.delivered, url: link.delivered ? null : link.url, emailProblem })
    })
  } catch (error) {
    if (error instanceof LinkNotMade) return conflict('N-am putut face linkul. Reîncarcă pagina și încearcă din nou.')
    throw error
  }
}
