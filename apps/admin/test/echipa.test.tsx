/**
 * Echipa în admin: paginile răspund 404 oricui nu e administrator, acțiunile răspund `forbidden`, iar
 * drumul întreg merge prin Better Auth: coleg nou → link de parolă (arătat pe ecran, fără Resend) →
 * își pune parola → intră → „Poate intra” = nu → sesiunea lui nu mai e bună și nu mai poate intra.
 * Sesiunea paginilor e înlocuită (ca în module-page.test.tsx); login-ul e cel adevărat.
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
let ipCounter = 0
const newIp = () => {
  ipCounter += 1
  return `10.88.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`
}

type AuthModule = typeof import('../src/lib/auth')
let authModule: AuthModule
let actions: typeof import('../src/app/(admin)/echipa/actions')
let pages: {
  layout: (typeof import('../src/app/(admin)/echipa/layout'))['default']
  index: (typeof import('../src/app/(admin)/echipa/page'))['default']
  member: (typeof import('../src/app/(admin)/echipa/[id]/page'))['default']
  create: (typeof import('../src/app/(admin)/echipa/nou/page'))['default']
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  authModule.getAuth().handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, 'x-forwarded-for': newIp(), ...headers },
      body: JSON.stringify(body),
    }),
  )

const getSession = (cookie: string) =>
  authModule.getAuth().handler(new Request(`${ORIGIN}/api/auth/get-session`, { headers: { cookie, origin: ORIGIN } }))

/** `nume=valoare` din Set-Cookie, ca un browser. */
const cookieFrom = (response: Response) =>
  response.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')

const actorFor = async (role: TeamRole, active = true): Promise<Actor> => {
  const id = crypto.randomUUID()
  const preset = permissionsForRole(role)
  const [row] = await db
    .insert(users)
    .values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, active, ...preset })
    .returning()
  return { id, name: row!.name, email: row!.email, isAdmin: row!.isAdmin, active: row!.active, role: row!.role, permissions: row!.permissions }
}

beforeAll(async () => {
  process.env.DATABASE_URL = inject('databaseUrl')
  process.env.BETTER_AUTH_URL = ORIGIN
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('base64url')
  delete process.env.RESEND_API_KEY
  // Emailul care nu pleacă (fără Resend) și avertismentele Better Auth nu ne interesează aici.
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  db = (await import('@mateka/db')).getDb()
  authModule = await import('../src/lib/auth')
  actions = await import('../src/app/(admin)/echipa/actions')
  pages = {
    layout: (await import('../src/app/(admin)/echipa/layout')).default,
    index: (await import('../src/app/(admin)/echipa/page')).default,
    member: (await import('../src/app/(admin)/echipa/[id]/page')).default,
    create: (await import('../src/app/(admin)/echipa/nou/page')).default,
  }
})

afterAll(async () => {
  vi.restoreAllMocks()
  await db.$client.end()
})

const form = (overrides: Record<string, unknown> = {}) => ({
  name: 'Test local',
  email: `coleg-${crypto.randomUUID().slice(0, 8)}@example.com`,
  role: 'vanzari',
  permissions: {},
  ...overrides,
})

describe('cine vede Echipa', () => {
  it('oricine nu e administrator primește 404 pe toate paginile Echipei', async () => {
    const someone = await actorFor('vede')
    for (const role of ['vanzari', 'depozit', 'vede', 'altfel'] as const) {
      current = await actorFor(role)
      await expect(pages.layout({ children: null }), role).rejects.toThrow('NEXT_NOT_FOUND')
      await expect(pages.index(), role).rejects.toThrow('NEXT_NOT_FOUND')
      await expect(pages.member({ params: Promise.resolve({ id: someone.id }) }), role).rejects.toThrow('NEXT_NOT_FOUND')
      await expect(pages.create(), role).rejects.toThrow('NEXT_NOT_FOUND')
    }
  })

  it('administratorul vede lista și colegul; un coleg care nu există dă 404', async () => {
    current = await actorFor('admin')
    const someone = await actorFor('vede')
    await expect(pages.layout({ children: null })).resolves.toBeTruthy()
    await expect(pages.member({ params: Promise.resolve({ id: someone.id }) })).resolves.toBeTruthy()
    await expect(pages.member({ params: Promise.resolve({ id: 'nu-exista' }) })).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(pages.member({ params: Promise.resolve({ id: '%zz' }) })).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('acțiunile răspund forbidden unui coleg care nu e administrator și nu scriu nimic', async () => {
    current = await actorFor('vede')
    const target = await actorFor('vanzari')
    const values = form()
    for (const result of [
      await actions.createTeamMemberAction(values),
      await actions.updateTeamMemberAction({ ...form({ role: 'admin' }), id: target.id, version: 1 }),
      await actions.setTeamMemberActiveAction({ id: target.id, version: 1, active: false }),
      await actions.deleteTeamMemberAction({ id: target.id, version: 1 }),
      await actions.sendPasswordLinkAction({ id: target.id }),
    ]) {
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
    expect(await db.select().from(users).where(eq(users.email, values.email))).toHaveLength(0)
    expect((await db.select().from(users).where(eq(users.id, target.id)))[0]).toMatchObject({ active: true, isAdmin: false, version: 1 })
  })
})

describe('de la cont nou la „Nu mai poate intra”', () => {
  it('linkul arătat pe ecran merge; oprirea închide sesiunea și blochează intrarea', async () => {
    current = await actorFor('admin')
    const values = form({ role: 'depozit' })
    const created = await actions.createTeamMemberAction(values)
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const { id, link, linkError } = created.data
    expect(linkError).toBeNull()
    // Fără RESEND_API_KEY emailul nu pleacă, deci linkul se întoarce, ca administratorul să i-l dea.
    expect(link).toMatchObject({ email: values.email, delivered: false })
    expect(link!.url).toMatch(/\/reset-password\/[^/?]+\?callbackURL=%2Fparola-noua$/)
    const audit = await db.select().from(auditLog).where(and(eq(auditLog.entity, 'user'), eq(auditLog.entityId, id)))
    expect(audit.map((row) => row.action).sort()).toEqual(['create', 'invite'])

    const token = new URL(link!.url!).pathname.split('/').pop()!
    expect((await post('/reset-password', { newPassword: 'parola-colegului-1', token })).status).toBe(200)
    const signIn = await post('/sign-in/email', { email: values.email, password: 'parola-colegului-1' })
    expect(signIn.status).toBe(200)
    const cookie = cookieFrom(signIn)
    expect(await (await getSession(cookie)).json()).toMatchObject({ user: { id } })

    // Un link nou, din butonul „Trimite-i link…”, apoi oprirea: și linkul, și sesiunea dispar.
    const again = await actions.sendPasswordLinkAction({ id })
    expect(again.ok && again.data.url).toBeTruthy()
    const [row] = await db.select({ version: users.version }).from(users).where(eq(users.id, id))
    const off = await actions.setTeamMemberActiveAction({ id, version: row!.version, active: false })
    expect(off.ok && off.data.endedSessions).toBe(1)

    expect(await (await getSession(cookie)).json()).toBeNull()
    expect(await db.select().from(sessions).where(eq(sessions.userId, id))).toHaveLength(0)
    const staleToken = new URL((again.ok && again.data.url) || 'http://x/y').pathname.split('/').pop()!
    expect((await post('/reset-password', { newPassword: 'alta-parola-1234', token: staleToken })).status).toBe(400)
    const blocked = await post('/sign-in/email', { email: values.email, password: 'parola-colegului-1' })
    expect(blocked.status).toBe(403)
    expect(await blocked.json()).toMatchObject({ code: 'ACCOUNT_DISABLED' })

    // Unui cont oprit nu i se mai face link.
    const refused = await actions.sendPasswordLinkAction({ id })
    expect(refused.ok).toBe(false)
  })
})

describe('linkuri și rute Better Auth', () => {
  it('al doilea link îl anulează pe primul (prin Better Auth, ca din browser)', async () => {
    current = await actorFor('admin')
    const values = form()
    const created = await actions.createTeamMemberAction(values)
    if (!created.ok || !created.data.link?.url) throw new Error('n-a mers adăugarea')
    const second = await actions.sendPasswordLinkAction({ id: created.data.id })
    if (!second.ok || !second.data.url) throw new Error('n-a mers linkul')
    const tokenOf = (url: string) => new URL(url).pathname.split('/').pop()!

    const stale = await post('/reset-password', { newPassword: 'parola-colegului-1', token: tokenOf(created.data.link.url) })
    expect(stale.status).toBe(400)
    expect(await stale.json()).toMatchObject({ code: 'INVALID_TOKEN' })
    expect((await post('/reset-password', { newPassword: 'parola-colegului-1', token: tokenOf(second.data.url) })).status).toBe(200)
  })

  it('/update-user cu isAdmin în corp rămâne 404 și nu schimbă nimic', async () => {
    current = await actorFor('admin')
    const values = form({ role: 'vede' })
    const created = await actions.createTeamMemberAction(values)
    if (!created.ok || !created.data.link?.url) throw new Error('n-a mers adăugarea')
    const token = new URL(created.data.link.url).pathname.split('/').pop()!
    expect((await post('/reset-password', { newPassword: 'parola-colegului-1', token })).status).toBe(200)
    const cookie = cookieFrom(await post('/sign-in/email', { email: values.email, password: 'parola-colegului-1' }))

    const response = await post('/update-user', { name: 'Șef', isAdmin: true, role: 'admin', permissions: {} }, { cookie })
    expect(response.status).toBe(404)
    expect((await db.select().from(users).where(eq(users.id, created.data.id)))[0]).toMatchObject({
      name: 'Test local',
      role: 'vede',
      isAdmin: false,
      version: 1,
    })
  })
})
