/**
 * Datele firmei pentru site-ul public: se citesc (subsolul, contactul, paginile legale), iar cele goale
 * sau doar cu spații devin null, ca pagina să nu le arate.
 */
import type { Db } from '@mateka/db'
import { siteSettings } from '@mateka/db/schema'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { EMPTY_PUBLIC_SETTINGS, getPublicSiteSettings } from '../src/site/settings'
import { testDb } from './helpers'

let db: Db

beforeAll(() => {
  db = testDb()
})

afterAll(async () => {
  await db.delete(siteSettings)
  await db.$client.end()
})

describe('datele firmei pe site', () => {
  it('fără rândul 1: toate goale', async () => {
    await db.delete(siteSettings)
    const settings = await getPublicSiteSettings(db)
    expect(settings).toEqual(EMPTY_PUBLIC_SETTINGS)
    expect(settings).toMatchObject({ companyName: null, companyCif: null, companyRegCom: null, companyRegisteredAddress: null, companyShareCapital: null })
  })

  it('cele completate se citesc; cele goale sau doar cu spații devin null', async () => {
    await db.delete(siteSettings)
    await db.insert(siteSettings).values({
      id: 1,
      address: 'Str. Taberei 47, Tulcea 820237',
      companyName: 'MATEKA PRO DISTRIBUTION SRL',
      companyCif: 'RO33266263',
      companyRegCom: '   ',
      companyRegisteredAddress: 'Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237',
      companyShareCapital: '200 lei',
      quoteNotificationEmails: ['intern@example.com'],
    })
    const settings = await getPublicSiteSettings(db)
    expect(settings).toMatchObject({
      address: 'Str. Taberei 47, Tulcea 820237',
      companyName: 'MATEKA PRO DISTRIBUTION SRL',
      companyCif: 'RO33266263',
      companyRegCom: null,
      companyRegisteredAddress: 'Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237',
      companyShareCapital: '200 lei',
    })
    // Câmpurile interne tot nu ajung pe site.
    expect(Object.keys(settings).sort()).toEqual(Object.keys(EMPTY_PUBLIC_SETTINGS).sort())
    expect(JSON.stringify(settings)).not.toContain('intern@example.com')
  })
})
