/**
 * PDF-ul ofertei în admin, pe baza de test: rutele `/cereri/<id>/pdf` (oferta în lucru) și
 * `/cereri/<id>/pdf/<trimitere>` (o trimitere), prin servicii (drepturile de acolo), cu headerele cerute;
 * fontul se găsește și când procesul pornește din apps/admin. Colegii de probă: „Test local”, @example.com.
 */
import { randomUUID } from 'node:crypto'

import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createPhoneRequest } from '@mateka/core/services/requests'
import { addRequestLine, updateOffer } from '@mateka/core/services/requests-lines'
import { recordWhatsappOffer } from '@mateka/core/services/requests-offer'
import { createDb, type Db } from '@mateka/db'
import { quoteOfferSends, users } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'

let db: Db
let current: Actor | null = null

vi.mock('@/lib/session', () => ({
  serviceContext: async () => createContext(db, current),
  requireActor: async () => {
    if (!current) throw new Error('NEXT_REDIRECT')
    return current
  },
  getActor: async () => current,
}))

const { GET: previewPdf } = await import('../src/app/(admin)/cereri/[id]/pdf/route')
const { GET: sentPdf } = await import('../src/app/(admin)/cereri/[id]/pdf/[trimitere]/route')

const actors = {} as Record<TeamRole, Actor>

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role)
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, active: true, ...preset }
}

const okData = <T>(result: { ok: true; data: T } | { ok: false; error: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

/** O cerere gata de ofertă: un rând scris de mână, cu preț și preț standard, ridicare de la depozit. */
const readyRequest = async () => {
  const ctx = createContext(db, actors.vanzari)
  const { id } = okData(
    await createPhoneRequest(ctx, {
      name: 'Test local',
      phone: `0700 000 0${String(Math.floor(Math.random() * 90) + 10)}`,
      email: '',
      delivery: 'pickup',
      address: '',
      message: '',
      projectNote: '',
      needsHelp: false,
    }),
  )
  const line = okData(
    await addRequestLine(ctx, { requestId: id, version: 1, line: { source: 'manual', kind: 'product', label: 'Cuie test', unit: 'kg', quantity: '2' } }),
  )
  const { version } = okData(
    await updateOffer(ctx, { requestId: id, version: line.version, prices: [{ itemId: line.itemId, unitPrice: '12', listUnitPrice: '15' }] }),
  )
  return { id, version }
}

const params = <T extends Record<string, string>>(value: T) => ({ params: Promise.resolve(value) })
const request = (path: string) => new Request(`http://admin.test${path}`)

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 4 })
  for (const role of ['vanzari', 'vede', 'altfel'] as TeamRole[]) actors[role] = await actorWith(role)
})

afterAll(async () => {
  await db.$client.end()
})

describe('PDF-ul ofertei', () => {
  it('oferta în lucru: PDF deschis în browser, fără cache, cu „Vede” la Cereri', async () => {
    const { id } = await readyRequest()
    current = actors.vede
    const response = await previewPdf(request(`/cereri/${id}/pdf`), params({ id: String(id) }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('content-disposition')).toBe(`inline; filename="oferta-mateka-${id}.pdf"`)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    const bytes = Buffer.from(await response.arrayBuffer())
    expect(bytes.subarray(0, 5).toString('latin1')).toBe('%PDF-')

    current = actors.altfel
    expect((await previewPdf(request(`/cereri/${id}/pdf`), params({ id: String(id) }))).status).toBe(404)
    current = null
    expect((await previewPdf(request(`/cereri/${id}/pdf`), params({ id: String(id) }))).status).toBe(404)
    current = actors.vede
    expect((await previewPdf(request('/cereri/abc/pdf'), params({ id: 'abc' }))).status).toBe(404)
  })

  it('oferta care nu e gata: spune ce lipsește', async () => {
    const { id } = okData(
      await createPhoneRequest(createContext(db, actors.vanzari), {
        name: 'Test local',
        phone: '0700 000 099',
        email: '',
        delivery: 'pickup',
        address: '',
        message: '',
        projectNote: '',
        needsHelp: false,
      }),
    )
    current = actors.vede
    const response = await previewPdf(request(`/cereri/${id}/pdf`), params({ id: String(id) }))
    expect(response.status).toBe(400)
    expect(await response.text()).toContain('niciun rând')
  })

  it('o trimitere: PDF-ul ei, cu numărul ofertei; o trimitere a altei cereri nu se vede', async () => {
    const ready = await readyRequest()
    okData(await recordWhatsappOffer(createContext(db, actors.vanzari), { id: ready.id, version: ready.version }))
    const [send] = await db.select().from(quoteOfferSends).where(eq(quoteOfferSends.requestId, ready.id))
    current = actors.vede
    const response = await sentPdf(request(`/cereri/${ready.id}/pdf/${send!.id}`), params({ id: String(ready.id), trimitere: String(send!.id) }))
    expect(response.status).toBe(200)
    expect(response.headers.get('content-disposition')).toBe(`inline; filename="oferta-mateka-${ready.id}-1.pdf"`)
    expect(response.headers.get('cache-control')).toBe('private, no-store')

    const other = await readyRequest()
    const wrong = await sentPdf(request(`/cereri/${other.id}/pdf/${send!.id}`), params({ id: String(other.id), trimitere: String(send!.id) }))
    expect(wrong.status).toBe(404)
  })
})
