/**
 * `linkCustomer` (contractul cu Cereri): fiecare regulă de azi din apps/site/src/lib/customers.ts, în
 * tranzacția celui care cheamă; plus `searchCustomers`, căutarea pentru alegerea clientului.
 */
import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { auditLog, customerEmails, customerPhones, customers, quoteRequests } from '@mateka/db/schema'
import { and, asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import { createCustomer, deleteCustomer, mergeCustomers, updateCustomer } from '../src/services/customers'
import {
  linkCustomer,
  REVIEW_EMAIL_MANY,
  REVIEW_EMAIL_ONLY,
  REVIEW_NO_CONTACT,
  REVIEW_PHONE_MANY,
  REVIEW_TOO_MANY_EMAILS,
  REVIEW_TOO_MANY_PHONES,
  reviewPhoneEmailConflict,
  searchCustomers,
} from '../src/services/customers-link'
import { contextFor, createTestUser, testDb, unique } from './helpers'

let db: Db
let admin: Actor
let vanzari: Actor

let phoneCounter = 0
/** Un număr unic, „07xx xxx xxx”, și forma lui normalizată („407xxxxxxxx”). */
const newPhone = () => {
  phoneCounter += 1
  const digits = `6${String(Date.now() % 1_000_000).padStart(6, '0')}${String(phoneCounter).padStart(2, '0')}`
  return { written: `0${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`, normalized: `40${digits}` }
}
const newEmail = () => `client.${randomUUID().slice(0, 8)}@example.com`

const customerWith = async (phones: string[], emails: string[], name = unique('Client vechi')) => {
  const result = await createCustomer(contextFor(db, admin), {
    name,
    kind: 'person',
    company: '',
    cui: '',
    address: '',
    phones: phones.map((number) => ({ number })),
    emails: emails.map((email) => ({ email })),
    tags: '',
  })
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data.id
}

const link = (contact: Parameters<typeof linkCustomer>[1], options: Parameters<typeof linkCustomer>[2] = {}) =>
  db.transaction((tx) => linkCustomer(tx, contact, options))

const phonesOf = async (id: number) =>
  (await db.select().from(customerPhones).where(eq(customerPhones.customerId, id)).orderBy(asc(customerPhones.position))).map(
    (row) => row.normalized,
  )
const emailsOf = async (id: number) =>
  (await db.select().from(customerEmails).where(eq(customerEmails.customerId, id)).orderBy(asc(customerEmails.position))).map(
    (row) => row.normalized,
  )

beforeAll(async () => {
  db = testDb()
  admin = await createTestUser(db, { role: 'admin' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
})

afterAll(async () => {
  await db.$client.end()
})

describe('același telefon = același client', () => {
  it('oricum e scris numărul, sigur (fără „de verificat”)', async () => {
    const phone = newPhone()
    const id = await customerWith([phone.written], [])
    const digits = phone.normalized.slice(2)
    for (const written of [phone.written, `0${digits}`, `+40 ${digits}`, `0040${digits}`, `${digits}`]) {
      expect(await link({ name: 'Altcineva', phone: written }), written).toEqual({ customerId: id, review: null })
    }
    expect(await db.select().from(customers).where(eq(customers.id, id))).toHaveLength(1)
  })

  it('un email nou (al nimănui) se adaugă la client, cu versiune nouă și istoric', async () => {
    const phone = newPhone()
    const id = await customerWith([phone.written], [])
    const email = newEmail()
    const result = await link({ name: 'Ion', phone: phone.written, email: ` ${email.toUpperCase()} ` }, { origin: 'site' })
    expect(result).toEqual({ customerId: id, review: null })
    expect(await emailsOf(id)).toEqual([email])
    const [row] = await db.select().from(customers).where(eq(customers.id, id))
    expect(row!.version).toBe(2)
    expect(row!.searchText).toContain(email.split('@')[0])
    const [audit] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'customer'), eq(auditLog.entityId, String(id)), eq(auditLog.action, 'update')))
    expect(audit).toMatchObject({ actorId: null, summary: `Email nou din cererea de pe site: ${email.toUpperCase()}.` })
  })

  it('telefonul la un client, emailul la altul: „de verificat”, emailul nu se mută', async () => {
    const phone = newPhone()
    const email = newEmail()
    const byPhone = await customerWith([phone.written], [], 'Ana Pop')
    const byEmail = await customerWith([], [email], 'Ana Popescu')
    const result = await link({ name: 'Ana', phone: phone.written, email })
    expect(result).toEqual({ customerId: byPhone, review: reviewPhoneEmailConflict('Ana Pop', 'Ana Popescu') })
    expect(await emailsOf(byPhone)).toEqual([])
    expect(await emailsOf(byEmail)).toEqual([email])
  })

  it('telefon și email la același client: sigur', async () => {
    const phone = newPhone()
    const email = newEmail()
    const id = await customerWith([phone.written], [email])
    expect(await link({ name: 'X', phone: phone.written, email })).toEqual({ customerId: id, review: null })
  })

  it('telefonul la mai mulți clienți: „de verificat”', async () => {
    const phone = newPhone()
    await customerWith([phone.written], [])
    await customerWith([phone.normalized], [])
    const result = await link({ name: 'Birou', phone: phone.written })
    expect(result.review).toBe(REVIEW_PHONE_MANY)
    expect(result.customerId).not.toBeNull()
  })
})

describe('doar emailul se potrivește', () => {
  it('legată, mereu „de verificat”; telefonul nou se adaugă', async () => {
    const email = newEmail()
    const id = await customerWith([], [email])
    const phone = newPhone()
    expect(await link({ name: 'Maria', phone: phone.written, email: email.toUpperCase() })).toEqual({
      customerId: id,
      review: REVIEW_EMAIL_ONLY,
    })
    expect(await phonesOf(id)).toEqual([phone.normalized])
    const [row] = await db.select().from(customers).where(eq(customers.id, id))
    expect(row).toMatchObject({ primaryPhone: phone.written, version: 2 })
  })

  it('emailul la mai mulți clienți: alt motiv', async () => {
    const email = newEmail()
    await customerWith([], [email])
    await customerWith([], [email])
    const result = await link({ name: 'Familie', phone: newPhone().written, email })
    expect(result.review).toBe(REVIEW_EMAIL_MANY)
  })
})

describe('fără potrivire', () => {
  it('client nou din cererea de pe site: telefon, email, adresă, fără „de verificat”', async () => {
    const phone = newPhone()
    const email = newEmail()
    const result = await link({ name: '  Vasile Ionescu ', phone: phone.written, email, address: ' Str. Mare 1, Tulcea ' })
    expect(result.review).toBeNull()
    const [row] = await db.select().from(customers).where(eq(customers.id, result.customerId!))
    expect(row).toMatchObject({
      name: 'Vasile Ionescu',
      kind: 'person',
      source: 'site',
      address: 'Str. Mare 1, Tulcea',
      primaryPhone: phone.written,
    })
    expect(await phonesOf(row!.id)).toEqual([phone.normalized])
    expect(await emailsOf(row!.id)).toEqual([email])
    const [audit] = await db.select().from(auditLog).where(and(eq(auditLog.entity, 'customer'), eq(auditLog.entityId, String(row!.id))))
    expect(audit).toMatchObject({ action: 'create', actorId: null })
  })

  it('cererea primită la telefon: source „telefon” (dat explicit sau dedus din colegul care o scrie)', async () => {
    const explicit = await link({ name: 'Unu', phone: newPhone().written }, { origin: 'telefon', actorId: vanzari.id })
    const implied = await link({ name: 'Doi', phone: newPhone().written }, { actorId: vanzari.id })
    for (const result of [explicit, implied]) {
      const [row] = await db.select().from(customers).where(eq(customers.id, result.customerId!))
      expect(row!.source).toBe('telefon')
      const [audit] = await db.select().from(auditLog).where(and(eq(auditLog.entity, 'customer'), eq(auditLog.entityId, String(row!.id))))
      expect(audit!.actorId).toBe(vanzari.id)
    }
  })

  it('fără nume: „Client fără nume”', async () => {
    const result = await link({ name: '   ', phone: newPhone().written })
    const [row] = await db.select().from(customers).where(eq(customers.id, result.customerId!))
    expect(row!.name).toBe('Client fără nume')
  })

  it('nici telefon care să arate a număr, nici email: nicio legătură și nu se creează nimic', async () => {
    const before = await db.$count(customers)
    expect(await link({ name: 'Cineva', phone: '123', email: 'fara-arond' })).toEqual({ customerId: null, review: REVIEW_NO_CONTACT })
    expect(await db.$count(customers)).toBe(before)
  })

  it('un telefon care nu arată a număr, dar cu email nou: client nou doar cu emailul', async () => {
    const email = newEmail()
    const result = await link({ name: 'Doar email', phone: '12', email })
    expect(result.review).toBeNull()
    expect(await phonesOf(result.customerId!)).toEqual([])
    expect(await emailsOf(result.customerId!)).toEqual([email])
  })
})

describe('în tranzacția celui care cheamă', () => {
  it('dacă cererea nu se salvează, nici clientul nou nu rămâne', async () => {
    const phone = newPhone()
    await expect(
      db.transaction(async (tx) => {
        await linkCustomer(tx, { name: 'Anulat', phone: phone.written })
        throw new Error('cererea nu s-a putut salva')
      }),
    ).rejects.toThrow('cererea nu s-a putut salva')
    const rows = await db.select().from(customerPhones).where(eq(customerPhones.normalized, phone.normalized))
    expect(rows).toHaveLength(0)
  })

  it('două cereri simultane cu același telefon nou: un singur client', async () => {
    const phone = newPhone()
    const results = await Promise.all([
      link({ name: 'Simultan', phone: phone.written }),
      link({ name: 'Simultan', phone: `+40${phone.normalized.slice(2)}` }),
      link({ name: 'Simultan', phone: phone.normalized }),
    ])
    expect(new Set(results.map((r) => r.customerId)).size).toBe(1)
    expect(await db.select().from(customerPhones).where(eq(customerPhones.normalized, phone.normalized))).toHaveLength(1)
  })
})

describe('searchCustomers (alegerea clientului)', () => {
  it('cu „Vede” la Clienți sau „Modifică” la Cereri; altfel forbidden', async () => {
    const phone = newPhone()
    const name = unique('Ales din listă')
    const email = newEmail()
    const id = await customerWith([phone.written], [email, newEmail()], name)
    const onlyRequests = await createTestUser(db, { permissions: { cereri: { read: true, update: true } } })
    const depozit = await createTestUser(db, { role: 'depozit' })

    for (const actor of [vanzari, onlyRequests]) {
      const result = await searchCustomers(contextFor(db, actor), phone.normalized.slice(2))
      expect(result.ok && result.data.items.map((c) => c.id)).toEqual([id])
      // Primul email al clientului (subinterogarea legată de clientul din rând, nu de altul).
      expect(result.ok && result.data.items[0]).toMatchObject({ name, primaryPhone: phone.written, email, requestCount: 0 })
    }
    const clientsOnly = await createTestUser(db, { permissions: { clienti: { read: true } } })
    const blind = await searchCustomers(contextFor(db, clientsOnly), name)
    expect(blind.ok && blind.data.items[0]).toMatchObject({ id, requestCount: null })

    for (const actor of [depozit, null]) {
      const result = await searchCustomers(contextFor(db, actor), name)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.error.code).toBe('forbidden')
    }
    expect(await searchCustomers(contextFor(db, vanzari), '  ')).toEqual({ ok: true, data: { items: [], total: 0, limit: 10 } })
  })
})

describe('limita de 10 telefoane / emailuri', () => {
  it('la limită, contactul nou nu se adaugă și cererea e „de verificat”; formularul clientului merge și după', async () => {
    const phones = Array.from({ length: 10 }, () => newPhone().written)
    const email = newEmail()
    const id = await customerWith(phones, [email])
    const result = await link({ name: 'Plin', phone: newPhone().written, email })
    expect(result).toEqual({ customerId: id, review: `${REVIEW_EMAIL_ONLY} ${REVIEW_TOO_MANY_PHONES}` })
    expect(await phonesOf(id)).toHaveLength(10)

    const update = await updateCustomer(contextFor(db, admin), {
      name: 'Plin',
      kind: 'person',
      company: '',
      cui: '',
      address: 'Str. Plină',
      phones: phones.map((number) => ({ number })),
      emails: [{ email }],
      tags: '',
      id,
      version: 1,
    })
    expect(update.ok).toBe(true)

    const phone = newPhone()
    const emails = Array.from({ length: 10 }, () => newEmail())
    const full = await customerWith([phone.written], emails)
    expect(await link({ name: 'Plin', phone: phone.written, email: newEmail() })).toEqual({
      customerId: full,
      review: REVIEW_TOO_MANY_EMAILS,
    })
    expect(await emailsOf(full)).toHaveLength(10)
  })
})

describe('o legare care se întâlnește cu o unire sau o ștergere a clientului găsit', () => {
  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

  /** Leagă și scrie cererea, ca serviciul de cereri: aici ar cădea cheia spre un client dispărut (23503). */
  const linkAndSave = (contact: { name: string; phone: string }) =>
    db.transaction(async (tx) => {
      const result = await linkCustomer(tx, contact, { origin: 'site' })
      const [request] = await tx
        .insert(quoteRequests)
        .values({ ...contact, customerId: result.customerId, customerReview: result.review })
        .returning({ id: quoteRequests.id })
      return { ...result, requestId: request!.id }
    })

  /**
   * Un coleg ține clientul blocat (ca o salvare în curs), apoi pornesc, în ordine, cealaltă acțiune și legarea.
   * La deblocare, acțiunea trece prima, iar legarea găsește clientul dispărut.
   */
  const race = async (customerId: number, action: () => Promise<unknown>, contact: { name: string; phone: string }) => {
    const blocker = await db.$client.connect()
    try {
      await blocker.query('begin')
      await blocker.query('select id from customers where id = $1 for no key update', [customerId])
      const acting = action()
      await delay(150)
      const linking = linkAndSave(contact)
      await delay(150)
      await blocker.query('commit')
      return { acted: await acting, linked: await linking }
    } finally {
      blocker.release()
    }
  }

  it('unirea: cererea ajunge la clientul păstrat, fără eroare de cheie', async () => {
    const phone = newPhone()
    const keep = await customerWith([newPhone().written], [])
    const duplicate = await customerWith([phone.written], [])
    const merger = await createTestUser(db, { permissions: { clienti: { read: true, update: true, delete: true } } })
    const { acted, linked } = await race(
      duplicate,
      () => mergeCustomers(contextFor(db, merger), { keepId: keep, keepVersion: 1, duplicateId: duplicate, duplicateVersion: 1 }),
      { name: 'În timpul unirii', phone: phone.written },
    )
    expect(acted).toMatchObject({ ok: true })
    expect(linked).toMatchObject({ customerId: keep, review: null })
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, linked.requestId))
    expect(request!.customerId).toBe(keep)
  })

  it('ștergerea: cererea primește un client nou, fără eroare de cheie', async () => {
    const phone = newPhone()
    const doomed = await customerWith([phone.written], [])
    const { acted, linked } = await race(
      doomed,
      () => deleteCustomer(contextFor(db, admin), { id: doomed, version: 1 }),
      { name: 'În timpul ștergerii', phone: phone.written },
    )
    expect(acted).toMatchObject({ ok: true })
    expect(linked.customerId).not.toBeNull()
    expect(linked.customerId).not.toBe(doomed)
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, linked.requestId))
    expect(request!.customerId).toBe(linked.customerId)
    expect(await phonesOf(linked.customerId!)).toEqual([phone.normalized])
  })
})
