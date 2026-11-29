/**
 * Anunțul adminului după o schimbare (ARHITECTURA.md, „Site-ul după o modificare în admin”):
 * POST /api/revalidate, corpul `{ "paths": [...], "tags": [...] }`, cu `x-mateka-timestamp` și
 * `x-mateka-signature: sha256=<HMAC-SHA256(REVALIDATE_SECRET, "<timestamp>.<corp>")>`.
 * - `Content-Length` e obligatoriu și cel mult 64 KB; corpul se citește tot cu limită (în octeți), ca o
 *   lungime mincinoasă să nu treacă, și abia apoi se verifică semnătura;
 * - semnătura se verifică pe corpul exact primit, cu `verifyRevalidateSignature`; o cerere mai veche
 *   de 5 minute sau cu altă semnătură primește 401;
 * - etichetele (`catalog`, `site-settings`) expiră imediat (`expire: 0`), iar `/` înseamnă tot site-ul
 *   (antetul și subsolul de pe toate paginile au telefoanele și programul).
 *
 * Cât de repede se vede schimbarea: Next ține etichetele refăcute în memoria procesului. Pe procesul
 * care a primit anunțul, următoarea vizită primește deja pagina nouă. Pe alt proces (sau după o
 * repornire) pagina se reface la expirarea plasei de siguranță, deci după cel mult 5 minute
 * (`revalidate = 300`, CACHE_SECONDS). De aceea site-ul rulează cu un singur proces Passenger.
 * Ruta e mai precisă decât `/api/[...slug]` din Payload, deci răspunde ea.
 */
import { REVALIDATE_HEADERS, verifyRevalidateSignature } from '@mateka/core/outbox'
import { revalidatePath, revalidateTag } from 'next/cache'

export const dynamic = 'force-dynamic'

const MAX_BODY_BYTES = 64_000
const MAX_ENTRIES = 200

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/** Corpul cererii, cel mult `max` octeți; null dacă e mai mare (citirea se oprește acolo). */
const readCapped = async (body: ReadableStream<Uint8Array> | null, max: number): Promise<Uint8Array | null> => {
  if (!body) return new Uint8Array(0)
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > max) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }
  return bytes
}

const isPath = (value: unknown): value is string =>
  typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && value.length <= 512

const isTag = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= 256

const readList = <T>(value: unknown, check: (item: unknown) => item is T): T[] | null => {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > MAX_ENTRIES || !value.every(check)) return null
  return [...new Set(value)]
}

export async function POST(request: Request) {
  const secret = process.env.REVALIDATE_SECRET
  if (!secret) return json({ ok: false, error: 'REVALIDATE_SECRET nu e setat pe site.' }, 503)

  const length = request.headers.get('content-length')
  if (!length || !/^\d{1,12}$/.test(length)) return json({ ok: false, error: 'Lipsește Content-Length.' }, 411)
  if (Number(length) > MAX_BODY_BYTES) return json({ ok: false, error: 'Corpul e prea mare.' }, 413)
  const bytes = await readCapped(request.body, MAX_BODY_BYTES)
  if (bytes === null) return json({ ok: false, error: 'Corpul e prea mare.' }, 413)

  let body: string
  try {
    // Semnătura e pe textul UTF-8 trimis de admin; octeți care nu sunt UTF-8 nu pot fi semnați de el.
    body = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return json({ ok: false, error: 'Semnătură greșită sau cerere expirată.' }, 401)
  }

  const valid = verifyRevalidateSignature({
    secret,
    timestamp: request.headers.get(REVALIDATE_HEADERS.timestamp),
    signature: request.headers.get(REVALIDATE_HEADERS.signature),
    body,
  })
  if (!valid) return json({ ok: false, error: 'Semnătură greșită sau cerere expirată.' }, 401)

  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return json({ ok: false, error: 'Corpul nu e JSON.' }, 400)
  }
  const input = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null
  const paths = input ? readList(input.paths, isPath) : null
  const tags = input ? readList(input.tags, isTag) : null
  if (!paths || !tags) return json({ ok: false, error: 'Se așteaptă { "paths": [...], "tags": [...] }.' }, 400)

  for (const tag of tags) revalidateTag(tag, { expire: 0 })
  for (const path of paths) {
    if (path === '/') revalidatePath('/', 'layout')
    else revalidatePath(path)
  }
  return json({ ok: true, paths, tags })
}
