/**
 * Date de pe site: drepturile `setari` (Vede / Modifică), rândul 1 făcut la prima salvare,
 * versiunea, câmpurile curățate, istoricul și anunțul către site (care nu strică salvarea).
 */
import type { Db } from '@mateka/db'
import { auditLog, outbox, siteSettings } from '@mateka/db/schema'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { emptySiteSettingsForm, settingsToForm, type SiteSettingsFormValues } from '../src/forms/settings'
import type { Actor } from '../src/services/context'
import { getSiteSettings, SETTINGS_CONFLICT, SETTINGS_REVALIDATE, updateSiteSettings } from '../src/services/settings'
import { contextFor, createTestUser, testDb } from './helpers'

let db: Db
let editor: Actor
let viewer: Actor

const form = (overrides: Partial<SiteSettingsFormValues> = {}): SiteSettingsFormValues => ({ ...emptySiteSettingsForm, ...overrides })

const currentVersion = async () => {
  const result = await getSiteSettings(contextFor(db, editor))
  if (!result.ok) throw new Error(result.error.message)
  return result.data.version
}

const settingsAudit = () =>
  db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'site_settings'), eq(auditLog.entityId, '1')))
    .orderBy(auditLog.id)

beforeAll(async () => {
  db = testDb()
  editor = await createTestUser(db, { permissions: { setari: { read: true, update: true } } })
  viewer = await createTestUser(db, { role: 'vede' })
  // Baza de test e comună: pornim fără rândul 1.
  await db.delete(siteSettings)
})

afterAll(async () => {
  await db.$client.end()
})

describe('drepturi', () => {
  it('fără „Vede” la Date de pe site: forbidden; „Doar se uită” vede, dar nu salvează', async () => {
    for (const actor of [null, await createTestUser(db, { role: 'vanzari' }), await createTestUser(db, { role: 'depozit' })]) {
      const ctx = contextFor(db, actor)
      for (const result of [await getSiteSettings(ctx), await updateSiteSettings(ctx, { ...form(), version: 0 })]) {
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.error.code).toBe('forbidden')
      }
    }
    expect((await getSiteSettings(contextFor(db, viewer))).ok).toBe(true)
    const result = await updateSiteSettings(contextFor(db, viewer), { ...form({ address: 'Nu se scrie' }), version: 0 })
    expect(result).toEqual({
      ok: false,
      error: { code: 'forbidden', message: 'Îți lipsește dreptul „Modifică” la Date de pe site. Cere-i unui administrator să ți-l dea.' },
    })
    expect(await db.select().from(siteSettings)).toHaveLength(0)
  })
})

describe('salvare', () => {
  it('fără rândul 1: citirea dă câmpuri goale și versiunea 0; prima salvare îl face', async () => {
    const empty = await getSiteSettings(contextFor(db, editor))
    expect(empty.ok && empty.data).toMatchObject({ version: 0, updatedAt: null, fields: { phones: [], sendClientConfirmation: true } })

    // Nimic scris: rândul nu se face degeaba.
    expect(await updateSiteSettings(contextFor(db, editor), { ...form(), version: 0 })).toEqual({ ok: true, data: { version: 0, changed: false, revalidate: null } })
    expect(await db.select().from(siteSettings)).toHaveLength(0)

    const saved = await updateSiteSettings(contextFor(db, editor), {
      ...form({
        address: '  Str. Taberei 47, Tulcea  ',
        phones: [
          { number: '0722 523 308', label: '' },
          { number: '0755 645 351', label: 'Depozit' },
        ],
        openingHours: [{ line: 'Luni–Vineri 08–17' }, { line: '   ' }, { line: 'Sâmbătă 08–13' }],
        mapsUrl: 'maps.app.goo.gl/abc',
        quoteNotificationEmails: [{ email: 'Cereri@Example.com' }, { email: 'cereri@example.com ' }, { email: 'sorin@example.com' }],
        sendClientConfirmation: false,
      }),
      version: 0,
    })
    expect(saved).toEqual({ ok: true, data: { version: 1, changed: true, revalidate: SETTINGS_REVALIDATE } })
    const [row] = await db.select().from(siteSettings)
    expect(row).toMatchObject({
      id: 1,
      version: 1,
      address: 'Str. Taberei 47, Tulcea',
      phones: [{ number: '0722 523 308' }, { number: '0755 645 351', label: 'Depozit' }],
      openingHours: ['Luni–Vineri 08–17', 'Sâmbătă 08–13'],
      mapsUrl: 'https://maps.app.goo.gl/abc',
      wazeUrl: null,
      email: null,
      quoteNotificationEmails: ['cereri@example.com', 'sorin@example.com'],
      sendClientConfirmation: false,
      updatedById: editor.id,
    })
    const audit = await settingsAudit()
    expect(audit.at(-1)).toMatchObject({ actorId: editor.id, action: 'update' })
    expect(audit.at(-1)!.summary).toBe(
      'A schimbat datele de pe site: adresa, telefoanele, programul, linkul Google Maps, cine primește cererile pe email, confirmarea pentru client.',
    )

    const read = await getSiteSettings(contextFor(db, viewer))
    expect(read.ok && read.data).toMatchObject({ version: 1, updatedByName: 'Test local' })
  })

  it('versiunea: cea veche (sau 0 după ce rândul există) dă conflict; fără nicio schimbare, fără istoric', async () => {
    const version = await currentVersion()
    const before = (await settingsAudit()).length
    const values = form({ address: 'Str. Taberei 47, Tulcea', whatsapp: '0722 523 308' })
    const saved = await updateSiteSettings(contextFor(db, editor), { ...values, version })
    expect(saved).toEqual({ ok: true, data: { version: version + 1, changed: true, revalidate: SETTINGS_REVALIDATE } })

    for (const stale of [version, 0]) {
      expect(await updateSiteSettings(contextFor(db, editor), { ...values, whatsapp: '', version: stale })).toEqual({
        ok: false,
        error: { code: 'conflict', message: SETTINGS_CONFLICT },
      })
    }
    // Același conținut, încă o dată: nimic nou.
    const [row] = await db.select().from(siteSettings)
    const same = await updateSiteSettings(contextFor(db, editor), {
      ...form({
        address: row!.address ?? '',
        whatsapp: row!.whatsapp ?? '',
        phones: row!.phones.map((p) => ({ number: p.number, label: p.label ?? '' })),
        openingHours: row!.openingHours.map((line) => ({ line })),
        mapsUrl: row!.mapsUrl ?? '',
        quoteNotificationEmails: row!.quoteNotificationEmails.map((email) => ({ email })),
        sendClientConfirmation: row!.sendClientConfirmation,
      }),
      version: version + 1,
    })
    expect(same).toEqual({ ok: true, data: { version: version + 1, changed: false, revalidate: null } })
    expect(await settingsAudit()).toHaveLength(before + 1)
  })

  it('două salvări cu aceeași versiune: una trece, cealaltă primește conflict', async () => {
    const version = await currentVersion()
    const results = await Promise.all([
      updateSiteSettings(contextFor(db, editor), { ...form({ responseTime: 'în 2 ore' }), version }),
      updateSiteSettings(contextFor(db, editor), { ...form({ responseTime: 'în 3 ore' }), version }),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok && r.error.code === 'conflict')).toHaveLength(1)
  })

  it('fără versiune: invalid', async () => {
    const result = await updateSiteSettings(contextFor(db, editor), form())
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.code).toBe('invalid')
  })
})

describe('câmpurile', () => {
  it('telefoane, linkuri și emailuri greșite: mesaje pe câmp', async () => {
    const result = await updateSiteSettings(contextFor(db, editor), {
      ...form({
        phones: [{ number: '12', label: '' }, { number: '', label: 'Birou' }],
        whatsapp: 'nu e număr',
        email: 'contact',
        mapsUrl: 'javascript:alert(1)',
        facebookUrl: 'mailto:x@y.ro',
        quoteNotificationEmails: [{ email: 'fara-arond' }],
      }),
      version: await currentVersion(),
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.code).toBe('invalid')
    expect(result.error.fields).toMatchObject({
      'phones.0.number': 'Numărul nu arată bine. Scrie-l ca 0722 523 308.',
      'phones.1.number': 'Scrie numărul sau scoate rândul.',
      whatsapp: 'Numărul nu arată bine. Scrie-l ca 0722 523 308.',
      email: 'Emailul nu arată bine. Scrie-l ca nume@exemplu.ro.',
      mapsUrl: expect.stringMatching(/^Linkul nu arată bine/),
      facebookUrl: expect.stringMatching(/^Linkul nu arată bine/),
      'quoteNotificationEmails.0.email': 'Emailul nu arată bine. Scrie-l ca nume@exemplu.ro.',
    })
  })

  it('prea multe rânduri sunt refuzate', async () => {
    const result = await updateSiteSettings(contextFor(db, editor), {
      ...form({ openingHours: Array.from({ length: 8 }, (_, i) => ({ line: `Rând ${i}` })) }),
      version: await currentVersion(),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.fields?.openingHours).toBe('Cel mult 7 rânduri de program.')
  })
})

describe('anunțul către site', () => {
  it('serviciul nu așteaptă site-ul: întoarce ce e de anunțat, iar cine cheamă îl trimite după răspuns', async () => {
    const previous = { url: process.env.SITE_REVALIDATE_URL, secret: process.env.REVALIDATE_SECRET }
    // Un site care nu răspunde: dacă serviciul l-ar chema, ar apărea un rând în coadă.
    process.env.SITE_REVALIDATE_URL = 'http://127.0.0.1:9/api/revalidate'
    process.env.REVALIDATE_SECRET = 'secret-de-test'
    try {
      const queuedBefore = (await db.select().from(outbox).where(eq(outbox.kind, 'revalidate'))).length
      const version = await currentVersion()
      const saved = await updateSiteSettings(contextFor(db, editor), { ...form({ deliveryInfo: 'Livrăm în Tulcea și în județ.' }), version })
      expect(saved).toEqual({ ok: true, data: { version: version + 1, changed: true, revalidate: { paths: ['/'], tags: ['site-settings'] } } })
      expect(await db.select().from(outbox).where(eq(outbox.kind, 'revalidate'))).toHaveLength(queuedBefore)
      expect((await db.select().from(siteSettings))[0]!.deliveryInfo).toBe('Livrăm în Tulcea și în județ.')
    } finally {
      if (previous.url === undefined) delete process.env.SITE_REVALIDATE_URL
      else process.env.SITE_REVALIDATE_URL = previous.url
      if (previous.secret === undefined) delete process.env.REVALIDATE_SECRET
      else process.env.REVALIDATE_SECRET = previous.secret
    }
  })
})

describe('salvare fără nicio schimbare', () => {
  it('telefoane cu etichetă, citite înapoi din bază (jsonb își ordonează cheile): fără versiune nouă, fără istoric, fără anunț', async () => {
    const version = await currentVersion()
    const values = form({
      phones: [
        { number: '0722 523 308', label: 'Birou' },
        { number: '0755 645 351', label: '' },
      ],
      openingHours: [{ line: 'Luni–Vineri 08–17' }],
      quoteNotificationEmails: [{ email: 'cereri@example.com' }],
    })
    const first = await updateSiteSettings(contextFor(db, editor), { ...values, version })
    expect(first.ok && first.data.changed).toBe(true)
    const auditBefore = (await settingsAudit()).length

    // Formularul refăcut din ce e acum în bază, cum îl primește pagina.
    const read = await getSiteSettings(contextFor(db, editor))
    if (!read.ok) throw new Error(read.error.message)
    const again = await updateSiteSettings(contextFor(db, editor), { ...settingsToForm(read.data.fields), version: read.data.version })
    expect(again).toEqual({ ok: true, data: { version: read.data.version, changed: false, revalidate: null } })
    expect(await settingsAudit()).toHaveLength(auditBefore)
    expect((await db.select().from(siteSettings))[0]!.version).toBe(read.data.version)
  })
})

describe('prima salvare, de doi oameni în aceeași clipă', () => {
  it('amândoi pornesc de la versiunea 0: rândul se face o dată, al doilea primește conflict', async () => {
    await db.delete(siteSettings)
    const results = await Promise.all([
      updateSiteSettings(contextFor(db, editor), { ...form({ address: 'Prima adresă' }), version: 0 }),
      updateSiteSettings(contextFor(db, editor), { ...form({ address: 'A doua adresă' }), version: 0 }),
    ])
    expect(results.filter((r) => r.ok)).toHaveLength(1)
    expect(results.filter((r) => !r.ok && r.error.code === 'conflict')).toHaveLength(1)
    const rows = await db.select().from(siteSettings)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.version).toBe(1)
  })
})
