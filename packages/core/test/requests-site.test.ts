/**
 * Cererea de pe site (`submitSiteQuote`): verificarea și mesajele „Mai lipsește: …”, limitele pe IP,
 * rândurile refăcute din bază (doar produse care se văd pe site), prețul intern care nu ajunge la client,
 * legarea de client, fișierul privat și emailurile puse în coadă.
 */
import type { Db } from '@mateka/db'
import { customers, files, outbox, quoteRequestFiles, quoteRequestItems, quoteRequests, siteSettings } from '@mateka/db/schema'
import type { OutboxEmailPayload } from '@mateka/db/values'
import { and, asc, eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { QUOTE_LIMITS } from '../src/forms/requests'
import { createCustomer } from '../src/services/customers'
import {
  LIST_UNREADABLE,
  LUMBER_GONE,
  PRODUCT_GONE,
  submitSiteQuote,
  TOO_MANY_FROM_IP,
  type SiteQuoteInput,
} from '../src/services/requests-site'
import { createTestUser, testDb } from './helpers'
import {
  DOC,
  insertProduct,
  newEmail,
  newPhone,
  PNG,
  privateNow,
  setSiteSettings,
  siteInput,
  tempStorage,
  usePhonePrefix,
  type TestProduct,
} from './requests-fixtures'

usePhonePrefix('101')

let db: Db
let storage: Awaited<ReturnType<typeof tempStorage>>
let dulap: TestProduct
let scandura: TestProduct
let cuie: TestProduct
let secret: TestProduct
let hidden: TestProduct
let archived: TestProduct
let hiddenLumber: TestProduct

/** Prețul intern de la „Cere ofertă” (987,65 lei): nu trebuie să ajungă la client. */
const INTERNAL_PRICE = 98_765

const submit = (input: SiteQuoteInput, now = privateNow(), adminUrl: string | null = 'https://admin.exemplu.ro/') =>
  submitSiteQuote(db, input, { now, siteUrl: 'https://exemplu.ro', adminUrl, storageRoot: storage.root })

const okData = <T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

const jobsOf = (ids: number[]) =>
  Promise.all(ids.map(async (id) => (await db.select().from(outbox).where(eq(outbox.id, id)))[0]!))

beforeAll(async () => {
  db = testDb()
  storage = await tempStorage('mateka-cereri-site-')
  process.env.STORAGE_DIR = storage.root
  await setSiteSettings(db)
  dulap = await insertProduct(db, { kind: 'lumber', lumberType: 'dulap', thicknessCm: 5, widthCm: 15, lengthsM: [3, 4, 6], priceBani: 145_000, priceUnit: 'm3' })
  scandura = await insertProduct(db, { kind: 'lumber', lumberType: 'scandura', thicknessCm: 2.5, widthCm: 15, lengthsM: [3], priceBani: 2500, priceUnit: 'buc' })
  cuie = await insertProduct(db, { title: 'Cuie test 100 mm', priceBani: 1200, priceUnit: 'kg' })
  secret = await insertProduct(db, { title: 'Pavele test', saleMode: 'quote', priceBani: INTERNAL_PRICE, priceUnit: 'm2' })
  hidden = await insertProduct(db, { published: false })
  archived = await insertProduct(db, { archived: true, published: false })
  hiddenLumber = await insertProduct(db, { kind: 'lumber', published: false })
})

afterAll(async () => {
  await db.delete(siteSettings)
  await db.$client.end()
  await storage.remove()
})

describe('verificarea, ca pe site', () => {
  it('spune tot ce lipsește, într-un singur mesaj, și nu scrie nimic', async () => {
    const input = siteInput({ name: ' A ', phone: '0700 12', consent: false, delivery: 'city', address: '', email: 'nu-e-email' })
    const result = await submit(input)
    expect(result).toEqual({
      ok: false,
      error: {
        code: 'invalid',
        message:
          'Mai lipsește: cel puțin o dimensiune de cherestea, un produs din catalog, o poză cu lista sau ce vrei să construiești, numele, un număr de telefon valid, un email valid (sau lasă-l gol), adresa de livrare, acordul pentru folosirea datelor.',
      },
    })
    expect(await db.select().from(quoteRequests).where(eq(quoteRequests.ipHash, input.ipHash!))).toHaveLength(0)
  })

  it('o listă stricată sau prea lungă: „Lista nu a putut fi citită”', async () => {
    for (const lumber of [[{ productId: 'x', lengthM: 4, quantity: 2 }], [{ productId: dulap.id, lengthM: 4, quantity: 0 }]]) {
      expect(await submit(siteInput({ lumber: lumber as never }))).toEqual({ ok: false, error: { code: 'invalid', message: LIST_UNREADABLE } })
    }
    const tooMany = Array.from({ length: 201 }, () => ({ productId: cuie.id, quantity: 1 }))
    expect(await submit(siteInput({ products: tooMany }))).toMatchObject({ ok: false, error: { message: LIST_UNREADABLE } })
  })

  it('fișierul: doar poze și PDF (după primii octeți), cel mult 10 MB; nimic pe disc dacă nu trece', async () => {
    const before = (await storage.files()).length
    const word = await submit(siteInput({ products: [{ productId: cuie.id, quantity: 1 }], attachment: { name: 'lista.doc', type: 'application/msword', bytes: DOC } }))
    expect(word).toMatchObject({ ok: false, error: { code: 'invalid', message: 'Mai lipsește: o poză (JPG, PNG, WebP, HEIC) sau un PDF.' } })
    const fake = await submit(siteInput({ products: [{ productId: cuie.id, quantity: 1 }], attachment: { name: 'lista.png', type: 'image/png', bytes: DOC } }))
    expect(fake).toMatchObject({ ok: false, error: { code: 'invalid' } })
    const big = await submit(siteInput({ attachment: { name: 'mare.png', type: 'image/png', bytes: new Uint8Array(10_000_001) } }))
    expect(big).toMatchObject({ ok: false, error: { message: 'Mai lipsește: o poză mai mică de 10 MB.' } })
    expect((await storage.files()).length).toBe(before)
  })
})

describe('rândurile, din bază', () => {
  it('cheresteaua cu lungimea și dimensiunile din produs; toate rândurile pornesc fără preț (îl pune un coleg)', async () => {
    const result = okData(
      await submit(
        siteInput({
          lumber: [
            { productId: dulap.id, lengthM: 4, quantity: 20 },
            { productId: scandura.id, lengthM: 3.0000001, quantity: 40 },
          ],
          products: [{ productId: cuie.id, quantity: 2 }],
        }),
      ),
    )
    const items = await db
      .select()
      .from(quoteRequestItems)
      .where(eq(quoteRequestItems.requestId, result.requestId))
      .orderBy(asc(quoteRequestItems.position))
    expect(items.map(({ kind, productId, label, lengthM, quantity, unit, volumeM3, unitPriceBani, priceBasis, lineTotalBani, addedById }) => ({
      kind, productId, label, lengthM, quantity, unit, volumeM3, unitPriceBani, priceBasis, lineTotalBani, addedById,
    }))).toEqual([
      { kind: 'lumber', productId: dulap.id, label: 'Dulap 5 × 15 cm · 4 m', lengthM: 4, quantity: 20, unit: null, volumeM3: 0.6, unitPriceBani: null, priceBasis: 'm3', lineTotalBani: null, addedById: null },
      { kind: 'lumber', productId: scandura.id, label: 'Scândură 2,5 × 15 cm · 3 m', lengthM: 3, quantity: 40, unit: null, volumeM3: 0.45, unitPriceBani: null, priceBasis: 'm3', lineTotalBani: null, addedById: null },
      { kind: 'product', productId: cuie.id, label: 'Cuie test 100 mm', lengthM: null, quantity: 2, unit: 'kg', volumeM3: null, unitPriceBani: null, priceBasis: 'm3', lineTotalBani: null, addedById: null },
    ])
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, result.requestId))
    expect(request).toMatchObject({ stage: 'sunat', origin: 'site', totalPieces: 60, totalVolumeM3: 1.05, offerTotalBani: null, version: 1 })
    expect(result.summary).toBe('2 dimensiuni de cherestea (60 de bucăți, 1,050 m³), un produs')
  })

  it('o lungime pe care n-o aveți, cheresteaua ascunsă: „Una dintre dimensiuni nu mai e disponibilă”', async () => {
    for (const lumber of [[{ productId: dulap.id, lengthM: 5, quantity: 2 }], [{ productId: hiddenLumber.id, lengthM: 3, quantity: 2 }]]) {
      const input = siteInput({ lumber })
      expect(await submit(input)).toEqual({ ok: false, error: { code: 'conflict', message: LUMBER_GONE } })
      expect(await db.select().from(quoteRequests).where(eq(quoteRequests.ipHash, input.ipHash!))).toHaveLength(0)
    }
  })

  it('un produs ascuns, scos din vânzare, inexistent sau cherestea în loc de produs: „Un produs … nu mai e disponibil”', async () => {
    for (const productId of [hidden.id, archived.id, 2_000_000_000, dulap.id]) {
      expect(await submit(siteInput({ products: [{ productId, quantity: 1 }] }))).toEqual({
        ok: false,
        error: { code: 'conflict', message: PRODUCT_GONE },
      })
    }
  })
})

describe('prețul intern de la „Cere ofertă”', () => {
  it('nu se pune pe rând și nu apare în rezumat, în confirmare sau în anunțul pentru depozit', async () => {
    const email = newEmail()
    const result = okData(await submit(siteInput({ email, products: [{ productId: secret.id, quantity: 40 }] })))
    const [item] = await db.select().from(quoteRequestItems).where(eq(quoteRequestItems.requestId, result.requestId))
    expect(item).toMatchObject({ unitPriceBani: null, lineTotalBani: null, unit: 'm2' })

    const jobs = await jobsOf(result.outboxIds)
    expect(jobs).toHaveLength(2)
    const confirmation = jobs.find((job) => (job.payload as OutboxEmailPayload).to.includes(email))!.payload as OutboxEmailPayload
    const visible = [JSON.stringify(result), confirmation.html, confirmation.text, confirmation.subject]
    for (const job of jobs) visible.push((job.payload as OutboxEmailPayload).html, (job.payload as OutboxEmailPayload).text)
    for (const text of visible) {
      for (const leak of ['987,65', '987.65', '98765', '98.765', String(INTERNAL_PRICE * 40), '39.506']) expect(text).not.toContain(leak)
    }
    expect(confirmation.text).toContain('Pavele test: 40')
  })
})

describe('ce vrea clientul, în coloanele lor', () => {
  it('„nu știu ce-mi trebuie” → needsHelp + projectNote; „doar atât” → smallOrderConfirmed; mesajul rămâne curat', async () => {
    const help = okData(await submit(siteInput({ projectNote: '  Un gard de 20 m  ', message: 'Sunați după 17.' })))
    const [row] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, help.requestId))
    expect(row).toMatchObject({ needsHelp: true, projectNote: 'Un gard de 20 m', message: 'Sunați după 17.', smallOrderConfirmed: false })
    expect(help.summary).toBe('descrierea lucrării tale')

    const small = okData(await submit(siteInput({ lumber: [{ productId: dulap.id, lengthM: 3, quantity: 2 }], smallOrderConfirmed: true })))
    const [smallRow] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, small.requestId))
    expect(smallRow).toMatchObject({ needsHelp: false, projectNote: null, message: null, smallOrderConfirmed: true })
  })

  it('acordul, sursa, amprenta IP-ului și textul de căutare', async () => {
    const now = privateNow()
    const phone = newPhone()
    const input = siteInput({
      name: 'Ștefan Test',
      phone: phone.written,
      email: newEmail().toUpperCase(),
      products: [{ productId: cuie.id, quantity: 1 }],
      source: { page: '/catalog', utmSource: 'google', referrer: '' },
    })
    const result = okData(await submit(input, now))
    const [row] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, result.requestId))
    expect(row).toMatchObject({
      consentAt: now,
      createdAt: now,
      stageChangedAt: now,
      source: { page: '/catalog', utmSource: 'google' },
      ipHash: input.ipHash,
      email: input.email!.toLowerCase(),
      phoneNormalized: phone.normalized,
    })
    expect(row!.searchText).toBe(`stefan test ${phone.written} ${phone.normalized} ${input.email!.toLowerCase().replace('@', ' ')} cuie test 100 mm`)
  })
})

describe('clientul', () => {
  it('telefon nou → client nou (de pe site); același telefon din nou → același client', async () => {
    const phone = newPhone()
    const first = okData(await submit(siteInput({ name: 'Test local nou', phone: phone.written, products: [{ productId: cuie.id, quantity: 1 }] })))
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, first.requestId))
    expect(request!.customerId).not.toBeNull()
    expect(request!.customerReview).toBeNull()
    const [customer] = await db.select().from(customers).where(eq(customers.id, request!.customerId!))
    expect(customer).toMatchObject({ name: 'Test local nou', source: 'site' })

    const second = okData(await submit(siteInput({ name: 'Alt nume', phone: phone.normalized, products: [{ productId: cuie.id, quantity: 1 }] })))
    const [again] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, second.requestId))
    expect(again!.customerId).toBe(request!.customerId)
  })

  it('un client care există deja (adăugat în admin) primește cererea', async () => {
    const admin = await createTestUser(db, { role: 'admin' })
    const phone = newPhone()
    const created = await createCustomer(
      (await import('./helpers')).contextFor(db, admin),
      { name: 'Test local vechi', kind: 'person', company: '', cui: '', address: '', phones: [{ number: phone.written }], emails: [], tags: '' },
    )
    const customerId = okData(created).id
    const result = okData(await submit(siteInput({ phone: phone.written, products: [{ productId: cuie.id, quantity: 1 }] })))
    const [request] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, result.requestId))
    expect(request).toMatchObject({ customerId, customerReview: null })
  })
})

describe('limitele pe IP', () => {
  const fill = async (ipHash: string, count: number, at: Date, origin: 'site' | 'telefon' = 'site') => {
    await db.insert(quoteRequests).values(
      Array.from({ length: count }, () => ({ name: 'Test local', phone: '0700 000 099', origin, ipHash, createdAt: at, updatedAt: at })),
    )
  }

  it(`peste ${QUOTE_LIMITS.perIpPerHour} pe oră: refuzată (conflict), fără nimic scris; cele din admin nu se numără`, async () => {
    const now = privateNow()
    const input = siteInput({ products: [{ productId: cuie.id, quantity: 1 }] })
    await fill(input.ipHash!, QUOTE_LIMITS.perIpPerHour - 1, new Date(now.getTime() - 30 * 60_000))
    await fill(input.ipHash!, 5, new Date(now.getTime() - 10 * 60_000), 'telefon')
    // Mai e loc de una.
    okData(await submit(input, now))
    const refused = await submit({ ...input, phone: newPhone().written }, new Date(now.getTime() + 1000))
    expect(refused).toEqual({ ok: false, error: { code: 'conflict', message: TOO_MANY_FROM_IP } })
  })

  it(`peste ${QUOTE_LIMITS.perIpPerDay} pe zi: refuzată; o zi mai târziu merge din nou`, async () => {
    const now = privateNow()
    const input = siteInput({ products: [{ productId: cuie.id, quantity: 1 }] })
    await fill(input.ipHash!, QUOTE_LIMITS.perIpPerDay, new Date(now.getTime() - 5 * 60 * 60_000))
    expect(await submit(input, now)).toMatchObject({ ok: false, error: { code: 'conflict' } })
    expect((await submit(input, new Date(now.getTime() + 20 * 60 * 60_000))).ok).toBe(true)
  })

  it('mai multe cereri în aceeași clipă de pe același IP: limita ține și atunci (se numără una după alta)', async () => {
    const now = privateNow()
    const ipHash = `ip-paralel-${Math.random().toString(36).slice(2, 10)}`
    await fill(ipHash, QUOTE_LIMITS.perIpPerHour - 1, new Date(now.getTime() - 30 * 60_000))
    const results = await Promise.all(
      Array.from({ length: 3 }, () => submit(siteInput({ ipHash, products: [{ productId: cuie.id, quantity: 1 }] }), now)),
    )
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    expect(results.filter((result) => !result.ok)).toEqual([
      { ok: false, error: { code: 'conflict', message: TOO_MANY_FROM_IP } },
      { ok: false, error: { code: 'conflict', message: TOO_MANY_FROM_IP } },
    ])
  })

  it('fără amprentă (IP necunoscut): fără limită', async () => {
    expect((await submit(siteInput({ ipHash: null, products: [{ productId: cuie.id, quantity: 1 }] }))).ok).toBe(true)
  })
})

describe('fișierul și emailurile din coadă', () => {
  it('poza: privată, legată de cerere, atașată la anunțul pentru depozit, cu linkul spre admin', async () => {
    const email = newEmail()
    const result = okData(
      await submit(
        siteInput({ email, lumber: [{ productId: dulap.id, lengthM: 6, quantity: 10 }], attachment: { name: '../lista mea.png', type: 'image/png', bytes: PNG } }),
      ),
    )
    const [link] = await db.select().from(quoteRequestFiles).where(eq(quoteRequestFiles.requestId, result.requestId))
    const [file] = await db.select().from(files).where(eq(files.id, link!.fileId))
    expect(file).toMatchObject({ visibility: 'private', originalName: 'lista mea.png', mimeType: 'image/png', uploadedById: null })
    expect(file!.storageKey).toMatch(/^private\//)
    expect(result.summary).toBe('o dimensiune de cherestea (10 bucăți, 0,450 m³), poza cu lista ta')

    const [depot, confirmation] = await jobsOf(result.outboxIds)
    expect(depot).toMatchObject({ kind: 'email', attempts: 0, doneAt: null })
    const depotPayload = depot!.payload as OutboxEmailPayload
    expect(depotPayload).toMatchObject({ to: ['cereri@example.com'], replyTo: email, attachmentFileIds: [file!.id] })
    expect(depotPayload.text).toContain(`Deschide cererea în admin: https://admin.exemplu.ro/cereri/${result.requestId}`)
    expect(depotPayload.subject).toBe('Cerere nouă: Test local · o dimensiune de cherestea (10 bucăți, 0,450 m³), poză cu lista')
    expect(confirmation!.payload).toMatchObject({ to: [email], replyTo: 'depozit@example.com' })
    expect((confirmation!.payload as OutboxEmailPayload).attachmentFileIds).toBeUndefined()
  })

  it('fără ADMIN_URL anunțul n-are link; fără adrese de cereri merge la emailul de contact', async () => {
    await setSiteSettings(db, { quoteNotificationEmails: [] })
    try {
      const result = okData(await submit(siteInput({ products: [{ productId: cuie.id, quantity: 1 }] }), privateNow(), null))
      const [depot] = await jobsOf(result.outboxIds)
      expect(result.outboxIds).toHaveLength(1)
      expect(depot!.payload).toMatchObject({ to: ['depozit@example.com'] })
      expect((depot!.payload as OutboxEmailPayload).text).not.toContain('/cereri/')
    } finally {
      await setSiteSettings(db)
    }
  })

  it('confirmarea: doar dacă e pornită în Date de pe site și de cel mult 2 ori pe zi la aceeași adresă', async () => {
    const email = newEmail()
    const now = privateNow()
    const counts: number[] = []
    for (let index = 0; index < 3; index += 1) {
      const result = okData(await submit(siteInput({ email, products: [{ productId: cuie.id, quantity: 1 }] }), new Date(now.getTime() + index * 60_000)))
      counts.push(result.outboxIds.length)
    }
    expect(counts).toEqual([2, 2, 1])

    await setSiteSettings(db, { sendClientConfirmation: false })
    try {
      const result = okData(await submit(siteInput({ email: newEmail(), products: [{ productId: cuie.id, quantity: 1 }] })))
      expect(result.outboxIds).toHaveLength(1)
    } finally {
      await setSiteSettings(db)
    }
  })

  it('cererea și istoricul: scrise de „sistem” (fără coleg)', async () => {
    const result = okData(await submit(siteInput({ name: 'Test local istoric', products: [{ productId: cuie.id, quantity: 1 }] })))
    const { auditLog } = await import('@mateka/db/schema')
    const rows = await db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.entity, 'quote_request'), eq(auditLog.entityId, String(result.requestId))))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ actorId: null, action: 'create', summary: 'Cerere nouă de pe site de la „Test local istoric”.' })
  })
})

describe('limitele globale ale confirmărilor', () => {
  it(`cel mult ${QUOTE_LIMITS.confirmationsPerHour} pe oră și ${QUOTE_LIMITS.confirmationsPerDay} pe zi, în total (adrese diferite)`, async () => {
    const now = privateNow()
    const confirmed = async (at: Date) =>
      okData(await submit(siteInput({ email: newEmail(), products: [{ productId: cuie.id, quantity: 1 }] }), at)).outboxIds.length === 2
    const hour: boolean[] = []
    for (let index = 0; index < QUOTE_LIMITS.confirmationsPerHour + 1; index += 1) hour.push(await confirmed(new Date(now.getTime() + index * 60_000)))
    expect(hour.filter(Boolean)).toHaveLength(QUOTE_LIMITS.confirmationsPerHour)
    expect(hour.at(-1)).toBe(false)

    // Pe zi: încă 19 cereri cu email, în orele următoare (câte 9 pe oră), ajung la 30; a 31-a nu mai primește.
    const day: boolean[] = []
    for (let index = 0; index < QUOTE_LIMITS.confirmationsPerDay - QUOTE_LIMITS.confirmationsPerHour - 1; index += 1) {
      day.push(await confirmed(new Date(now.getTime() + (2 + Math.floor(index / 9)) * 60 * 60_000 + (index % 9) * 60_000)))
    }
    expect(day).toEqual(day.map(() => true))
    expect(await confirmed(new Date(now.getTime() + 6 * 60 * 60_000))).toBe(false)
  })
})

describe('textul scris de client în emailuri', () => {
  const hostile = {
    name: 'Test <script>alert(1)</script>',
    address: 'Str. "><img src=x onerror=alert(1)> 1',
    message: 'Salut <b>acolo</b> & <a href="https://rau.example">aici</a>',
    projectNote: 'Un gard <iframe src=x></iframe>',
  }

  it('în anunțul pentru depozit apare doar escapat; confirmarea nu repetă adresa, mesajul sau lucrarea', async () => {
    const email = newEmail()
    const result = okData(
      await submit(siteInput({ ...hostile, email, delivery: 'city', products: [{ productId: cuie.id, quantity: 1 }] })),
    )
    const [depot, confirmation] = await jobsOf(result.outboxIds)
    const depotHtml = (depot!.payload as OutboxEmailPayload).html
    for (const raw of ['<script>', '<img src=x', '<b>acolo', '<a href="https://rau', '<iframe']) expect(depotHtml).not.toContain(raw)
    expect(depotHtml).toContain('Test &lt;script&gt;alert(1)&lt;/script&gt;')
    expect(depotHtml).toContain('&lt;iframe src=x&gt;')
    const client = confirmation!.payload as OutboxEmailPayload
    for (const text of [client.html, client.text]) {
      for (const echoed of ['img src', 'onerror', 'acolo', 'rau.example', 'iframe', 'Un gard']) expect(text).not.toContain(echoed)
    }
    expect(client.text).toContain('Livrare în Tulcea.')
  })

  it('un email care nu e o singură adresă e refuzat la intrare', async () => {
    for (const email of ['a@example.com,b@example.com', 'a b@example.com', 'a?@example.com', 'a@b@example.com']) {
      expect(await submit(siteInput({ email, products: [{ productId: cuie.id, quantity: 1 }] }))).toMatchObject({
        ok: false,
        error: { message: expect.stringContaining('un email valid') },
      })
    }
  })

  it('numele fișierului primește extensia după tipul real', async () => {
    const result = okData(
      await submit(siteInput({ attachment: { name: 'lista.exe', type: 'image/png', bytes: PNG }, products: [{ productId: cuie.id, quantity: 1 }] })),
    )
    const [link] = await db.select().from(quoteRequestFiles).where(eq(quoteRequestFiles.requestId, result.requestId))
    const [file] = await db.select().from(files).where(eq(files.id, link!.fileId))
    expect(file!.originalName).toBe('lista.png')
  })
})
