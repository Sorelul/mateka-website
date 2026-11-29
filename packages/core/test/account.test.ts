/**
 * Contul meu: oricine poate intra își vede contul și își schimbă numele (cu versiune și istoric);
 * după schimbarea parolei (`passwordChanged`, din hook-ul Better Auth) linkurile vechi nu mai merg.
 * Plus `hasAuthoredWork`, folosit de Echipa ca să știe dacă un cont se poate șterge.
 */
import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { accounts, auditLog, users, verifications } from '@mateka/db/schema'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { passwordChangeErrorMessage, passwordChangeSchema } from '../src/forms/account'
import { ACCOUNT_CONFLICT, getMyAccount, updateMyName } from '../src/services/account'
import { hasAuthoredWork, passwordChanged } from '../src/users'
import { contextFor, createTestUser, testDb } from './helpers'

let db: Db

const auditFor = (id: string) =>
  db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'user'), eq(auditLog.entityId, id)))
    .orderBy(auditLog.id)

beforeAll(() => {
  db = testDb()
})

afterAll(async () => {
  await db.$client.end()
})

describe('contul meu', () => {
  it('oricine poate intra își vede contul, chiar fără niciun drept', async () => {
    const nobody = await createTestUser(db, { role: 'altfel' })
    const result = await getMyAccount(contextFor(db, nobody))
    expect(result.ok && result.data).toMatchObject({ id: nobody.id, role: 'altfel', isAdmin: false, permissions: {}, hasPassword: false, version: 1 })

    await db.insert(accounts).values({ accountId: nobody.id, providerId: 'credential', userId: nobody.id, password: 'hash' })
    const again = await getMyAccount(contextFor(db, nobody))
    expect(again.ok && again.data.hasPassword).toBe(true)
  })

  it('fără cont sau cu contul oprit: forbidden', async () => {
    const stopped = await createTestUser(db, { role: 'vede', active: false })
    for (const actor of [null, stopped, { ...stopped, active: true }]) {
      const result = await getMyAccount(contextFor(db, actor))
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
      const rename = await updateMyName(contextFor(db, actor), { name: 'Alt nume', version: 1 })
      expect(rename.ok).toBe(false)
    }
  })
})

describe('numele', () => {
  it('se schimbă, cu versiune și istoric; versiunea veche dă conflict', async () => {
    const me = await createTestUser(db, { role: 'vanzari' })
    const ctx = contextFor(db, me)
    expect(await updateMyName(ctx, { name: '  Maria Pop  ', version: 1 })).toEqual({ ok: true, data: { name: 'Maria Pop', version: 2 } })
    const [row] = await db.select().from(users).where(eq(users.id, me.id))
    expect(row).toMatchObject({ name: 'Maria Pop', version: 2, role: 'vanzari' })
    const audit = await auditFor(me.id)
    expect(audit.at(-1)).toMatchObject({ actorId: me.id, action: 'update', summary: 'Și-a schimbat numele: „Test local” → „Maria Pop”.' })

    expect(await updateMyName(ctx, { name: 'Altceva', version: 1 })).toEqual({ ok: false, error: { code: 'conflict', message: ACCOUNT_CONFLICT } })
    // Același nume: nimic nou.
    expect(await updateMyName(ctx, { name: 'Maria Pop', version: 2 })).toEqual({ ok: true, data: { name: 'Maria Pop', version: 2 } })
    expect(await auditFor(me.id)).toHaveLength(audit.length)
  })

  it('un nume gol sau prea lung e refuzat; fără versiune: invalid', async () => {
    const me = await createTestUser(db)
    const ctx = contextFor(db, me)
    const empty = await updateMyName(ctx, { name: '   ', version: 1 })
    expect(empty.ok).toBe(false)
    if (!empty.ok) expect(empty.error.fields).toEqual({ name: 'Scrie numele.' })
    const long = await updateMyName(ctx, { name: 'x'.repeat(101), version: 1 })
    expect(long.ok).toBe(false)
    const noVersion = await updateMyName(ctx, { name: 'Ion' })
    expect(noVersion.ok).toBe(false)
    if (!noVersion.ok) expect(noVersion.error.code).toBe('invalid')
  })
})

describe('parola', () => {
  it('după schimbarea parolei, linkurile de parolă nefolosite nu mai merg și rămâne istoricul', async () => {
    const me = await createTestUser(db)
    const other = await createTestUser(db)
    for (const id of [me.id, me.id, other.id]) {
      await db.insert(verifications).values({ identifier: `reset-password:${randomUUID()}`, value: id, expiresAt: new Date(Date.now() + 86_400_000) })
    }
    await passwordChanged(db, me.id, new Date('2026-11-29T12:30:00Z'))
    expect(await db.select().from(verifications).where(eq(verifications.value, me.id))).toHaveLength(0)
    expect(await db.select().from(verifications).where(eq(verifications.value, other.id))).toHaveLength(1)
    expect((await auditFor(me.id)).at(-1)).toMatchObject({ actorId: me.id, action: 'update', summary: 'Și-a schimbat parola.' })
  })

  it('formularul: cel puțin 10 caractere, la fel de două ori, altă parolă decât cea veche', () => {
    const errors = (values: Record<string, string>) => {
      const parsed = passwordChangeSchema.safeParse(values)
      return parsed.success ? {} : Object.fromEntries(parsed.error.issues.map((i) => [i.path.join('.'), i.message]))
    }
    expect(errors({ currentPassword: '', newPassword: 'scurta', repeat: 'alta' })).toMatchObject({
      currentPassword: 'Scrie parola pe care o ai acum.',
      newPassword: 'Parola nouă trebuie să aibă cel puțin 10 caractere.',
    })
    expect(errors({ currentPassword: 'veche-1234', newPassword: 'noua-noua-123', repeat: 'noua-noua-124' })).toEqual({
      repeat: 'Cele două parole noi nu sunt la fel. Scrie-le din nou.',
    })
    expect(errors({ currentPassword: 'aceeasi-123', newPassword: 'aceeasi-123', repeat: 'aceeasi-123' })).toEqual({
      newPassword: 'Parola nouă e la fel cu cea de acum. Alege alta.',
    })
    expect(passwordChangeErrorMessage({ code: 'INVALID_PASSWORD' }).field).toBe('currentPassword')
    expect(passwordChangeErrorMessage({ status: 429 }).message).toMatch(/Așteaptă 10 secunde/)
  })
})

describe('hasAuthoredWork', () => {
  it('un cont nou n-a lăsat nimic; după un rând în istoric, da', async () => {
    const user = await createTestUser(db)
    expect(await hasAuthoredWork(db, user.id)).toBe(false)
    await db.insert(auditLog).values({ actorId: user.id, entity: 'user', entityId: user.id, action: 'update', summary: 'Test.' })
    expect(await hasAuthoredWork(db, user.id)).toBe(true)
  })
})
