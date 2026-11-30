/**
 * Echipa: doar administratorii; presetările → drepturi; „Altfel” (bifele implică „Vede”); nimeni nu
 * se scoate singur, ultimul administrator activ rămâne; oprirea închide sesiunile și linkurile;
 * un cont care a lucrat nu se șterge. Colegii de probă: „Test local”, @example.com.
 */
import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { accounts, auditLog, customerNotes, customers, sessions, users, verifications } from '@mateka/db/schema'
import { and, eq, inArray, like, ne, sql } from 'drizzle-orm'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  differsFromPreset,
  rightsInWords,
  rightsToSave,
  sameRights,
  teamPermissions,
  toggleMatrix,
  withImpliedRead,
} from '../src/forms/team'
import type { Actor } from '../src/services/context'
import {
  createTeamMember,
  deleteTeamMember,
  getTeamMember,
  listTeam,
  sendTeamPasswordLink,
  setTeamMemberActive,
  TEAM_CONFLICT,
  TEAM_MESSAGES,
  updateTeamMember,
  type PasswordLinkMaker,
} from '../src/services/team'
import { contextFor, createTestUser, testDb, unique } from './helpers'

let db: Db
let admin: Actor

const email = () => `coleg-${randomUUID().slice(0, 8)}@example.com`

const form = (overrides: Record<string, unknown> = {}) => ({
  name: unique('Test local'),
  email: email(),
  role: 'vanzari',
  permissions: {},
  ...overrides,
})

const userRow = async (id: string) => (await db.select().from(users).where(eq(users.id, id)))[0]

const auditFor = (id: string) =>
  db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'user'), eq(auditLog.entityId, id)))
    .orderBy(auditLog.id)

const addSession = (userId: string) =>
  db.insert(sessions).values({ token: randomUUID(), userId, expiresAt: new Date(Date.now() + 86_400_000) })

const addResetLink = (userId: string) =>
  db.insert(verifications).values({
    identifier: `reset-password:${randomUUID()}`,
    value: userId,
    expiresAt: new Date(Date.now() + 86_400_000),
  })

/** Toți ceilalți administratori (lăsați de alte fișiere de test) devin „Doar se uită”. */
const onlyTheseAdmins = async (...keep: Actor[]) => {
  await db
    .update(users)
    .set({ isAdmin: false, role: 'vede', permissions: {} })
    .where(and(eq(users.isAdmin, true), sql`${users.id} NOT IN (${sql.join(keep.map((a) => sql`${a.id}`), sql`, `)})`))
}

const createdId = async (actor: Actor, values = form()) => {
  const result = await createTeamMember(contextFor(db, actor), values)
  if (!result.ok) throw new Error(`n-a mers adăugarea: ${result.error.message}`)
  return result.data.id
}

beforeAll(async () => {
  db = testDb()
  admin = await createTestUser(db, { role: 'admin' })
})

afterAll(async () => {
  await db.$client.end()
})

describe('drepturi', () => {
  it('fără cont, fără drept de administrator sau cu contul oprit: forbidden la orice', async () => {
    const everything = await createTestUser(db, {
      permissions: Object.fromEntries(
        ['cereri', 'clienti', 'produse', 'categorii', 'furnizori', 'setari', 'stoc', 'flota'].map((m) => [
          m,
          { read: true, create: true, update: true, delete: true },
        ]),
      ),
    })
    const link = vi.fn<PasswordLinkMaker>()
    for (const actor of [null, await createTestUser(db, { role: 'vede' }), everything, { ...admin, active: false }]) {
      const ctx = contextFor(db, actor)
      for (const result of [
        await listTeam(ctx),
        await getTeamMember(ctx, admin.id),
        await createTeamMember(ctx, form()),
        await updateTeamMember(ctx, { ...form(), id: admin.id, version: 1 }),
        await setTeamMemberActive(ctx, { id: admin.id, version: 1, active: false }),
        await deleteTeamMember(ctx, { id: admin.id, version: 1 }),
        await sendTeamPasswordLink(ctx, { id: admin.id }, link),
      ]) {
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.error.code).toBe('forbidden')
      }
    }
    expect(link).not.toHaveBeenCalled()
  })

  it('un administrator scos între timp (sesiunea încă îl crede administrator) nu mai poate schimba nimic', async () => {
    const stale = await createTestUser(db, { role: 'admin' })
    const target = await createdId(admin)
    await db.update(users).set({ isAdmin: false, role: 'vede' }).where(eq(users.id, stale.id))
    const ctx = contextFor(db, stale)
    const result = await updateTeamMember(ctx, { ...form({ role: 'admin' }), id: target, version: 1 })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('forbidden')
    expect((await userRow(target))!.isAdmin).toBe(false)
    const created = await createTeamMember(ctx, form())
    expect(created.ok).toBe(false)
  })
})

describe('presetări și „Altfel”', () => {
  it('fiecare presetare își scrie bifele; „admin” ține isAdmin', async () => {
    const expected = {
      vanzari: {
        isAdmin: false,
        permissions: {
          cereri: { read: true, create: true, update: true },
          clienti: { read: true, create: true, update: true },
          produse: { read: true },
          categorii: { read: true },
          stoc: { read: true },
        },
      },
      depozit: {
        isAdmin: false,
        permissions: {
          produse: { read: true, create: true, update: true, delete: true },
          categorii: { read: true, create: true, update: true, delete: true },
          furnizori: { read: true, create: true, update: true, delete: true },
          cereri: { read: true },
          stoc: { read: true, create: true, update: true, delete: true },
          flota: { read: true },
        },
      },
      vede: {
        isAdmin: false,
        permissions: {
          cereri: { read: true },
          clienti: { read: true },
          produse: { read: true },
          categorii: { read: true },
          furnizori: { read: true },
          setari: { read: true },
          stoc: { read: true },
          flota: { read: true },
        },
      },
      admin: { isAdmin: true, permissions: {} },
    } as const
    for (const [role, rights] of Object.entries(expected)) {
      // Bifele trimise la o presetare nu contează.
      const id = await createdId(admin, form({ role, permissions: { setari: { read: true, update: true } } }))
      const row = await userRow(id)
      expect(row, role).toMatchObject({ role, isAdmin: rights.isAdmin, active: true, emailVerified: true })
      expect(row!.permissions, role).toEqual(rights.permissions)
    }
  })

  it('„Altfel”: Adaugă / Schimbă / Șterge pun singure „Vede”; bifele fără sens dispar', async () => {
    const id = await createdId(
      admin,
      form({
        role: 'altfel',
        permissions: {
          cereri: { update: true },
          clienti: { delete: true, read: false },
          produse: { read: false },
          // „Date de pe site” nu se adaugă și nu se șterg.
          setari: { create: true, delete: true },
        },
      }),
    )
    expect((await userRow(id))!.permissions).toEqual({
      cereri: { read: true, update: true },
      clienti: { read: true, delete: true },
    })
  })

  it('formularul: bifa „Vadă” scoasă golește rândul, alta o pune', () => {
    let rights = toggleMatrix({}, 'cereri', 'update', true)
    expect(rights).toEqual({ cereri: { read: true, update: true } })
    rights = toggleMatrix(rights, 'cereri', 'update', false)
    expect(rights).toEqual({ cereri: { read: true } })
    rights = toggleMatrix(toggleMatrix(rights, 'cereri', 'delete', true), 'cereri', 'read', false)
    expect(rights).toEqual({})
    expect(withImpliedRead({ furnizori: { create: true }, setari: { delete: true } })).toEqual({
      furnizori: { read: true, create: true },
    })
  })

  it('drepturile în cuvinte', () => {
    expect(rightsInWords({ isAdmin: false, permissions: { cereri: { read: true, create: true, update: true }, setari: { read: true } } })).toEqual([
      { module: 'cereri', label: 'Cereri', text: 'vede, adaugă și schimbă.' },
      { module: 'setari', label: 'Date de pe site', text: 'vede.' },
    ])
    expect(rightsInWords({ isAdmin: true, permissions: {} })).toHaveLength(1)
    expect(rightsInWords({ isAdmin: false, permissions: {} })).toEqual([])
  })
})

describe('adăugare', () => {
  it('emailul cu litere mici și fără spații; istoric; fără parolă până la link', async () => {
    const address = email()
    const id = await createdId(admin, form({ name: '  Maria Test  ', email: `  ${address.toUpperCase()} ` }))
    expect(await userRow(id)).toMatchObject({ name: 'Maria Test', email: address, version: 1 })
    const audit = await auditFor(id)
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ actorId: admin.id, action: 'create', summary: 'A făcut cont pentru „Maria Test” (Vânzări).' })

    const listed = await listTeam(contextFor(db, admin))
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.data.items.find((item) => item.id === id)).toMatchObject({ hasPassword: false, isSelf: false, active: true })
    expect(listed.data.items.find((item) => item.id === admin.id)?.isSelf).toBe(true)
  })

  it('același email (alte litere mari) e refuzat, cu mesaj pe câmp', async () => {
    const address = email()
    await createdId(admin, form({ email: address }))
    const again = await createTeamMember(contextFor(db, admin), form({ email: address.toUpperCase() }))
    expect(again.ok).toBe(false)
    if (again.ok) return
    expect(again.error.code).toBe('conflict')
    expect(again.error.fields?.email).toMatch(/^Emailul e deja al lui „/)
  })

  it('adăugări simultane cu același email: una trece', async () => {
    const address = email()
    const results = await Promise.all([1, 2, 3].map(() => createTeamMember(contextFor(db, admin), form({ email: address }))))
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    for (const result of results) if (!result.ok) expect(result.error.code).toBe('conflict')
    expect(await db.select().from(users).where(eq(users.email, address))).toHaveLength(1)
  })

  it('intrare greșită: mesaje în română, pe câmp', async () => {
    const result = await createTeamMember(contextFor(db, admin), { name: ' ', email: 'nu e email', role: 'sef', permissions: { contabilitate: { read: true } } })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('invalid')
    expect(result.error.fields).toMatchObject({
      name: 'Scrie numele.',
      email: 'Emailul nu arată bine. Scrie-l ca nume@exemplu.ro.',
      role: 'Alege ce face în firmă.',
    })
    expect(Object.keys(result.error.fields ?? {}).some((key) => key.startsWith('permissions'))).toBe(true)
  })
})

describe('schimbare', () => {
  it('rolul nou își scrie bifele; versiunea crește; versiunea veche dă conflict', async () => {
    const values = form()
    const id = await createdId(admin, values)
    const ctx = contextFor(db, admin)
    const changed = await updateTeamMember(ctx, { ...values, role: 'depozit', id, version: 1 })
    expect(changed).toEqual({ ok: true, data: { id, version: 2 } })
    expect((await userRow(id))!.permissions.furnizori).toEqual({ read: true, create: true, update: true, delete: true })

    const stale = await updateTeamMember(ctx, { ...values, role: 'vede', id, version: 1 })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: TEAM_CONFLICT } })

    const audit = await auditFor(id)
    expect(audit.at(-1)).toMatchObject({ action: 'update', summary: `A schimbat contul „${values.name}”: ce poate face (Vânzări → Depozit și catalog).` })
    expect(audit.at(-1)!.changes).toMatchObject({ role: { from: 'vanzari', to: 'depozit' } })
  })

  it('fără nicio schimbare: aceeași versiune, fără istoric', async () => {
    const values = form()
    const id = await createdId(admin, values)
    expect(await updateTeamMember(contextFor(db, admin), { ...values, email: values.email.toUpperCase(), id, version: 1 })).toEqual({
      ok: true,
      data: { id, version: 1 },
    })
    expect(await auditFor(id)).toHaveLength(1)
  })

  it('emailul schimbat anulează linkurile trimise la adresa veche; emailul altuia e refuzat', async () => {
    const values = form()
    const id = await createdId(admin, values)
    await addResetLink(id)
    const taken = email()
    await createdId(admin, form({ email: taken }))
    const ctx = contextFor(db, admin)
    const refused = await updateTeamMember(ctx, { ...values, email: taken, id, version: 1 })
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.error.fields?.email).toBeTruthy()

    const fixed = email()
    expect((await updateTeamMember(ctx, { ...values, email: fixed, id, version: 1 })).ok).toBe(true)
    expect(await db.select().from(verifications).where(eq(verifications.value, id))).toHaveLength(0)
    expect((await userRow(id))!.email).toBe(fixed)
  })

  it('fără id sau versiune: invalid', async () => {
    const result = await updateTeamMember(contextFor(db, admin), form())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('invalid')
  })
})

describe('ultimul administrator și propriul cont', () => {
  let a: Actor
  let b: Actor

  beforeEach(async () => {
    a = await createTestUser(db, { role: 'admin' })
    b = await createTestUser(db, { role: 'admin' })
  })

  // `onlyTheseAdmins` îl scoate și pe administratorul celorlalte teste: îl punem la loc.
  afterEach(async () => {
    await db.update(users).set({ isAdmin: true, role: 'admin', permissions: {}, active: true }).where(eq(users.id, admin.id))
  })

  it('nimeni nu se scoate singur din administratori, nu se oprește și nu se șterge', async () => {
    const ctx = contextFor(db, a)
    const self = { id: a.id, version: 1 }
    const demote = await updateTeamMember(ctx, { ...self, name: a.name, email: a.email, role: 'vede', permissions: {} })
    expect(demote).toEqual({ ok: false, error: { code: 'conflict', message: TEAM_MESSAGES.selfDemote } })
    expect(await setTeamMemberActive(ctx, { ...self, active: false })).toEqual({
      ok: false,
      error: { code: 'conflict', message: TEAM_MESSAGES.selfDeactivate },
    })
    expect(await deleteTeamMember(ctx, self)).toEqual({ ok: false, error: { code: 'conflict', message: TEAM_MESSAGES.selfDelete } })
    expect(await userRow(a.id)).toMatchObject({ isAdmin: true, active: true, version: 1 })
    // Numele propriu se poate schimba (rolul rămâne administrator).
    expect((await updateTeamMember(ctx, { ...self, name: 'Alt nume', email: a.email, role: 'admin', permissions: {} })).ok).toBe(true)
  })

  it('ultimul administrator activ: ecranul știe, iar el nu se poate scoate', async () => {
    await onlyTheseAdmins(a)
    const member = await getTeamMember(contextFor(db, a), a.id)
    expect(member.ok && member.data.isLastActiveAdmin).toBe(true)
    const demote = await updateTeamMember(contextFor(db, a), { id: a.id, version: 1, name: a.name, email: a.email, role: 'altfel', permissions: {} })
    expect(demote.ok).toBe(false)
    expect((await userRow(a.id))!.isAdmin).toBe(true)
  })

  it('doi administratori se scot unul pe altul în aceeași clipă: exact unul reușește', async () => {
    await onlyTheseAdmins(a, b)
    const demote = (actor: Actor, target: Actor) =>
      updateTeamMember(contextFor(db, actor), { id: target.id, version: 1, name: target.name, email: target.email, role: 'vede', permissions: {} })
    const results = await Promise.all([demote(a, b), demote(b, a)])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const refused = results.find((r) => !r.ok)
    expect(refused && !refused.ok && refused.error.code).toBe('forbidden')
    const admins = await db.select().from(users).where(and(eq(users.isAdmin, true), eq(users.active, true)))
    expect(admins.map((row) => row.id).filter((id) => id === a.id || id === b.id)).toHaveLength(1)
  })

  it('la fel la oprire: doi administratori se opresc unul pe altul, rămâne unul', async () => {
    await onlyTheseAdmins(a, b)
    const results = await Promise.all([
      setTeamMemberActive(contextFor(db, a), { id: b.id, version: 1, active: false }),
      setTeamMemberActive(contextFor(db, b), { id: a.id, version: 1, active: false }),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const active = await db.select().from(users).where(and(inArray(users.id, [a.id, b.id]), eq(users.active, true)))
    expect(active).toHaveLength(1)
  })

  it('doi administratori se șterg unul pe altul în aceeași clipă: exact unul reușește', async () => {
    const results = await Promise.all([
      deleteTeamMember(contextFor(db, a), { id: b.id, version: 1 }),
      deleteTeamMember(contextFor(db, b), { id: a.id, version: 1 }),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    const refused = results.find((r) => !r.ok)
    expect(refused && !refused.ok && refused.error.code).toBe('forbidden')
    expect(await db.select().from(users).where(inArray(users.id, [a.id, b.id]))).toHaveLength(1)
  })

  it('alt administrator poate scoate un administrator, cât timp rămâne unul', async () => {
    await onlyTheseAdmins(a, b)
    const result = await updateTeamMember(contextFor(db, a), { id: b.id, version: 1, name: b.name, email: b.email, role: 'vanzari', permissions: {} })
    expect(result.ok).toBe(true)
    expect(await userRow(b.id)).toMatchObject({ isAdmin: false, role: 'vanzari' })
  })
})

describe('„Poate intra”', () => {
  it('oprirea închide sesiunile și linkurile de parolă, cu istoric; pornirea îl lasă din nou', async () => {
    const id = await createdId(admin)
    await addSession(id)
    await addSession(id)
    await addResetLink(id)
    const ctx = contextFor(db, admin)
    const off = await setTeamMemberActive(ctx, { id, version: 1, active: false })
    expect(off).toEqual({ ok: true, data: { id, version: 2, endedSessions: 2 } })
    expect(await db.select().from(sessions).where(eq(sessions.userId, id))).toHaveLength(0)
    expect(await db.select().from(verifications).where(eq(verifications.value, id))).toHaveLength(0)
    expect(await userRow(id)).toMatchObject({ active: false, version: 2 })

    expect((await setTeamMemberActive(ctx, { id, version: 1, active: true })).ok).toBe(false)
    expect(await setTeamMemberActive(ctx, { id, version: 2, active: true })).toEqual({ ok: true, data: { id, version: 3, endedSessions: 0 } })
    const audit = await auditFor(id)
    expect(audit.slice(-2).map((row) => row.summary)).toEqual([
      expect.stringMatching(/nu mai poate intra\.$/),
      expect.stringMatching(/poate intra\.$/),
    ])
    expect(audit.at(-2)!.changes).toMatchObject({ active: { from: true, to: false }, sessions: { from: 2, to: 0 } })
  })
})

describe('ștergere', () => {
  it('un cont care n-a lucrat se șterge, cu sesiuni și parolă, și rămâne istoricul', async () => {
    const values = form()
    const id = await createdId(admin, values)
    await addSession(id)
    await db.insert(accounts).values({ accountId: id, providerId: 'credential', userId: id, password: 'hash' })
    const member = await getTeamMember(contextFor(db, admin), id)
    expect(member.ok && member.data).toMatchObject({ hasWork: false, hasPassword: true })

    const stale = await deleteTeamMember(contextFor(db, admin), { id, version: 7 })
    expect(stale.ok).toBe(false)
    const deleted = await deleteTeamMember(contextFor(db, admin), { id, version: 1 })
    expect(deleted).toEqual({ ok: true, data: { id, name: values.name } })
    expect(await userRow(id)).toBeUndefined()
    expect(await db.select().from(sessions).where(eq(sessions.userId, id))).toHaveLength(0)
    const audit = await auditFor(id)
    expect(audit.at(-1)).toMatchObject({ action: 'delete', actorId: admin.id })
    expect(audit.at(-1)!.changes).toMatchObject({ email: { from: values.email, to: null } })
  })

  it('un cont care a lucrat (istoric, note) nu se șterge: răspunsul spune să-l oprească', async () => {
    const values = form()
    const id = await createdId(admin, values)
    const [customer] = await db.insert(customers).values({ name: 'Client test' }).returning({ id: customers.id })
    await db.insert(customerNotes).values({ customerId: customer!.id, authorId: id, text: 'Sună după 5.' })

    const member = await getTeamMember(contextFor(db, admin), id)
    expect(member.ok && member.data.hasWork).toBe(true)
    const result = await deleteTeamMember(contextFor(db, admin), { id, version: 1 })
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.error.code).toBe('conflict')
      expect(result.error.message).toContain('Oprește-i intrarea')
    }
    expect(await userRow(id)).toBeDefined()
    // Nici istoricul ștergerii nu a rămas (tranzacția s-a anulat).
    expect((await auditFor(id)).map((row) => row.action)).toEqual(['create'])
  })

  it('cine a scris doar în istoric tot nu se poate șterge', async () => {
    const worker = await createTestUser(db, { role: 'vede' })
    await db.insert(auditLog).values({ actorId: worker.id, entity: 'user', entityId: worker.id, action: 'update', summary: 'Test.' })
    const result = await deleteTeamMember(contextFor(db, admin), { id: worker.id, version: 1 })
    expect(result.ok).toBe(false)
  })
})

describe('linkul de parolă', () => {
  it('fără email trimis: linkul se întoarce, ca administratorul să i-l dea; istoric „invite”', async () => {
    const values = form()
    const id = await createdId(admin, values)
    const link = vi.fn<PasswordLinkMaker>(async () => ({ url: 'http://admin.test/parola-noua/cod', delivered: false, error: null }))
    const result = await sendTeamPasswordLink(contextFor(db, admin), { id }, link)
    expect(link).toHaveBeenCalledWith(values.email)
    expect(result).toEqual({
      ok: true,
      data: { email: values.email, delivered: false, url: 'http://admin.test/parola-noua/cod', emailProblem: 'not_configured' },
    })
    expect((await auditFor(id)).at(-1)).toMatchObject({ action: 'invite', actorId: admin.id })
  })

  it('cu emailul plecat, linkul nu se mai arată', async () => {
    const id = await createdId(admin)
    const result = await sendTeamPasswordLink(contextFor(db, admin), { id }, async () => ({ url: 'http://x/y', delivered: true, error: null }))
    expect(result.ok && result.data.url).toBeNull()
  })

  it('unui cont oprit nu i se face link; dacă linkul nu se poate face, fără istoric', async () => {
    const id = await createdId(admin)
    await setTeamMemberActive(contextFor(db, admin), { id, version: 1, active: false })
    const link = vi.fn<PasswordLinkMaker>()
    const refused = await sendTeamPasswordLink(contextFor(db, admin), { id }, link)
    expect(refused).toEqual({ ok: false, error: { code: 'conflict', message: TEAM_MESSAGES.inactiveLink } })
    expect(link).not.toHaveBeenCalled()

    const other = await createdId(admin)
    const failed = await sendTeamPasswordLink(contextFor(db, admin), { id: other }, async () => null)
    expect(failed.ok).toBe(false)
    expect((await auditFor(other)).map((row) => row.action)).toEqual(['create'])
  })

  it('un id care nu există: not_found', async () => {
    const result = await sendTeamPasswordLink(contextFor(db, admin), { id: 'nu-exista' }, async () => null)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('not_found')
    const member = await getTeamMember(contextFor(db, admin), '')
    expect(member.ok).toBe(false)
  })
})

describe('lista', () => {
  it('cei care pot intra întâi; total și limită', async () => {
    const result = await listTeam(contextFor(db, admin))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const firstInactive = result.data.items.findIndex((item) => !item.active)
    if (firstInactive >= 0) expect(result.data.items.slice(firstInactive).every((item) => !item.active)).toBe(true)
    expect(result.data.limit).toBe(200)
    const [count] = await db.select({ n: sql<number>`count(*)::int` }).from(users).where(ne(users.id, ''))
    expect(result.data.total).toBe(count!.n)
  })
})

// ——— Rolul și isAdmin, bifele salvate, salvări fără schimbare, linkuri ———

/** Ca Better Auth: un rând `reset-password:<cod>` cu valoarea = id-ul contului. Opțional, întârziat. */
const fakeLinkMaker =
  (options: { delayMs?: number } = {}): PasswordLinkMaker =>
  async (address) => {
    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs))
    const [user] = await db.select({ id: users.id }).from(users).where(eq(users.email, address))
    const token = randomUUID()
    await db
      .insert(verifications)
      .values({ identifier: `reset-password:${token}`, value: user!.id, expiresAt: new Date(Date.now() + 86_400_000) })
    return { url: `http://admin.test/api/auth/reset-password/${token}`, delivered: false, error: null }
  }

const liveLinks = (id: string) =>
  db
    .select({ identifier: verifications.identifier })
    .from(verifications)
    .where(and(eq(verifications.value, id), like(verifications.identifier, 'reset-password:%')))

/** Formularul cum îl trimite ecranul: din ce citește pagina (bifele din bază, cu cheile în ordinea jsonb). */
const formFromMember = async (id: string) => {
  const member = await getTeamMember(contextFor(db, admin), id)
  if (!member.ok) throw new Error(member.error.message)
  const { name, email, role, isAdmin, permissions, version } = member.data
  return { id, version, name, email, role: isAdmin ? 'admin' : role, permissions: isAdmin ? {} : permissions }
}

describe('rolul și isAdmin', () => {
  it('isAdmin vine doar din rol, la adăugare și la schimbare', async () => {
    const id = await createdId(admin, form({ role: 'vede', isAdmin: true }))
    expect(await userRow(id)).toMatchObject({ role: 'vede', isAdmin: false })

    const ctx = contextFor(db, admin)
    expect((await updateTeamMember(ctx, { ...(await formFromMember(id)), role: 'admin', isAdmin: false })).ok).toBe(true)
    expect(await userRow(id)).toMatchObject({ role: 'admin', isAdmin: true, permissions: {} })
    const altfel = await updateTeamMember(ctx, {
      ...(await formFromMember(id)),
      role: 'altfel',
      permissions: { cereri: { read: true } },
      isAdmin: true,
    })
    expect(altfel.ok).toBe(true)
    expect(await userRow(id)).toMatchObject({ role: 'altfel', isAdmin: false, permissions: { cereri: { read: true } } })
  })

  it('baza refuză un rol care nu se potrivește cu isAdmin, în ambele sensuri', async () => {
    for (const [role, isAdmin] of [
      ['admin', false],
      ['vede', true],
    ] as const) {
      const id = randomUUID()
      await expect(
        db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, role, isAdmin }),
      ).rejects.toThrow()
    }
    const [mismatched] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(users)
      .where(sql`(${users.role} = 'admin') <> ${users.isAdmin}`)
    expect(mismatched!.n).toBe(0)
  })
})

describe('bifele salvate, nu definiția de acum a rolului', () => {
  it('la același rol rămân; bifele trimise de mână la o presetare nu contează; „Pune bifele rolului” le pune pe cele de acum', async () => {
    const id = await createdId(admin, form({ role: 'vanzari' }))
    // Bifele unui „Vânzări” de pe vremea când rolul vedea și furnizorii (definiția s-a schimbat de atunci).
    const older = { ...teamPermissions('vanzari').permissions, furnizori: { read: true } }
    await db.update(users).set({ permissions: older }).where(eq(users.id, id))
    expect(differsFromPreset({ role: 'vanzari', permissions: older })).toBe(true)
    const ctx = contextFor(db, admin)

    // Doar numele schimbat: bifele rămân cele salvate.
    const renamed = await updateTeamMember(ctx, { ...(await formFromMember(id)), name: 'Alt nume' })
    expect(renamed.ok).toBe(true)
    expect(sameRights((await userRow(id))!.permissions, older)).toBe(true)

    // Bife inventate la o presetare: nu se scriu, deci nimic nou.
    const forged = await updateTeamMember(ctx, { ...(await formFromMember(id)), permissions: { setari: { read: true, update: true } } })
    expect(forged).toEqual({ ok: true, data: { id, version: 2 } })
    expect(sameRights((await userRow(id))!.permissions, older)).toBe(true)

    // „Pune bifele rolului”: ecranul trimite bifele de acum ale rolului.
    const reset = await updateTeamMember(ctx, { ...(await formFromMember(id)), permissions: teamPermissions('vanzari').permissions })
    expect(reset).toEqual({ ok: true, data: { id, version: 3 } })
    expect(sameRights((await userRow(id))!.permissions, teamPermissions('vanzari').permissions)).toBe(true)
    expect((await auditFor(id)).at(-1)!.summary).toMatch(/ce poate face \(bifele\)\.$/)
  })

  it('alt rol: bifele rolului nou, după definiția de acum', () => {
    const stored = { role: 'vanzari' as const, permissions: { furnizori: { read: true } } }
    expect(rightsToSave({ role: 'depozit', permissions: stored.permissions }, stored)).toEqual(teamPermissions('depozit'))
    expect(rightsToSave({ role: 'vanzari', permissions: stored.permissions }, stored).permissions).toEqual(stored.permissions)
  })
})

describe('salvare fără nicio schimbare', () => {
  const cases = [
    ['depozit', {}],
    ['vede', {}],
    ['altfel', { cereri: { update: true, delete: true }, furnizori: { create: true }, setari: { read: true, update: true } }],
  ] as const
  for (const [role, permissions] of cases) {
    it(`${role}: același formular, citit din bază, nu dă versiune nouă și nici istoric`, async () => {
      const id = await createdId(admin, form({ role, permissions }))
      const result = await updateTeamMember(contextFor(db, admin), await formFromMember(id))
      expect(result).toEqual({ ok: true, data: { id, version: 1 } })
      expect((await userRow(id))!.version).toBe(1)
      expect((await auditFor(id)).map((row) => row.action)).toEqual(['create'])
    })
  }
})

describe('linkurile de parolă, mai departe', () => {
  it('un link nou îl anulează pe cel de dinainte', async () => {
    const id = await createdId(admin)
    const ctx = contextFor(db, admin)
    const first = await sendTeamPasswordLink(ctx, { id }, fakeLinkMaker())
    const second = await sendTeamPasswordLink(ctx, { id }, fakeLinkMaker())
    if (!first.ok || !second.ok) throw new Error('n-a mers linkul')
    const live = await liveLinks(id)
    expect(live).toHaveLength(1)
    expect(second.data.url).toContain(live[0]!.identifier.replace('reset-password:', ''))
    expect((await auditFor(id)).filter((row) => row.action === 'invite')).toHaveLength(2)
  })

  it('oprirea în aceeași clipă cu linkul: nu rămâne niciun link bun', async () => {
    const id = await createdId(admin)
    const ctx = contextFor(db, admin)
    const linking = sendTeamPasswordLink(ctx, { id }, fakeLinkMaker({ delayMs: 150 }))
    await new Promise((resolve) => setTimeout(resolve, 30))
    const stopping = setTeamMemberActive(ctx, { id, version: 1, active: false })
    const [link, stop] = await Promise.all([linking, stopping])
    expect(stop.ok).toBe(true)
    // Linkul s-a făcut (contul era încă pornit), dar oprirea, care a așteptat, l-a anulat.
    expect(link.ok).toBe(true)
    expect(await liveLinks(id)).toHaveLength(0)
    expect((await userRow(id))!.active).toBe(false)
  })

  it('dacă linkul nou nu se face, cel vechi rămâne bun și nu se scrie istoric', async () => {
    const id = await createdId(admin)
    const ctx = contextFor(db, admin)
    expect((await sendTeamPasswordLink(ctx, { id }, fakeLinkMaker())).ok).toBe(true)
    const failed = await sendTeamPasswordLink(ctx, { id }, async () => null)
    expect(failed.ok).toBe(false)
    expect(await liveLinks(id)).toHaveLength(1)
    expect((await auditFor(id)).filter((row) => row.action === 'invite')).toHaveLength(1)
  })

  it('motivul de la Resend nu ajunge pe ecran: doar „n-a plecat”', async () => {
    const id = await createdId(admin)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      const result = await sendTeamPasswordLink(contextFor(db, admin), { id }, async () => ({
        url: 'http://admin.test/x',
        delivered: false,
        error: 'Resend a refuzat emailul: The domain is not verified',
      }))
      expect(result.ok && result.data).toMatchObject({ delivered: false, emailProblem: 'failed', url: 'http://admin.test/x' })
      expect(JSON.stringify(result)).not.toContain('domain')
    } finally {
      warn.mockRestore()
    }
  })

  it('ștergerea contului ia și linkurile lui', async () => {
    const id = await createdId(admin)
    await sendTeamPasswordLink(contextFor(db, admin), { id }, fakeLinkMaker())
    expect(await liveLinks(id)).toHaveLength(1)
    expect((await deleteTeamMember(contextFor(db, admin), { id, version: 1 })).ok).toBe(true)
    expect(await liveLinks(id)).toHaveLength(0)
  })
})
