/**
 * Cererea de pe site, când tranzacția cade după ce s-a scris ceva (aici: coada de emailuri nu merge):
 * nu rămâne nimic, nici cererea, nici clientul nou, nici fișierul de pe disc.
 */
import type { Db } from '@mateka/db'
import { customerPhones, quoteRequests, siteSettings } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { enqueue } from '../src/outbox'
import { submitSiteQuote } from '../src/services/requests-site'
import { testDb } from './helpers'
import { insertProduct, newPhone, PNG, privateNow, setSiteSettings, siteInput, tempStorage, usePhonePrefix } from './requests-fixtures'

usePhonePrefix('102')

vi.mock('../src/outbox', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/outbox')>()
  return { ...actual, enqueue: vi.fn(async () => Promise.reject(new Error('Coada nu merge (test).'))) }
})

let db: Db
let storage: Awaited<ReturnType<typeof tempStorage>>

beforeAll(async () => {
  db = testDb()
  storage = await tempStorage('mateka-cereri-rollback-')
  process.env.STORAGE_DIR = storage.root
  await setSiteSettings(db)
})

afterAll(async () => {
  await db.delete(siteSettings)
  await db.$client.end()
  await storage.remove()
})

describe('tranzacția cade după scrieri', () => {
  it('eroarea merge mai departe, iar baza și discul rămân cum erau', async () => {
    const product = await insertProduct(db)
    const phone = newPhone()
    const input = siteInput({
      phone: phone.written,
      products: [{ productId: product.id, quantity: 1 }],
      attachment: { name: 'lista.png', type: 'image/png', bytes: PNG },
    })
    await expect(submitSiteQuote(db, input, { now: privateNow(), storageRoot: storage.root })).rejects.toThrow('Coada nu merge (test).')
    // A ajuns până la coadă: fișierul, cererea și clientul fuseseră deja scrise.
    expect(vi.mocked(enqueue)).toHaveBeenCalledTimes(1)

    expect(await db.select().from(quoteRequests).where(eq(quoteRequests.ipHash, input.ipHash!))).toHaveLength(0)
    // Clientul nou (scris de linkCustomer în aceeași tranzacție) s-a anulat și el.
    expect(await db.select().from(customerPhones).where(eq(customerPhones.normalized, phone.normalized))).toHaveLength(0)
    expect(await storage.files()).toEqual([])
  })
})
