/**
 * Ruta de încărcare a pozelor (POST /poze) și cea care le servește (GET /poze/[id]), chemate direct,
 * pe baza de test. Sesiunea e înlocuită: `serviceContext` dă colegul ales de test.
 * Important: o cerere refuzată pentru mărime, origine sau drepturi nu are corpul citit deloc.
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { emptyProductForm } from '@mateka/core/forms/products'
import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createBrand } from '@mateka/core/services/brands'
import { createCategory } from '@mateka/core/services/categories'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createProduct } from '@mateka/core/services/products'
import { createDb, type Db } from '@mateka/db'
import { users } from '@mateka/db/schema'
import { NextRequest } from 'next/server'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'

let db: Db
let current: Actor | null = null

vi.mock('@/lib/session', () => ({
  serviceContext: async () => createContext(db, current),
  getActor: async () => current,
  requireActor: async () => current,
}))

const { POST } = await import('../src/app/poze/route')
const { GET } = await import('../src/app/poze/[id]/route')

const ORIGIN = 'http://admin.test'
let storage: string

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role)
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: 'x@example.com', active: true, ...preset }
}

/** Un corp care ține minte dacă a fost citit. */
const watchedBody = (bytes: Uint8Array) => {
  const state = { pulled: false }
  // highWaterMark 0: `pull` se cheamă doar când cineva chiar citește.
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        state.pulled = true
        controller.enqueue(bytes)
        controller.close()
      },
    },
    { highWaterMark: 0 },
  )
  return { stream, state }
}

const upload = (
  query: string,
  body: BodyInit | ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
) =>
  POST(
    new NextRequest(`${ORIGIN}/poze?${query}`, {
      method: 'POST',
      headers: { host: 'admin.test', origin: ORIGIN, 'content-type': 'image/png', ...headers },
      body,
      // Corp ca flux: Node cere `duplex: 'half'`, pe care tipurile lui Next nu-l au.
      duplex: 'half',
    } as unknown as ConstructorParameters<typeof NextRequest>[1]),
  )

let productId: number
let png: Buffer

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 2 })
  storage = await mkdtemp(path.join(tmpdir(), 'mateka-poze-route-'))
  process.env.STORAGE_DIR = storage
  // Ruta compară Origin cu adresa adminului.
  process.env.BETTER_AUTH_URL = ORIGIN
  current = await actorWith('depozit')
  const created = await createProduct(createContext(db, current), { ...emptyProductForm, title: 'Produs cu poze' })
  if (!created.ok) throw new Error('n-a mers produsul')
  productId = created.data.id
  png = await sharp({ create: { width: 2600, height: 1300, channels: 3, background: '#c2410c' } }).png().toBuffer()
})

afterAll(async () => {
  await rm(storage, { recursive: true, force: true })
  await db.$client.end()
})

describe('POST /poze', () => {
  it('mai mare de 10 MB după Content-Length: 413, fără să citească nimic', async () => {
    const { stream, state } = watchedBody(new Uint8Array(10))
    const response = await upload(`pentru=produs&id=${productId}&versiune=1`, stream, { 'content-length': '20000000' })
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ ok: false, error: { code: 'invalid', message: 'Poza e prea mare: cel mult 10 MB. Alege una mai mică.' } })
    expect(state.pulled).toBe(false)
  })

  it('fără Content-Length: 411; de pe alt site: 403; fără drept: 403 — corpul nu se citește', async () => {
    const noLength = watchedBody(new Uint8Array(10))
    expect((await upload(`pentru=produs&id=${productId}&versiune=1`, noLength.stream)).status).toBe(411)
    expect(noLength.state.pulled).toBe(false)

    const foreign = watchedBody(new Uint8Array(10))
    const fromElsewhere = await upload(`pentru=produs&id=${productId}&versiune=1`, foreign.stream, {
      origin: 'https://rau.example',
      'content-length': '10',
    })
    expect(fromElsewhere.status).toBe(403)
    expect(foreign.state.pulled).toBe(false)

    const seller = current
    current = await actorWith('vanzari')
    const noRight = watchedBody(new Uint8Array(10))
    const forbidden = await upload(`pentru=produs&id=${productId}&versiune=1`, noRight.stream, { 'content-length': '10' })
    expect(forbidden.status).toBe(403)
    expect(noRight.state.pulled).toBe(false)
    current = null
    expect((await upload(`pentru=produs&id=${productId}&versiune=1`, new Uint8Array(10), { 'content-length': '10' })).status).toBe(403)
    current = seller
  })

  it('un corp mai lung decât spune Content-Length se oprește la 10 MB', async () => {
    let sent = 0
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1_000_000
        controller.enqueue(new Uint8Array(1_000_000))
        if (sent > 30_000_000) controller.close()
      },
    })
    const response = await upload(`pentru=produs&id=${productId}&versiune=1`, endless, { 'content-length': '100' })
    expect(response.status).toBe(413)
    expect(sent).toBeLessThanOrEqual(12_000_000)
  })

  it('o poză bună: WebP de cel mult 2000 px, versiune nouă; un PDF e refuzat', async () => {
    const response = await upload(`pentru=produs&id=${productId}&versiune=1&loc=gallery`, png, {
      'content-length': String(png.byteLength),
      'x-nume-fisier': encodeURIComponent('gard nou.png'),
    })
    expect(response.status).toBe(200)
    const body = (await response.json()) as { ok: true; data: { fileId: number; version: number } }
    expect(body.data.version).toBe(2)

    const image = await GET(new NextRequest(`${ORIGIN}/poze/${body.data.fileId}`), {
      params: Promise.resolve({ id: String(body.data.fileId) }),
    })
    expect(image.status).toBe(200)
    expect(image.headers.get('content-type')).toBe('image/webp')
    expect(image.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
    expect(image.headers.get('x-content-type-options')).toBe('nosniff')
    const meta = await sharp(Buffer.from(await image.arrayBuffer())).metadata()
    expect([meta.format, meta.width, meta.height]).toEqual(['webp', 2000, 1000])

    const cached = await GET(
      new NextRequest(`${ORIGIN}/poze/${body.data.fileId}`, { headers: { 'if-none-match': image.headers.get('etag')! } }),
      { params: Promise.resolve({ id: String(body.data.fileId) }) },
    )
    expect(cached.status).toBe(304)

    const pdf = Buffer.from('%PDF-1.7 nu e poză')
    const refused = await upload(`pentru=produs&id=${productId}&versiune=2`, pdf, {
      'content-length': String(pdf.byteLength),
      'content-type': 'application/pdf',
    })
    expect(refused.status).toBe(400)

    const stale = await upload(`pentru=produs&id=${productId}&versiune=1`, png, { 'content-length': String(png.byteLength) })
    expect(stale.status).toBe(409)
  })

  it('un loc necunoscut (nici galerie, nici sub descriere): 400, nimic scris', async () => {
    const response = await upload(`pentru=produs&id=${productId}&versiune=2&loc=acoperis`, png, {
      'content-length': String(png.byteLength),
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ ok: false, error: { code: 'invalid' } })
  })

  it('Origin trebuie să fie adresa adminului (BETTER_AUTH_URL), nu ce spune x-forwarded-host', async () => {
    const response = await upload(`pentru=produs&id=${productId}&versiune=2`, png, {
      origin: 'https://rau.example',
      'x-forwarded-host': 'rau.example',
      'content-length': String(png.byteLength),
    })
    expect(response.status).toBe(403)
  })

  it('poza categoriei și sigla mărcii: cer „Modifică” la Categorii și mărci', async () => {
    const ctx = createContext(db, current)
    const category = await createCategory(ctx, { title: `Categorie poze ${randomUUID().slice(0, 6)}` })
    const brand = await createBrand(ctx, { name: `Marcă poze ${randomUUID().slice(0, 6)}` })
    if (!category.ok || !brand.ok) throw new Error('n-au mers datele de probă')
    const headers = { 'content-length': String(png.byteLength) }

    const categoryImage = await upload(`pentru=categorie&id=${category.data.id}&versiune=1`, png, headers)
    expect(categoryImage.status).toBe(200)
    expect(await categoryImage.json()).toMatchObject({ ok: true, data: { version: 2 } })
    const logo = await upload(`pentru=marca&id=${brand.data.id}&versiune=1`, png, headers)
    expect(logo.status).toBe(200)

    // „Doar se uită” la categorii (Vânzări): refuzat, fără să se citească poza.
    const seller = current
    current = await actorWith('vanzari')
    const body = watchedBody(new Uint8Array(png))
    const denied = await upload(`pentru=marca&id=${brand.data.id}&versiune=2`, body.stream, headers)
    expect(denied.status).toBe(403)
    expect(body.state.pulled).toBe(false)
    current = seller

    const unknown = await upload(`pentru=furnizor&id=1&versiune=1`, png, headers)
    expect(unknown.status).toBe(400)
  })
})

describe('GET /poze/[id]', () => {
  it('fără cont, cont oprit sau id ciudat: 404', async () => {
    const seller = current
    current = null
    const anonymous = await GET(new NextRequest(`${ORIGIN}/poze/1`), { params: Promise.resolve({ id: '1' }) })
    expect(anonymous.status).toBe(404)
    current = { ...seller!, active: false }
    const stopped = await GET(new NextRequest(`${ORIGIN}/poze/1`), { params: Promise.resolve({ id: '1' }) })
    expect(stopped.status).toBe(404)
    current = seller
    for (const id of ['abc', '-1', '99999999999', '999999']) {
      const response = await GET(new NextRequest(`${ORIGIN}/poze/${id}`), { params: Promise.resolve({ id }) })
      expect(response.status, id).toBe(404)
    }
  })
})
