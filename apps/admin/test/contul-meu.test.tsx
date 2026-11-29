/**
 * Contul meu: pagina merge pentru orice coleg care poate intra (chiar fără niciun drept), iar parola se
 * schimbă prin Better Auth (`/change-password`), ca din browser: parola de acum greșită e refuzată,
 * limita de încercări se aplică, iar după schimbare celelalte sesiuni se închid, linkurile de parolă
 * vechi nu mai merg și rămâne istoricul (hook-ul din src/lib/auth.ts → `passwordChanged`).
 */
import { randomBytes } from 'node:crypto'

import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import type { Db } from '@mateka/db'
import { auditLog, sessions, users } from '@mateka/db/schema'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'

let db: Db
let current: Actor | null = null

vi.mock('@/lib/session', () => ({
  requireActor: async () => {
    if (!current) throw new Error('NEXT_REDIRECT')
    return current
  },
  getActor: async () => current,
  serviceContext: async () => createContext(db, current),
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT')
  },
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

const ORIGIN = 'http://admin.test'
const PASSWORD = 'parola-de-test-123'
let ipCounter = 0
const newIp = () => {
  ipCounter += 1
  return `10.99.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`
}

type AuthModule = typeof import('../src/lib/auth')
let authModule: AuthModule
let page: (typeof import('../src/app/(admin)/contul-meu/page'))['default']
let renameAction: (typeof import('../src/app/(admin)/contul-meu/actions'))['updateMyNameAction']

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  authModule.getAuth().handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': newIp(), ...headers },
      body: JSON.stringify(body),
    }),
  )

const cookieFrom = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')

const tokenFrom = (url: string) => new URL(url).pathname.split('/').pop()!

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = crypto.randomUUID()
  const [row] = await db
    .insert(users)
    .values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...permissionsForRole(role) })
    .returning()
  return { id, name: row!.name, email: row!.email, isAdmin: row!.isAdmin, active: true, role: row!.role, permissions: row!.permissions }
}

/** Un coleg cu parola pusă prin link, cum intră și cei adevărați. */
const userWithPassword = async () => {
  const actor = await actorWith('vanzari')
  const link = await authModule.createPasswordLink(actor.email, { deliver: false })
  expect((await post('/reset-password', { newPassword: PASSWORD, token: tokenFrom(link!.url) })).status).toBe(200)
  return actor
}

beforeAll(async () => {
  process.env.DATABASE_URL = inject('databaseUrl')
  process.env.BETTER_AUTH_URL = ORIGIN
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('base64url')
  delete process.env.RESEND_API_KEY
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  db = (await import('@mateka/db')).getDb()
  authModule = await import('../src/lib/auth')
  page = (await import('../src/app/(admin)/contul-meu/page')).default
  renameAction = (await import('../src/app/(admin)/contul-meu/actions')).updateMyNameAction
})

afterAll(async () => {
  vi.restoreAllMocks()
  await db.$client.end()
})

describe('/contul-meu', () => {
  it('merge pentru orice coleg care poate intra, chiar fără niciun drept; fără cont, la login', async () => {
    for (const role of ['altfel', 'vede', 'admin'] as const) {
      current = await actorWith(role)
      await expect(page(), role).resolves.toBeTruthy()
    }
    current = null
    await expect(page()).rejects.toThrow('NEXT_REDIRECT')
  })

  it('numele se schimbă prin acțiune, cu versiune', async () => {
    current = await actorWith('vede')
    expect(await renameAction({ name: 'Ion Test', version: 1 })).toEqual({ ok: true, data: { name: 'Ion Test', version: 2 } })
    const stale = await renameAction({ name: 'Alt nume', version: 1 })
    expect(stale.ok).toBe(false)
    current = null
    const anonymous = await renameAction({ name: 'Nimeni', version: 1 })
    expect(anonymous.ok).toBe(false)
    if (!anonymous.ok) expect(anonymous.error.code).toBe('forbidden')
  })
})

describe('schimbarea parolei prin Better Auth', () => {
  it('parola de acum greșită: 400 INVALID_PASSWORD; prea scurtă: PASSWORD_TOO_SHORT', async () => {
    const user = await userWithPassword()
    const cookie = cookieFrom(await post('/sign-in/email', { email: user.email, password: PASSWORD }))
    const wrong = await post('/change-password', { currentPassword: 'gresita-gresita', newPassword: 'parola-noua-1234' }, { cookie })
    expect(wrong.status).toBe(400)
    expect(await wrong.json()).toMatchObject({ code: 'INVALID_PASSWORD' })
    const short = await post('/change-password', { currentPassword: PASSWORD, newPassword: 'scurta' }, { cookie })
    expect(short.status).toBe(400)
    expect(await short.json()).toMatchObject({ code: 'PASSWORD_TOO_SHORT' })
    // Fără cont: 401.
    expect((await post('/change-password', { currentPassword: PASSWORD, newPassword: 'parola-noua-1234' })).status).toBe(401)
  })

  it('după schimbare: celelalte sesiuni se închid, linkurile vechi nu mai merg, rămâne istoricul', async () => {
    const user = await userWithPassword()
    const here = cookieFrom(await post('/sign-in/email', { email: user.email, password: PASSWORD }))
    await post('/sign-in/email', { email: user.email, password: PASSWORD })
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(2)
    // Un link de „Am uitat parola” cerut înainte (poate de altcineva).
    const pending = await authModule.createPasswordLink(user.email, { deliver: false })

    const changed = await post(
      '/change-password',
      { currentPassword: PASSWORD, newPassword: 'parola-noua-1234', revokeOtherSessions: true },
      { cookie: here },
    )
    expect(changed.status).toBe(200)
    // Rămâne doar sesiunea nouă, dată acestui browser.
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(1)
    expect(cookieFrom(changed)).toMatch(/mateka-admin\.session_token=/)

    const stale = await post('/reset-password', { newPassword: 'alta-parola-5678', token: tokenFrom(pending!.url) })
    expect(stale.status).toBe(400)
    expect(await stale.json()).toMatchObject({ code: 'INVALID_TOKEN' })

    const audit = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'user'), eq(auditLog.entityId, user.id), eq(auditLog.summary, 'Și-a schimbat parola.')))
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorId: user.id, action: 'update' })

    expect((await post('/sign-in/email', { email: user.email, password: PASSWORD })).status).toBe(401)
    expect((await post('/sign-in/email', { email: user.email, password: 'parola-noua-1234' })).status).toBe(200)
  })

  it('o parolă greșită nu lasă istoric și nu anulează linkurile', async () => {
    const user = await userWithPassword()
    const cookie = cookieFrom(await post('/sign-in/email', { email: user.email, password: PASSWORD }))
    const pending = await authModule.createPasswordLink(user.email, { deliver: false })
    await post('/change-password', { currentPassword: 'gresita-gresita', newPassword: 'parola-noua-1234' }, { cookie })
    const audit = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entityId, user.id), eq(auditLog.summary, 'Și-a schimbat parola.')))
    expect(audit).toHaveLength(0)
    expect((await post('/reset-password', { newPassword: 'alta-parola-5678', token: tokenFrom(pending!.url) })).status).toBe(200)
  })

  it('limita de încercări: a 4-a în 10 secunde, de pe același calculator, primește 429', async () => {
    const user = await userWithPassword()
    const ip = newIp()
    const cookie = cookieFrom(await post('/sign-in/email', { email: user.email, password: PASSWORD }))
    const statuses: number[] = []
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      const response = await post(
        '/change-password',
        { currentPassword: 'gresita-gresita', newPassword: 'parola-noua-1234' },
        { cookie, 'x-forwarded-for': ip },
      )
      statuses.push(response.status)
    }
    expect(statuses).toEqual([400, 400, 400, 429])
  })
})
