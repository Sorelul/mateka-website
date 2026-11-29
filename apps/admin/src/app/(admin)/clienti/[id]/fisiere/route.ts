/**
 * POST /clienti/<id>/fisiere (multipart: `file`, `title`, `note`): încarcă un fișier privat la client.
 * Ordinea (ARHITECTURA.md, „Fișiere”):
 * 1. aceeași origine (fără cereri trimise de alte site-uri);
 * 2. mărimea din `Content-Length`, înainte să se citească ceva: fără ea 411, peste 10 MB 413;
 * 3. dreptul „Modifică” la Clienți;
 * 4. abia apoi citirea fișierului; serviciul îl scrie pe disc, apoi rândul din bază, în tranzacție
 *    (și îl șterge de pe disc dacă tranzacția cade).
 * Răspunsul e rezultatul serviciului, `{ ok, data }` sau `{ ok: false, error }`, ca la server actions.
 */
import { requirePermission, type ErrorCode, type Failure } from '@mateka/core/services/context'
import { addCustomerFile } from '@mateka/core/services/customers-files'
import { MAX_FILE_BYTES } from '@mateka/core/storage'

import { readAuthUrl } from '@/lib/auth-env'
import { serviceContext } from '@/lib/session'

export const dynamic = 'force-dynamic'

/** Loc pentru titlu, notă și delimitatorii multipart, peste fișierul de 10 MB. */
const MULTIPART_ALLOWANCE = 64 * 1024
const TOO_BIG = 'Fișierul e prea mare: cel mult 10 MB. Trimite o poză mai mică sau un PDF mai scurt.'

const STATUS: Record<ErrorCode, number> = { forbidden: 403, not_found: 404, invalid: 400, conflict: 409 }

const reply = (status: number, error: Failure['error']) => Response.json({ ok: false, error } satisfies Failure, { status })

/**
 * Originea cererii trebuie să fie adminul însuși (cookie-ul e SameSite=Lax; asta e a doua plasă). Se compară
 * cu adresa publică din BETTER_AUTH_URL, nu cu `request.url`: în spatele proxy-ului Plesk, aceea e adresa
 * internă a aplicației.
 */
const sameOrigin = (request: Request): boolean => {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return false
  const origin = request.headers.get('origin')
  return !origin || origin === readAuthUrl().origin
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) {
    return reply(403, { code: 'forbidden', message: 'Fișierele se încarcă doar din pagina clientului, din admin.' })
  }

  const header = request.headers.get('content-length')
  const length = header === null || header.trim() === '' ? Number.NaN : Number(header)
  if (!Number.isFinite(length) || length < 0) {
    return reply(411, { code: 'invalid', message: 'Nu știm cât de mare e fișierul. Încarcă-l din nou din pagina clientului.' })
  }
  if (length > MAX_FILE_BYTES + MULTIPART_ALLOWANCE) {
    return reply(413, { code: 'invalid', message: TOO_BIG, fields: { file: TOO_BIG } })
  }

  const ctx = await serviceContext()
  const allowed = requirePermission(ctx, 'clienti', 'update')
  if (!allowed.ok) return reply(403, allowed.error)

  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return reply(400, { code: 'invalid', message: 'Nu am primit fișierul. Încearcă din nou.', fields: { file: 'Alege un fișier.' } })
  }
  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    return reply(400, { code: 'invalid', message: 'Alege un fișier.', fields: { file: 'Alege un fișier.' } })
  }
  const text = (name: string) => {
    const value = form.get(name)
    return typeof value === 'string' ? value : ''
  }

  const result = await addCustomerFile(ctx, {
    customerId: (await params).id,
    title: text('title'),
    note: text('note'),
    file: { bytes: new Uint8Array(await file.arrayBuffer()), mimeType: file.type, originalName: file.name },
  })
  if (!result.ok) return reply(STATUS[result.error.code], result.error)
  return Response.json(result, { status: 201 })
}
