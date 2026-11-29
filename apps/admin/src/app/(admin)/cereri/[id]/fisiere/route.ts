/**
 * POST /cereri/<id>/fisiere (multipart: `file`): pune o poză sau un PDF la cerere (fișier privat).
 * Ca la clienți (ARHITECTURA.md, „Fișiere”):
 * 1. aceeași origine (fără cereri trimise de alte site-uri);
 * 2. mărimea din `Content-Length`, înainte să se citească ceva: fără ea 411, peste 10 MB 413;
 * 3. dreptul „Modifică” la Cereri;
 * 4. abia apoi citirea fișierului; serviciul verifică tipul (poze și PDF), îl scrie pe disc, apoi rândul din
 *    bază, în tranzacție (și îl șterge de pe disc dacă tranzacția cade).
 * Răspunsul e rezultatul serviciului, `{ ok, data }` sau `{ ok: false, error }`, ca la server actions.
 */
import { requirePermission, type ErrorCode, type Failure } from '@mateka/core/services/context'
import { addRequestFile } from '@mateka/core/services/requests-files'
import { MAX_FILE_BYTES } from '@mateka/core/storage'

import { readAuthUrl } from '@/lib/auth-env'
import { serviceContext } from '@/lib/session'

export const dynamic = 'force-dynamic'

/** Loc pentru delimitatorii multipart, peste fișierul de 10 MB. */
const MULTIPART_ALLOWANCE = 64 * 1024
const TOO_BIG = 'Fișierul e prea mare: cel mult 10 MB. Alege o poză mai mică sau un PDF mai scurt.'

const STATUS: Record<ErrorCode, number> = { forbidden: 403, not_found: 404, invalid: 400, conflict: 409 }

const reply = (status: number, error: Failure['error']) => Response.json({ ok: false, error } satisfies Failure, { status })

/** Originea cererii trebuie să fie adminul însuși (adresa publică din BETTER_AUTH_URL). */
const sameOrigin = (request: Request): boolean => {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false
  const origin = request.headers.get('origin')
  return !origin || origin === readAuthUrl().origin
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) {
    return reply(403, { code: 'forbidden', message: 'Fișierele se pun doar din pagina cererii, din admin.' })
  }

  const header = request.headers.get('content-length')
  const length = header === null || header.trim() === '' ? Number.NaN : Number(header)
  if (!Number.isFinite(length) || length < 0) {
    return reply(411, { code: 'invalid', message: 'Nu știm cât de mare e fișierul. Pune-l din nou din pagina cererii.' })
  }
  if (length > MAX_FILE_BYTES + MULTIPART_ALLOWANCE) {
    return reply(413, { code: 'invalid', message: TOO_BIG, fields: { file: TOO_BIG } })
  }

  const ctx = await serviceContext()
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return reply(403, allowed.error)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return reply(400, { code: 'invalid', message: 'Nu am primit fișierul. Încearcă din nou.', fields: { file: 'Alege o poză sau un PDF.' } })
  }
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    return reply(400, { code: 'invalid', message: 'Alege o poză sau un PDF.', fields: { file: 'Alege o poză sau un PDF.' } })
  }

  const result = await addRequestFile(ctx, {
    requestId: (await params).id,
    file: { bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, originalName: file.name },
  })
  if (!result.ok) return reply(STATUS[result.error.code], result.error)
  return Response.json(result, { status: 201 })
}
