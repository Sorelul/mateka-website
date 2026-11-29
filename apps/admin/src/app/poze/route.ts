/**
 * Încărcarea pozelor din catalog: POST /poze?pentru=produs|categorie|marca&id=…&versiune=…[&loc=gallery|description].
 * Corpul cererii e chiar poza (nu un formular), cu `Content-Type` și numele în `x-nume-fisier`.
 *
 * Înainte să citească ceva din corp (ARHITECTURA.md, „Fișiere”):
 * - cererea vine de pe adminul nostru (Origin = adresa din BETTER_AUTH_URL), pentru că aici nu e verificarea făcută de Next la
 *   server actions;
 * - `Content-Length` există și e cel mult 10 MB; corpul se citește apoi tot cu limită, ca o lungime mincinoasă
 *   să nu treacă;
 * - colegul are dreptul „Modifică” la modulul lucrului (Produse sau Categorii și mărci).
 * Restul (tipul real, conversia, versiunea, istoricul) îl face serviciul.
 */
import { can } from '@mateka/core/permissions'
import { setBrandLogo } from '@mateka/core/services/brands'
import { setCategoryImage } from '@mateka/core/services/categories'
import { fail, forbidden, invalid, type Result } from '@mateka/core/services/context'
import { addProductImage, IMAGE_TOO_BIG } from '@mateka/core/services/images'
import { MAX_FILE_BYTES } from '@mateka/core/storage'
import { NextResponse, type NextRequest } from 'next/server'

import { serviceContext } from '@/lib/session'

const TARGETS = {
  produs: 'produse',
  categorie: 'categorii',
  marca: 'categorii',
} as const

type Target = keyof typeof TARGETS

const STATUS = { forbidden: 403, not_found: 404, invalid: 400, conflict: 409 } as const

const respond = (result: Result<unknown>, status?: number) =>
  NextResponse.json(result, {
    status: status ?? (result.ok ? 200 : STATUS[result.error.code]),
    headers: { 'Cache-Control': 'no-store' },
  })

/**
 * Cererea vine din pagina adminului (nu de pe alt site care ar folosi cookie-ul colegului). Se compară cu
 * adresa adminului din BETTER_AUTH_URL, nu cu headerele cererii (`x-forwarded-host` îl poate trimite oricine).
 */
const sameOrigin = (request: NextRequest): boolean => {
  const origin = request.headers.get('origin')
  const adminUrl = process.env.BETTER_AUTH_URL
  if (!origin || !adminUrl) return false
  try {
    return new URL(origin).origin === new URL(adminUrl).origin
  } catch {
    return false
  }
}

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

const fileName = (request: NextRequest): string => {
  const raw = request.headers.get('x-nume-fisier') ?? ''
  try {
    return decodeURIComponent(raw).slice(0, 200)
  } catch {
    return 'poza'
  }
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) return respond(forbidden('Încărcarea trebuie făcută din pagina adminului.'))

  const length = request.headers.get('content-length')
  if (!length || !/^\d{1,12}$/.test(length)) {
    return respond(invalid('Nu știm cât de mare e poza. Încearcă din nou din pagina produsului.'), 411)
  }
  if (Number(length) > MAX_FILE_BYTES) return respond(invalid(IMAGE_TOO_BIG, { file: IMAGE_TOO_BIG }), 413)

  const params = request.nextUrl.searchParams
  const target = params.get('pentru') as Target | null
  if (!target || !(target in TARGETS)) return respond(invalid('Nu știm unde să punem poza. Reîncarcă pagina.'))

  // Fără drept, corpul nici nu se citește. Serviciul verifică oricum din nou.
  const ctx = await serviceContext()
  if (!ctx.actor) return respond(forbidden('Nu mai ești în cont. Intră din nou.'))
  if (!can(ctx.actor, TARGETS[target], 'update')) return respond(forbidden())

  const bytes = await readCapped(request.body, MAX_FILE_BYTES)
  if (bytes === null) return respond(fail('invalid', IMAGE_TOO_BIG, { file: IMAGE_TOO_BIG }), 413)

  const originalName = fileName(request)
  const id = params.get('id')
  const version = params.get('versiune')
  if (target === 'produs') {
    return respond(
      await addProductImage(ctx, { productId: id, version, placement: params.get('loc') ?? 'gallery', bytes, originalName }),
    )
  }
  if (target === 'categorie') return respond(await setCategoryImage(ctx, { id, version, bytes, originalName }))
  return respond(await setBrandLogo(ctx, { id, version, bytes, originalName }))
}
