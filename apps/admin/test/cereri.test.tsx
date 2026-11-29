/**
 * Cereri în admin, pe baza de test: paginile după drepturi (lista, cererea, „Cerere primită la telefon”),
 * acțiunile (învelișuri peste servicii: refac adminul doar după o schimbare reușită) și încărcarea unei
 * poze la cerere (aceeași origine, limita de mărime înainte de citire, dreptul, doar poze și PDF).
 * Sesiunea e înlocuită: fiecare test alege colegul. Colegii de probă: „Test local”, @example.com.
 */
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { permissionsForRole, type TeamRole } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createPhoneRequest } from '@mateka/core/services/requests'
import { createDb, type Db } from '@mateka/db'
import { files, quoteRequestFiles, quoteRequests, users } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from 'vitest'

let db: Db
let root: string
let current: Actor | null = null
const revalidated: string[] = []

vi.mock('@/lib/session', () => ({
  serviceContext: async () => createContext(db, current),
  requireActor: async () => {
    if (!current) throw new Error('NEXT_REDIRECT')
    return current
  },
  getActor: async () => current,
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT')
  },
  useRouter: () => ({}),
  usePathname: () => '/cereri',
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock('next/cache', () => ({ revalidatePath: (path: string) => void revalidated.push(path) }))

const ORIGIN = 'http://admin.test'
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
const DOC = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])

const { default: RequestsPage } = await import('../src/app/(admin)/cereri/page')
const { default: RequestPage } = await import('../src/app/(admin)/cereri/[id]/page')
const { default: NewRequestPage } = await import('../src/app/(admin)/cereri/nou/page')
const { default: HomePage } = await import('../src/app/(admin)/page')
const actions = await import('../src/app/(admin)/cereri/actions')
const { POST: upload } = await import('../src/app/(admin)/cereri/[id]/fisiere/route')

const actors = {} as Record<TeamRole, Actor>

const actorWith = async (role: TeamRole): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role)
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, active: true, ...preset }
}

const contact = (overrides: Record<string, unknown> = {}) => ({
  name: 'Test local',
  phone: `0700 ${String(Math.floor(Math.random() * 1000)).padStart(3, '0')} ${String(Math.floor(Math.random() * 1000)).padStart(3, '0')}`,
  email: '',
  delivery: 'pickup',
  address: '',
  message: '',
  projectNote: '',
  needsHelp: false,
  ...overrides,
})

const newRequest = async () => {
  const result = await createPhoneRequest(createContext(db, actors.vanzari), contact())
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data
}

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 4 })
  root = await mkdtemp(path.join(tmpdir(), 'mateka-admin-cereri-'))
  process.env.STORAGE_DIR = root
  process.env.BETTER_AUTH_URL = ORIGIN
  for (const role of ['vanzari', 'depozit', 'vede', 'admin', 'altfel'] as TeamRole[]) actors[role] = await actorWith(role)
})

afterAll(async () => {
  await db.$client.end()
  await rm(root, { recursive: true, force: true })
})

beforeEach(() => {
  revalidated.length = 0
})

describe('paginile după rol', () => {
  it('lista și cererea: cu „Vede” la Cereri; „Cerere primită la telefon”: cu „Adaugă”', async () => {
    const { id } = await newRequest()
    const pages = {
      list: () => RequestsPage({ searchParams: Promise.resolve({ lista: 'oferta', cauta: 'test' }) }),
      detail: () => RequestPage({ params: Promise.resolve({ id: String(id) }) }),
      create: () => NewRequestPage(),
      missing: () => RequestPage({ params: Promise.resolve({ id: '999999' }) }),
      odd: () => RequestPage({ params: Promise.resolve({ id: 'abc' }) }),
    }
    const OPENS: Record<TeamRole, (keyof typeof pages)[]> = {
      vanzari: ['list', 'detail', 'create'],
      depozit: ['list', 'detail'],
      vede: ['list', 'detail'],
      admin: ['list', 'detail', 'create'],
      altfel: [],
    }
    for (const role of Object.keys(OPENS) as TeamRole[]) {
      current = actors[role]
      for (const name of Object.keys(pages) as (keyof typeof pages)[]) {
        if (OPENS[role].includes(name)) await expect(pages[name](), `${role} ${name}`).resolves.toBeTruthy()
        else await expect(pages[name](), `${role} ${name}`).rejects.toThrow('NEXT_NOT_FOUND')
      }
    }
  })

  it('Acasă se deschide pentru oricine are cont (cu sau fără cereri)', async () => {
    for (const role of ['vanzari', 'altfel', 'admin'] as TeamRole[]) {
      current = actors[role]
      await expect(HomePage()).resolves.toBeTruthy()
    }
  })
})

describe('acțiunile', () => {
  it('trec prin servicii: drepturile și versiunile de acolo; adminul se reface doar după o schimbare', async () => {
    current = actors.vanzari
    const created = await actions.createPhoneRequestAction({
      ...contact({ name: 'Test local acțiuni' }),
      lines: [{ source: 'manual', kind: 'product', label: 'Cuie', quantity: '2', unit: 'kg' }],
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    expect(revalidated).toEqual(['/'])

    const [row] = await db.select().from(quoteRequests).where(eq(quoteRequests.id, created.data.id))
    const line = await actions.updateOfferAction({ requestId: created.data.id, version: row!.version, validDays: '10' })
    expect(line).toMatchObject({ ok: true, data: { version: row!.version + 1 } })

    revalidated.length = 0
    // Versiune veche: conflict, fără refacere.
    expect(await actions.changeStageAction({ id: created.data.id, version: row!.version, stage: 'asteapta' })).toMatchObject({
      ok: false,
      error: { code: 'conflict' },
    })
    expect(revalidated).toEqual([])

    // „Doar se uită”: nu poate schimba, dar vede previzualizarea și caută produse doar cu drept.
    current = actors.vede
    expect(await actions.addNoteAction({ requestId: created.data.id, text: 'Nu' })).toMatchObject({ ok: false, error: { code: 'forbidden' } })
    expect((await actions.previewOfferAction(created.data.id)).ok).toBe(true)
    expect((await actions.searchProductsAction('cuie')).ok).toBe(true)
    current = actors.depozit
    expect(await actions.searchCustomersAction('test')).toMatchObject({ ok: false, error: { code: 'forbidden' } })
  })

  it('ștergerea reface adminul ca orice schimbare (meniul, listele); o ștergere refuzată, nu', async () => {
    current = actors.admin
    const { id, version } = await newRequest()
    expect(await actions.deleteRequestAction({ id, version: version + 5 })).toMatchObject({ ok: false, error: { code: 'conflict' } })
    expect(revalidated).toEqual([])
    expect(await actions.deleteRequestAction({ id, version })).toMatchObject({ ok: true })
    expect(revalidated).toEqual(['/'])
  })
})

describe('POST /cereri/[id]/fisiere', () => {
  const multipart = async (fields: Record<string, string | File>, headers: Record<string, string> = {}) => {
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.append(key, value)
    const encoded = new Response(form)
    const body = new Uint8Array(await encoded.arrayBuffer())
    return { body, headers: { 'content-type': encoded.headers.get('content-type')!, 'content-length': String(body.byteLength), ...headers } }
  }
  const post = (id: number | string, as: Actor | null, request: { body: BodyInit | null; headers: Record<string, string> }) => {
    current = as
    return upload(new Request(`${ORIGIN}/cereri/${id}/fisiere`, { method: 'POST', ...request }), { params: Promise.resolve({ id: String(id) }) })
  }

  it('o poză: 201, legată de cerere, cu extensia după tipul real', async () => {
    const { id, version } = await newRequest()
    const response = await post(id, actors.vanzari, await multipart({ file: new File([PNG], 'lista.exe', { type: 'image/png' }) }))
    expect(response.status).toBe(201)
    const body = (await response.json()) as { ok: true; data: { fileId: number; version: number } }
    expect(body.data.version).toBe(version + 1)
    const [link] = await db.select().from(quoteRequestFiles).where(eq(quoteRequestFiles.fileId, body.data.fileId))
    expect(link!.requestId).toBe(id)
    const [file] = await db.select().from(files).where(eq(files.id, body.data.fileId))
    expect(file).toMatchObject({ originalName: 'lista.png', visibility: 'private', uploadedById: actors.vanzari.id })
  })

  it('Word: 400; fără drept: 403; altă origine: 403; peste 10 MB: 413; cerere inexistentă: 404', async () => {
    const { id } = await newRequest()
    const word = await post(id, actors.vanzari, await multipart({ file: new File([DOC], 'a.doc', { type: 'application/msword' }) }))
    expect(word.status).toBe(400)
    expect(((await word.json()) as { error: { fields: { file: string } } }).error.fields.file).toMatch(/PDF/)
    expect((await post(id, actors.vede, await multipart({ file: new File([PNG], 'a.png', { type: 'image/png' }) }))).status).toBe(403)
    expect((await post(id, actors.vanzari, await multipart({ file: new File([PNG], 'a.png', { type: 'image/png' }) }, { origin: 'https://rau.example.com' }))).status).toBe(403)
    const big = await post(id, actors.vanzari, {
      body: null,
      headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(10_000_000 + 64 * 1024 + 1) },
    })
    expect(big.status).toBe(413)
    expect((await post(999_999, actors.vanzari, await multipart({ file: new File([PNG], 'a.png', { type: 'image/png' }) }))).status).toBe(404)
  })

  it('fără Content-Length: 411; cerere venită de pe alt site (sec-fetch-site): 403', async () => {
    const { id } = await newRequest()
    const noLength = await multipart({ file: new File([PNG], 'a.png', { type: 'image/png' }) })
    delete (noLength.headers as Record<string, string>)['content-length']
    expect((await post(id, actors.vanzari, noLength)).status).toBe(411)
    const crossSite = await multipart({ file: new File([PNG], 'a.png', { type: 'image/png' }) }, { 'sec-fetch-site': 'cross-site' })
    expect((await post(id, actors.vanzari, crossSite)).status).toBe(403)
  })

  it('un HEIC fără tip declarat (de pe iPhone) se recunoaște după octeți: 201', async () => {
    const { id } = await newRequest()
    const heic = Uint8Array.from([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31])
    const response = await post(id, actors.vanzari, await multipart({ file: new File([heic], 'IMG_0001', { type: '' }) }))
    expect(response.status).toBe(201)
    const body = (await response.json()) as { data: { fileId: number } }
    const [file] = await db.select().from(files).where(eq(files.id, body.data.fileId))
    expect(file).toMatchObject({ mimeType: 'image/heic', originalName: 'IMG_0001.heic' })
  })
})
