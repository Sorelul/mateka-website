/**
 * Contul meu: ce vede fiecare coleg despre el însuși (numele, emailul, drepturile în cuvinte) și
 * schimbarea numelui. Orice coleg care poate intra, fără alt drept.
 * Parola se schimbă prin Better Auth (`/change-password`, din browser); istoricul și anularea
 * linkurilor de parolă le face `passwordChanged` din `../users`, chemat de hook-ul Better Auth.
 * Emailul și drepturile nu le schimbă omul singur: le schimbă un administrator, la Echipa.
 */
import { accounts, users } from '@mateka/db/schema'
import type { TeamRole, UserPermissions } from '@mateka/db/values'
import { and, eq, sql } from 'drizzle-orm'

import { writeAudit } from '../audit'
import { ACCOUNT_CONFLICT, accountNameSchema } from '../forms/account'
import { isActive } from '../permissions'
import {
  conflict,
  forbidden,
  idSchema,
  invalid,
  invalidInput,
  ok,
  type Actor,
  type Result,
  type ServiceContext,
} from './context'

export type MyAccount = {
  id: string
  name: string
  email: string
  role: TeamRole
  isAdmin: boolean
  permissions: UserPermissions
  /** Și-a pus parola (altfel a intrat doar cu linkul și n-are ce schimba). */
  hasPassword: boolean
  version: number
  createdAt: Date
}

const SIGNED_OUT = 'Nu mai ești în cont (sau contul tău a fost oprit). Intră din nou.'
export { ACCOUNT_CONFLICT }

const requireSignedIn = (ctx: ServiceContext): Result<Actor> =>
  ctx.actor && isActive(ctx.actor) ? ok(ctx.actor) : forbidden(SIGNED_OUT)

export const getMyAccount = async (ctx: ServiceContext): Promise<Result<MyAccount>> => {
  const allowed = requireSignedIn(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const [row] = await ctx.db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
      isAdmin: users.isAdmin,
      active: users.active,
      permissions: users.permissions,
      version: users.version,
      createdAt: users.createdAt,
    })
    .from(users)
    .where(eq(users.id, actor.id))
  if (!row || !row.active) return forbidden(SIGNED_OUT)
  const credential = await ctx.db
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, actor.id), eq(accounts.providerId, 'credential')))
  const { active: _active, ...account } = row
  return ok({ ...account, hasPassword: credential.length > 0 })
}

/** `input` = `{ name, version }`; versiunea e cea a contului, citită când s-a deschis pagina. */
export const updateMyName = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ name: string; version: number }>> => {
  const allowed = requireSignedIn(ctx)
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const version = idSchema.safeParse(source.version)
  if (!version.success) return invalid('Nu știm ce variantă a contului ai văzut. Reîncarcă pagina.')
  const parsed = accountNameSchema.safeParse({ name: source.name ?? '' })
  if (!parsed.success) return invalidInput(parsed.error)
  const name = parsed.data.name

  return ctx.db.transaction(async (tx): Promise<Result<{ name: string; version: number }>> => {
    const [current] = await tx
      .select({ name: users.name, active: users.active, version: users.version })
      .from(users)
      .where(eq(users.id, actor.id))
      .for('update')
    if (!current || !current.active) return forbidden(SIGNED_OUT)
    if (current.version !== version.data) return conflict(ACCOUNT_CONFLICT)
    if (current.name === name) return ok({ name, version: current.version })

    const [saved] = await tx
      .update(users)
      .set({ name, version: sql`${users.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(users.id, actor.id), eq(users.version, version.data)))
      .returning({ version: users.version })
    if (!saved) return conflict(ACCOUNT_CONFLICT)

    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'user',
      entityId: actor.id,
      action: 'update',
      summary: `Și-a schimbat numele: „${current.name}” → „${name}”.`,
      changes: { name: { from: current.name, to: name } },
      at: ctx.now,
    })
    return ok({ name, version: saved.version })
  })
}
