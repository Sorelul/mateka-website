// @vitest-environment node
/**
 * POST /api/revalidate: `Content-Length` obligatoriu, corpul citit cu limită (în octeți), semnătura și
 * vechimea cererii (5 minute), apoi etichetele și căile primite.
 * `next/cache` e înlocuit: aici se verifică doar ce cere ruta.
 */
import { REVALIDATE_HEADERS, signRevalidateBody } from '@mateka/core/outbox'
import { revalidatePath, revalidateTag } from 'next/cache'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { POST } from '@/app/api/revalidate/route'

vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), revalidateTag: vi.fn() }))

const SECRET = 'secret-de-test-doar-pentru-vitest'
const URL = 'http://localhost/api/revalidate'
let previousSecret: string | undefined

type Options = { secret?: string; ageSeconds?: number; signature?: string; contentLength?: string | null }

const request = (body: string | ReadableStream<Uint8Array>, signedBody: string, options: Options = {}) => {
  const timestamp = String(Math.floor(Date.now() / 1000) - (options.ageSeconds ?? 0))
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    [REVALIDATE_HEADERS.timestamp]: timestamp,
    [REVALIDATE_HEADERS.signature]: options.signature ?? signRevalidateBody(options.secret ?? SECRET, timestamp, signedBody),
  }
  const length = options.contentLength === undefined ? String(Buffer.byteLength(signedBody)) : options.contentLength
  if (length !== null) headers['content-length'] = length
  // Un corp în bucăți (stream) cere `duplex: 'half'` în Node; tipul din lib.dom nu-l are încă.
  const init = { method: 'POST', headers, body, ...(typeof body === 'string' ? {} : { duplex: 'half' }) }
  return new Request(URL, init as RequestInit)
}

/** Cererea obișnuită: corpul semnat e chiar cel trimis. */
const signed = (body: string, options: Options = {}) => request(body, body, options)

/** Un corp care curge în bucăți, mai mare decât spune `Content-Length`. */
const stream = (bytes: number) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let sent = 0; sent < bytes; sent += 16_000) controller.enqueue(new Uint8Array(16_000).fill(0x20))
      controller.close()
    },
  })

beforeAll(() => {
  previousSecret = process.env.REVALIDATE_SECRET
  process.env.REVALIDATE_SECRET = SECRET
})

afterAll(() => {
  process.env.REVALIDATE_SECRET = previousSecret
})

beforeEach(() => {
  vi.mocked(revalidatePath).mockClear()
  vi.mocked(revalidateTag).mockClear()
})

describe('POST /api/revalidate', () => {
  const body = JSON.stringify({ paths: ['/', '/catalog', '/produs/pavele'], tags: ['catalog'] })

  it('semnătura bună: reface etichetele (pe loc) și căile; „/” = tot site-ul', async () => {
    const response = await POST(signed(body))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ ok: true, paths: ['/', '/catalog', '/produs/pavele'], tags: ['catalog'] })
    expect(revalidateTag).toHaveBeenCalledWith('catalog', { expire: 0 })
    expect(revalidatePath).toHaveBeenCalledWith('/', 'layout')
    expect(revalidatePath).toHaveBeenCalledWith('/catalog')
    expect(revalidatePath).toHaveBeenCalledWith('/produs/pavele')
  })

  it('diacriticele: semnătura e pe octeții UTF-8, lungimea se numără în octeți', async () => {
    const withDiacritics = JSON.stringify({ paths: ['/produs/scândură-ș'], tags: [] })
    expect(Buffer.byteLength(withDiacritics)).toBeGreaterThan(withDiacritics.length)
    expect((await POST(signed(withDiacritics))).status).toBe(200)
    expect(revalidatePath).toHaveBeenCalledWith('/produs/scândură-ș')
  })

  it('alt secret, semnătură stricată sau lipsă: 401, nimic refăcut', async () => {
    for (const bad of [
      signed(body, { secret: 'alt-secret' }),
      signed(body, { signature: 'sha256=00' }),
      new Request(URL, { method: 'POST', headers: { 'content-length': String(body.length) }, body }),
    ]) {
      expect((await POST(bad)).status).toBe(401)
    }
    expect(revalidateTag).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('corpul schimbat după semnare: 401', async () => {
    const other = JSON.stringify({ paths: ['/'], tags: ['catalog', 'altceva'] })
    expect((await POST(request(other, body, { contentLength: String(Buffer.byteLength(other)) }))).status).toBe(401)
  })

  it('mai veche de 5 minute: 401', async () => {
    expect((await POST(signed(body, { ageSeconds: 301 }))).status).toBe(401)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it('fără Content-Length sau cu unul ciudat: 411', async () => {
    expect((await POST(signed(body, { contentLength: null }))).status).toBe(411)
    expect((await POST(signed(body, { contentLength: '-5' }))).status).toBe(411)
    expect((await POST(signed(body, { contentLength: 'abc' }))).status).toBe(411)
  })

  it('peste 64 KB: 413, fie declarat, fie doar trimis (citirea se oprește)', async () => {
    expect((await POST(signed(body, { contentLength: '64001' }))).status).toBe(413)
    expect((await POST(request(stream(80_000), body, { contentLength: '100' }))).status).toBe(413)
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it('semnată, dar cu altă formă: 400', async () => {
    for (const wrong of ['nu e json', JSON.stringify({ paths: 'catalog' }), JSON.stringify({ paths: ['fara-slash'] }), '[]']) {
      expect((await POST(signed(wrong))).status).toBe(400)
    }
    expect(revalidateTag).not.toHaveBeenCalled()
  })

  it('fără REVALIDATE_SECRET pe site: 503', async () => {
    process.env.REVALIDATE_SECRET = ''
    try {
      expect((await POST(signed(body))).status).toBe(503)
    } finally {
      process.env.REVALIDATE_SECRET = SECRET
    }
  })
})
