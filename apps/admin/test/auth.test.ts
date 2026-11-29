/**
 * Login-ul, prin handler-ul Better Auth (ca un browser), pe baza de test: înregistrare oprită, cont
 * oprit, linkuri de parolă de unică folosință, limita de încercări și IP-ul din spatele proxy-ului.
 * Colegii de probă: „Test local”, @example.com.
 */
import { randomBytes, randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { auditLog, rateLimits, sessions, users, verifications } from '@mateka/db/schema'
import { eq, like } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'

type AuthModule = typeof import('../src/lib/auth')
type Auth = ReturnType<AuthModule['createAuth']>

const ORIGIN = 'http://admin.test'
const PASSWORD = 'parola-de-test-123'

let db: Db
let authModule: AuthModule
let auth: Auth

/** Fiecare test are IP-ul lui, ca limitele de încercări să nu se amestece. */
let ipCounter = 0
const newIp = () => {
  ipCounter += 1
  return `10.77.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`
}

const post = (instance: Auth, path: string, body: unknown, headers: Record<string, string> = {}) =>
  instance.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
      body: JSON.stringify(body),
    }),
  )

const tokenFrom = (url: string) => new URL(url).pathname.split('/').pop()!

/** Un coleg cu parolă pusă prin linkul de parolă (cum intră și cei adevărați). */
const createUser = async (options: { active?: boolean } = {}) => {
  const id = randomUUID()
  const email = `test-${id.slice(0, 8)}@example.com`
  await db.insert(users).values({ id, name: 'Test local', email, emailVerified: true, role: 'vede', permissions: {} })
  const link = await authModule.createPasswordLink(email, { deliver: false })
  const reset = await post(auth, '/reset-password', { newPassword: PASSWORD, token: tokenFrom(link!.url) }, { 'x-forwarded-for': newIp() })
  expect(reset.status).toBe(200)
  if (options.active === false) await db.update(users).set({ active: false }).where(eq(users.id, id))
  return { id, email }
}

const signIn = (instance: Auth, email: string, password: string, headers: Record<string, string>) =>
  post(instance, '/sign-in/email', { email, password }, headers)

beforeAll(async () => {
  process.env.DATABASE_URL = inject('databaseUrl')
  process.env.BETTER_AUTH_URL = ORIGIN
  process.env.BETTER_AUTH_SECRET = randomBytes(32).toString('base64url')
  delete process.env.RESEND_API_KEY
  delete process.env.CLIENT_IP_HEADER
  delete process.env.TRUSTED_PROXIES
  // Emailurile (fără Resend) și avertismentele Better Auth nu ne interesează aici.
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  authModule = await import('../src/lib/auth')
  auth = authModule.getAuth()
  db = (await import('@mateka/db')).getDb()
})

afterAll(async () => {
  vi.restoreAllMocks()
  await db.$client.end()
})

describe('rute oprite', () => {
  it('înregistrarea publică și schimbarea contului de către om răspund 404', async () => {
    const email = `signup-${randomUUID().slice(0, 8)}@example.com`
    const signUp = await post(auth, '/sign-up/email', { email, password: PASSWORD, name: 'Test local' })
    expect(signUp.status).toBe(404)
    expect(await db.select().from(users).where(eq(users.email, email))).toHaveLength(0)
    for (const path of ['/update-user', '/change-email', '/delete-user', '/sign-in/social', '/revoke-other-sessions', '/list-sessions']) {
      expect((await post(auth, path, {})).status, path).toBe(404)
    }
  })
})

describe('conturi oprite și linkuri de parolă', () => {
  it('un cont oprit nu poate intra (403) și nu primește sesiune', async () => {
    const user = await createUser({ active: false })
    const response = await signIn(auth, user.email, PASSWORD, { 'x-forwarded-for': newIp() })
    expect(response.status).toBe(403)
    expect(await response.json()).toMatchObject({ code: 'ACCOUNT_DISABLED' })
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0)
  })

  it('un link folosit o dată nu mai merge', async () => {
    const user = await createUser()
    const link = await authModule.createPasswordLink(user.email, { deliver: false })
    const ip = { 'x-forwarded-for': newIp() }
    expect((await post(auth, '/reset-password', { newPassword: 'alta-parola-1234', token: tokenFrom(link!.url) }, ip)).status).toBe(200)
    const again = await post(auth, '/reset-password', { newPassword: 'alta-parola-5678', token: tokenFrom(link!.url) }, ip)
    expect(again.status).toBe(400)
    expect(await again.json()).toMatchObject({ code: 'INVALID_TOKEN' })
  })

  it('parola nouă închide celelalte sesiuni și anulează celelalte linkuri', async () => {
    const user = await createUser()
    const ip = { 'x-forwarded-for': newIp() }
    expect((await signIn(auth, user.email, PASSWORD, ip)).status).toBe(200)
    expect((await signIn(auth, user.email, PASSWORD, ip)).status).toBe(200)
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(2)

    const first = await authModule.createPasswordLink(user.email, { deliver: false })
    const second = await authModule.createPasswordLink(user.email, { deliver: false })
    expect((await post(auth, '/reset-password', { newPassword: 'parola-noua-1234', token: tokenFrom(first!.url) }, ip)).status).toBe(200)

    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0)
    expect(await db.select().from(verifications).where(eq(verifications.value, user.id))).toHaveLength(0)
    const stale = await post(auth, '/reset-password', { newPassword: 'parola-noua-5678', token: tokenFrom(second!.url) }, ip)
    expect(stale.status).toBe(400)
    expect(await stale.json()).toMatchObject({ code: 'INVALID_TOKEN' })
  })

  it('„Schimbă parola” închide celelalte sesiuni chiar dacă browserul cere altfel și scrie în istoric', async () => {
    const user = await createUser()
    const ip = { 'x-forwarded-for': newIp() }
    const first = await signIn(auth, user.email, PASSWORD, ip)
    expect(first.status).toBe(200)
    expect((await signIn(auth, user.email, PASSWORD, ip)).status).toBe(200)
    const cookie = first.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ')
    const change = await post(
      auth,
      '/change-password',
      { currentPassword: PASSWORD, newPassword: 'parola-schimbata-123', revokeOtherSessions: false },
      { ...ip, cookie },
    )
    expect(change.status).toBe(200)
    // Rămâne doar sesiunea nouă, dată celui care a schimbat parola.
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(1)
    const history = await db.select().from(auditLog).where(eq(auditLog.entityId, user.id))
    expect(history.some((row) => row.summary.includes('parola'))).toBe(true)
  })

  it('„Am uitat parola” răspunde la fel pentru o adresă cu cont, fără cont sau cu cont oprit', async () => {
    const known = await createUser()
    const inactive = await createUser({ active: false })
    const answers = await Promise.all(
      [known.email, `nimeni-${randomUUID().slice(0, 8)}@example.com`, inactive.email].map(async (email) => {
        const response = await post(auth, '/request-password-reset', { email, redirectTo: '/parola-noua' }, { 'x-forwarded-for': newIp() })
        return { status: response.status, body: await response.text() }
      }),
    )
    expect(answers[0]!.status).toBe(200)
    expect(answers[1]).toEqual(answers[0])
    expect(answers[2]).toEqual(answers[0])
  })
})

describe('limita de încercări', () => {
  it('a 11-a intrare într-un minut de pe același IP primește 429; alt IP nu', async () => {
    const user = await createUser()
    const ip = { 'x-forwarded-for': newIp() }
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      expect((await signIn(auth, user.email, 'gresita-gresita', ip)).status, `încercarea ${attempt}`).toBe(401)
    }
    expect((await signIn(auth, user.email, PASSWORD, ip)).status).toBe(429)
    expect((await signIn(auth, user.email, PASSWORD, { 'x-forwarded-for': newIp() })).status).toBe(200)
  })

  it('x-forwarded-for cu mai multe adrese: contează ultima care nu e a unui proxy de-al nostru', async () => {
    const user = await createUser()
    const client = newIp()
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      await signIn(auth, user.email, 'gresita-gresita', { 'x-forwarded-for': client })
    }
    // Ce scrie clientul în față nu-l scapă de limită...
    expect((await signIn(auth, user.email, PASSWORD, { 'x-forwarded-for': `6.6.6.6, ${client}` })).status).toBe(429)
    // ...și nici proxy-ul local adăugat la sfârșit.
    expect((await signIn(auth, user.email, PASSWORD, { 'x-forwarded-for': `${client}, 127.0.0.1` })).status).toBe(429)
    // Un client diferit, în spatele aceluiași proxy, are limita lui.
    expect((await signIn(auth, user.email, PASSWORD, { 'x-forwarded-for': `${client}, ${newIp()}` })).status).toBe(200)
  })

  it('TRUSTED_PROXIES și CLIENT_IP_HEADER schimbă de unde se ia IP-ul', async () => {
    const user = await createUser()
    const keysFor = async (ip: string) =>
      (await db.select({ key: rateLimits.key }).from(rateLimits).where(like(rateLimits.key, `${ip}|%`))).length

    process.env.TRUSTED_PROXIES = '192.0.2.10'
    const behindProxy = authModule.createAuth()
    const viaProxy = newIp()
    await signIn(behindProxy, user.email, 'gresita-gresita', { 'x-forwarded-for': `${viaProxy}, 192.0.2.10` })
    expect(await keysFor(viaProxy)).toBe(1)
    expect(await keysFor('192.0.2.10')).toBe(0)
    delete process.env.TRUSTED_PROXIES

    process.env.CLIENT_IP_HEADER = 'X-Real-IP'
    const realIp = authModule.createAuth()
    const real = newIp()
    const spoofed = newIp()
    await signIn(realIp, user.email, 'gresita-gresita', { 'x-real-ip': real, 'x-forwarded-for': spoofed })
    expect(await keysFor(real)).toBe(1)
    expect(await keysFor(spoofed)).toBe(0)
    delete process.env.CLIENT_IP_HEADER
  })
})

describe('pornirea', () => {
  it('refuză un BETTER_AUTH_SECRET lipsă sau scurt', () => {
    const previous = process.env.BETTER_AUTH_SECRET
    try {
      process.env.BETTER_AUTH_SECRET = 'prea-scurt'
      expect(() => authModule.createAuth()).toThrow(/prea scurt/)
      delete process.env.BETTER_AUTH_SECRET
      expect(() => authModule.createAuth()).toThrow(/Lipsește BETTER_AUTH_SECRET/)
    } finally {
      process.env.BETTER_AUTH_SECRET = previous
    }
  })
})
