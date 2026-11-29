import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { outbox, sessions, users, verifications } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { enqueue, REVALIDATE_HEADERS, revalidateSite, verifyRevalidateSignature } from '../src/outbox'
import { deactivateUser, endPasswordLinks, endSessions, loadActor, touchLastSeen } from '../src/users'
import { createTestUser, testDb } from './helpers'

let db: Db

beforeAll(() => {
  db = testDb()
})

afterAll(async () => {
  await db.$client.end()
})

/** Un link de parolă, cum îl scrie Better Auth: `reset-password:<cod>`, valoarea = id-ul contului. */
const addResetLink = (userId: string) =>
  db.insert(verifications).values({
    identifier: `reset-password:${randomUUID()}`,
    value: userId,
    expiresAt: new Date(Date.now() + 86_400_000),
  })

const addSession = (userId: string) =>
  db.insert(sessions).values({
    token: randomUUID(),
    userId,
    expiresAt: new Date(Date.now() + 86_400_000),
  })

describe('loadActor', () => {
  it('întoarce colegul activ, cu drepturile din bază', async () => {
    const user = await createTestUser(db, { role: 'vanzari' })
    const actor = await loadActor(db, user.id)
    expect(actor).toMatchObject({ id: user.id, role: 'vanzari', isAdmin: false, active: true })
    expect(actor?.permissions.cereri).toEqual({ read: true, create: true, update: true })
  })

  it('un cont oprit e refuzat (null), la fel unul care nu există', async () => {
    const inactive = await createTestUser(db, { role: 'admin', active: false })
    expect(await loadActor(db, inactive.id)).toBeNull()
    expect(await loadActor(db, 'nu-exista')).toBeNull()
  })

  it('recitește la fiecare cerere: drepturile schimbate se văd imediat', async () => {
    const user = await createTestUser(db, { role: 'vede' })
    await db.update(users).set({ permissions: {} }).where(eq(users.id, user.id))
    expect((await loadActor(db, user.id))?.permissions).toEqual({})
  })
})

describe('oprirea unui cont', () => {
  it('închide toate sesiunile și contul nu mai trece de loadActor', async () => {
    const user = await createTestUser(db, { role: 'depozit' })
    await addSession(user.id)
    await addSession(user.id)
    await addResetLink(user.id)
    const result = await db.transaction((tx) => deactivateUser(tx, user.id, new Date()))
    expect(result).toEqual({ endedSessions: 2, endedPasswordLinks: 1 })
    expect(await db.select().from(sessions).where(eq(sessions.userId, user.id))).toHaveLength(0)
    expect(await db.select().from(verifications).where(eq(verifications.value, user.id))).toHaveLength(0)
    expect(await loadActor(db, user.id)).toBeNull()
  })

  it('endPasswordLinks anulează doar linkurile de parolă ale contului', async () => {
    const user = await createTestUser(db)
    const other = await createTestUser(db)
    await addResetLink(user.id)
    await addResetLink(user.id)
    await addResetLink(other.id)
    // Alt fel de cod, cu aceeași valoare: nu e link de parolă, rămâne.
    await db.insert(verifications).values({ identifier: `alt-cod:${randomUUID()}`, value: user.id, expiresAt: new Date(Date.now() + 60_000) })
    expect(await endPasswordLinks(db, user.id)).toBe(2)
    expect(await db.select().from(verifications).where(eq(verifications.value, user.id))).toHaveLength(1)
    expect(await db.select().from(verifications).where(eq(verifications.value, other.id))).toHaveLength(1)
  })

  it('endSessions numără sesiunile închise', async () => {
    const user = await createTestUser(db)
    await addSession(user.id)
    expect(await endSessions(db, user.id)).toBe(1)
    expect(await endSessions(db, user.id)).toBe(0)
  })

  it('„ultima intrare” se scrie cel mult o dată la 5 minute', async () => {
    const user = await createTestUser(db)
    const first = new Date('2026-11-29T10:00:00Z')
    await touchLastSeen(db, user.id, first)
    await touchLastSeen(db, user.id, new Date('2026-11-29T10:03:00Z'))
    let [row] = await db.select({ lastSeenAt: users.lastSeenAt }).from(users).where(eq(users.id, user.id))
    expect(row!.lastSeenAt).toEqual(first)
    await touchLastSeen(db, user.id, new Date('2026-11-29T10:06:00Z'))
    ;[row] = await db.select({ lastSeenAt: users.lastSeenAt }).from(users).where(eq(users.id, user.id))
    expect(row!.lastSeenAt).toEqual(new Date('2026-11-29T10:06:00Z'))
  })
})

describe('anunțul către site și coada', () => {
  const payload = { paths: ['/catalog'], tags: [`test-${randomUUID()}`] }
  const now = new Date('2026-11-29T12:30:00Z')

  it('fără SITE_REVALIDATE_URL nu face nimic', async () => {
    expect(await revalidateSite(db, payload, { url: '' })).toBe('skipped')
  })

  it('trimite semnat; site-ul poate verifica semnătura', async () => {
    let seen: { body: string; timestamp: string | null; signature: string | null } | null = null
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const headers = new Headers(init.headers)
      seen = {
        body: String(init.body),
        timestamp: headers.get(REVALIDATE_HEADERS.timestamp),
        signature: headers.get(REVALIDATE_HEADERS.signature),
      }
      return new Response('{}', { status: 200 })
    }) as typeof fetch
    const status = await revalidateSite(db, payload, { url: 'http://site.test/api/revalidate', secret: 's3cret', now, fetch: fakeFetch })
    expect(status).toBe('sent')
    expect(seen).not.toBeNull()
    const sent = seen!
    expect(verifyRevalidateSignature({ secret: 's3cret', ...sent, now })).toBe(true)
    expect(verifyRevalidateSignature({ secret: 'alt', ...sent, now })).toBe(false)
    expect(verifyRevalidateSignature({ secret: 's3cret', ...sent, body: `${sent.body} `, now })).toBe(false)
    expect(verifyRevalidateSignature({ secret: 's3cret', ...sent, now: new Date(now.getTime() + 600_000) })).toBe(false)
  })

  it('dacă site-ul nu răspunde, pune anunțul în coadă și nu aruncă', async () => {
    const failing = (async () => {
      throw new Error('site oprit')
    }) as typeof fetch
    const status = await revalidateSite(db, payload, { url: 'http://site.test/api/revalidate', secret: 's3cret', now, fetch: failing })
    expect(status).toBe('queued')
    const rows = await db.select().from(outbox).where(eq(outbox.kind, 'revalidate'))
    // jsonb își ordonează singur cheile, deci comparăm obiectele, nu textul.
    const row = rows.find((r) => (r.payload as { tags?: string[] }).tags?.[0] === payload.tags[0])
    expect(row?.payload).toEqual(payload)
    expect(row).toMatchObject({ attempts: 1, lastError: 'site oprit', doneAt: null })
    expect(row!.nextAttemptAt.getTime()).toBeGreaterThan(now.getTime())
  })

  it('nici fără secret nu aruncă', async () => {
    expect(await revalidateSite(db, payload, { url: 'http://site.test/api/revalidate', secret: '', now })).toBe('queued')
  })

  it('o lucrare pusă în coadă într-o tranzacție anulată nu rămâne', async () => {
    const marker = `rollback-${randomUUID()}`
    await expect(
      db.transaction(async (tx) => {
        await enqueue(tx, { kind: 'revalidate', payload: { tags: [marker] } })
        throw new Error('anulez')
      }),
    ).rejects.toThrow('anulez')
    const rows = await db.select().from(outbox)
    expect(rows.some((r) => JSON.stringify(r.payload).includes(marker))).toBe(false)
  })
})
