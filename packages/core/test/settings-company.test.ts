/**
 * Datele firmei în „Date de pe site”: codul fiscal (cu sau fără RO, cu cifra de control), numărul de la
 * Registrul Comerțului (forma nouă și cea veche), scrierea curățată (fără spații, litere mari), golirea
 * câmpurilor și rândul din istoric.
 */
import type { Db } from '@mateka/db'
import { auditLog, siteSettings } from '@mateka/db/schema'
import { and, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import {
  emptySiteSettingsForm,
  isValidCif,
  isValidRegCom,
  missingCompanyFields,
  siteSettingsFormSchema,
  type SiteSettingsFormValues,
} from '../src/forms/settings'
import type { Actor } from '../src/services/context'
import { getSiteSettings, updateSiteSettings } from '../src/services/settings'
import { contextFor, createTestUser, testDb } from './helpers'

let db: Db
let editor: Actor

const form = (overrides: Partial<SiteSettingsFormValues> = {}): SiteSettingsFormValues => ({ ...emptySiteSettingsForm, ...overrides })

const company = {
  companyName: 'MATEKA PRO DISTRIBUTION SRL',
  companyCif: 'RO33266263',
  companyRegCom: 'J2014000218361',
  companyRegisteredAddress: 'Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237',
}

const fieldErrors = (values: Partial<SiteSettingsFormValues>) => {
  const parsed = siteSettingsFormSchema.safeParse(form(values))
  if (parsed.success) return {}
  return Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.'), issue.message]))
}

const currentVersion = async () => {
  const result = await getSiteSettings(contextFor(db, editor))
  if (!result.ok) throw new Error(result.error.message)
  return result.data.version
}

beforeAll(async () => {
  db = testDb()
  editor = await createTestUser(db, { permissions: { setari: { read: true, update: true } } })
  // Baza de test e comună: pornim fără rândul 1, ca istoricul să aibă doar câmpurile firmei.
  await db.delete(siteSettings)
})

afterAll(async () => {
  await db.$client.end()
})

describe('codul fiscal', () => {
  it('primește RO + cifre sau doar cifre, cu cifra de control bună', () => {
    for (const cif of ['RO33266263', '33266263', 'ro 3326 6263', ' RO33266263 ']) expect(isValidCif(cif), cif).toBe(true)
    expect(fieldErrors({ companyCif: 'RO33266263' })).toEqual({})
    expect(fieldErrors({ companyCif: '33266263' })).toEqual({})
  })

  it('refuză altă formă sau o cifră greșită, cu mesaj pe câmp', () => {
    expect(fieldErrors({ companyCif: 'RO-33266263' })).toEqual({
      companyCif: 'Codul fiscal nu arată bine. Scrie-l ca RO33266263 (plătitor de TVA) sau 33266263.',
    })
    expect(fieldErrors({ companyCif: 'RX33266263' }).companyCif).toMatch(/^Codul fiscal nu arată bine/)
    expect(fieldErrors({ companyCif: '033266263' }).companyCif).toMatch(/^Codul fiscal nu arată bine/)
    // Ultima cifră schimbată: forma e bună, cifra de control nu.
    expect(fieldErrors({ companyCif: 'RO33266264' })).toEqual({
      companyCif: 'Codul fiscal nu e corect: o cifră pare greșită. Verifică-l pe certificatul de înregistrare.',
    })
    expect(isValidCif('RO33266264')).toBe(false)
  })
})

describe('Registrul Comerțului', () => {
  it('primește forma nouă (J2014000218361) și pe cea veche (J36/218/2014)', () => {
    for (const code of ['J2014000218361', 'J36/218/2014', 'j36/218/2014', 'J 36/218/2014', 'J40/12345/2019', 'F36/7/2010'])
      expect(isValidRegCom(code), code).toBe(true)
    expect(fieldErrors({ companyRegCom: 'J2014000218361' })).toEqual({})
    expect(fieldErrors({ companyRegCom: 'J36/218/2014' })).toEqual({})
  })

  it('refuză ce nu e nicio formă', () => {
    for (const code of ['J201400021836', 'J20140002183611', '2014000218361', 'J99/218/2014', 'J36-218-2014', 'J36/218/14', 'X36/218/2014'])
      expect(isValidRegCom(code), code).toBe(false)
    expect(fieldErrors({ companyRegCom: 'J36-218-2014' })).toEqual({
      companyRegCom: 'Numărul nu arată bine. Scrie-l ca J2014000218361 sau, în forma veche, J36/218/2014.',
    })
  })
})

describe('ce lipsește din datele firmei', () => {
  it('numele, codul fiscal, Registrul Comerțului și sediul; capitalul social nu e cerut', () => {
    expect(missingCompanyFields(company)).toEqual([])
    expect(missingCompanyFields({ ...company, companyCif: '  ', companyRegisteredAddress: null })).toEqual([
      'codul fiscal',
      'sediul social',
    ])
    expect(missingCompanyFields({})).toEqual(['numele firmei', 'codul fiscal', 'numărul de la Registrul Comerțului', 'sediul social'])
  })
})

describe('salvarea datelor firmei', () => {
  it('se scriu curățate, apar la citire, intră în istoric și se pot goli', async () => {
    const saved = await updateSiteSettings(contextFor(db, editor), {
      ...form({
        ...company,
        companyCif: ' ro 3326 6263 ',
        companyRegCom: 'j2014 000218361',
        companyName: '  MATEKA PRO DISTRIBUTION SRL ',
      }),
      version: await currentVersion(),
    })
    expect(saved.ok).toBe(true)
    const [row] = await db.select().from(siteSettings)
    expect(row).toMatchObject(company)

    const read = await getSiteSettings(contextFor(db, editor))
    expect(read.ok && read.data.fields).toMatchObject(company)

    const [last] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'site_settings'), eq(auditLog.entityId, '1')))
      .orderBy(auditLog.id)
      .then((rows) => rows.slice(-1))
    expect(last!.summary).toBe(
      'A schimbat datele de pe site: numele firmei, codul fiscal, numărul de la Registrul Comerțului, sediul social.',
    )
    expect(last!.changes).toMatchObject({ companyCif: { from: null, to: 'RO33266263' } })

    // Golite: null în bază (nu apar pe site).
    const cleared = await updateSiteSettings(contextFor(db, editor), {
      ...form({ ...company, companyRegCom: '', companyRegisteredAddress: '   ' }),
      version: await currentVersion(),
    })
    expect(cleared.ok).toBe(true)
    expect((await db.select().from(siteSettings))[0]).toMatchObject({ companyRegCom: null, companyRegisteredAddress: null })
  })

  it('capitalul social: opțional, se salvează ca text și intră în istoric', async () => {
    const saved = await updateSiteSettings(contextFor(db, editor), {
      ...form({ ...company, companyShareCapital: ' 200 lei ' }),
      version: await currentVersion(),
    })
    expect(saved.ok).toBe(true)
    expect((await db.select().from(siteSettings))[0]!.companyShareCapital).toBe('200 lei')
    const [last] = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'site_settings'), eq(auditLog.entityId, '1')))
      .orderBy(auditLog.id)
      .then((rows) => rows.slice(-1))
    expect(last!.summary).toContain('capitalul social')
  })

  it('un cod fiscal greșit nu se salvează', async () => {
    const result = await updateSiteSettings(contextFor(db, editor), {
      ...form({ ...company, companyCif: 'RO33266264' }),
      version: await currentVersion(),
    })
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.error.fields?.companyCif).toMatch(/^Codul fiscal nu e corect/)
  })
})
