/**
 * Clienți în admin: rutele de fișiere (servire după drept, 404-uri, limita de mărime înainte de citire,
 * aceeași origine) și paginile după drepturi. Sesiunea e înlocuită: fiecare test alege colegul.
 * Colegii de probă: „Test local”, @example.com.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readdir, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { permissionsForRole, type TeamRole, type UserPermissions } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import { createCustomer } from '@mateka/core/services/customers'
import { saveFile, storagePath } from '@mateka/core/storage'
import { createDb, type Db } from '@mateka/db'
import { customerFiles, files, quoteRequestFiles, quoteRequests, users } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'

let db: Db
let root: string
let current: Actor | null = null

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
  usePathname: () => '/clienti',
  useSearchParams: () => new URLSearchParams(),
}))

const ORIGIN = 'http://admin.test'
const PDF = new TextEncoder().encode('%PDF-1.7\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\n')
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])

const { GET: serveFile } = await import('../src/app/fisiere/[id]/route')
const { POST: uploadFile } = await import('../src/app/(admin)/clienti/[id]/fisiere/route')
const { default: CustomersPage } = await import('../src/app/(admin)/clienti/page')
const { default: CustomerPage } = await import('../src/app/(admin)/clienti/[id]/page')
const { default: NewCustomerPage } = await import('../src/app/(admin)/clienti/nou/page')
const { default: CustomerDataPage } = await import('../src/app/(admin)/clienti/[id]/date/page')

const actors: Record<string, Actor> = {}

const createActor = async (role: TeamRole, permissions?: UserPermissions): Promise<Actor> => {
  const id = randomUUID()
  const preset = permissionsForRole(role, permissions ?? {})
  await db.insert(users).values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...preset })
  return { id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, active: true, ...preset }
}

const newCustomer = async () => {
  const result = await createCustomer(createContext(db, actors.admin!), {
    name: `Client fișiere ${randomUUID().slice(0, 6)}`,
    kind: 'person',
    company: '',
    cui: '',
    address: '',
    phones: [],
    emails: [],
    tags: '',
  })
  if (!result.ok) throw new Error(JSON.stringify(result.error))
  return result.data.id
}

/** Un fișier privat pe disc și în `files`, legat de un client sau de o cerere. */
const storedFile = async (bytes: Uint8Array, mimeType: string, originalName: string) => {
  const saved = await saveFile({ visibility: 'private', bytes, mimeType }, root)
  if (!saved.ok) throw new Error('n-a mers salvarea')
  const [row] = await db
    .insert(files)
    .values({ visibility: 'private', storageKey: saved.data.storageKey, originalName, mimeType, sizeBytes: bytes.byteLength })
    .returning()
  return row!
}

const get = (id: string | number, as: Actor | null, query = '') => {
  current = as
  return serveFile(new Request(`${ORIGIN}/fisiere/${id}${query}`), { params: Promise.resolve({ id: String(id) }) })
}

/** O cerere multipart ca din browser, cu `Content-Length` pus (undici nu-l pune singur pe un Request). */
const multipart = async (fields: Record<string, string | File>, headers: Record<string, string> = {}) => {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.append(key, value)
  const encoded = new Response(form)
  const body = new Uint8Array(await encoded.arrayBuffer())
  return {
    body,
    headers: { 'content-type': encoded.headers.get('content-type')!, 'content-length': String(body.byteLength), ...headers },
  }
}

const post = async (
  customerId: number | string,
  as: Actor | null,
  request: { body: BodyInit | null; headers: Record<string, string> },
  base = ORIGIN,
) => {
  current = as
  return uploadFile(new Request(`${base}/clienti/${customerId}/fisiere`, { method: 'POST', ...request }), {
    params: Promise.resolve({ id: String(customerId) }),
  })
}

const filesOnDisk = async (): Promise<number> => {
  let total = 0
  const walk = async (dir: string) => {
    if (!existsSync(dir)) return
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) await walk(path.join(dir, entry.name))
      else total += 1
    }
  }
  await walk(root)
  return total
}

beforeAll(async () => {
  db = createDb(inject('databaseUrl'), { max: 4 })
  root = await mkdtemp(path.join(tmpdir(), 'mateka-admin-clienti-'))
  process.env.STORAGE_DIR = root
  process.env.BETTER_AUTH_URL = ORIGIN
  vi.spyOn(console, 'error').mockImplementation(() => {})
  actors.admin = await createActor('admin')
  actors.vanzari = await createActor('vanzari')
  actors.vede = await createActor('vede')
  actors.depozit = await createActor('depozit')
  actors.clientsOnly = await createActor('altfel', { clienti: { read: true, update: true } })
})

afterAll(async () => {
  vi.restoreAllMocks()
  await db.$client.end()
  await rm(root, { recursive: true, force: true })
})

describe('GET /fisiere/[id]', () => {
  it('fișierul clientului, cu headerele de siguranță; PDF-ul se descarcă, poza se deschide în pagină', async () => {
    const customerId = await newCustomer()
    const pdf = await storedFile(PDF, 'application/pdf', 'contract „nou”.pdf')
    const png = await storedFile(PNG, 'image/png', 'schita.png')
    await db.insert(customerFiles).values([
      { customerId, fileId: pdf.id },
      { customerId, fileId: png.id },
    ])

    const response = await get(pdf.id, actors.vede!)
    expect(response.status).toBe(200)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF)
    expect(response.headers.get('content-type')).toBe('application/pdf')
    expect(response.headers.get('content-disposition')).toMatch(/^attachment; filename="contract _nou_.pdf"; filename\*=UTF-8''/)
    expect(response.headers.get('content-security-policy')).toBe('sandbox')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('cache-control')).toBe('private, no-store')

    expect((await get(png.id, actors.clientsOnly!)).headers.get('content-disposition')).toMatch(/^inline;/)
    expect((await get(png.id, actors.clientsOnly!, '?descarca=1')).headers.get('content-disposition')).toMatch(/^attachment;/)
  })

  it('404 fără drept pe ce îl deține, fără cont, pentru fișiere publice, nelegate, inexistente sau lipsă de pe disc', async () => {
    const customerId = await newCustomer()
    const ofCustomer = await storedFile(PDF, 'application/pdf', 'a.pdf')
    await db.insert(customerFiles).values({ customerId, fileId: ofCustomer.id })
    const ofRequest = await storedFile(PNG, 'image/png', 'lista.png')
    const [request] = await db.insert(quoteRequests).values({ name: 'Cerere', phone: '0700000000' }).returning({ id: quoteRequests.id })
    await db.insert(quoteRequestFiles).values({ requestId: request!.id, fileId: ofRequest.id })
    const loose = await storedFile(PDF, 'application/pdf', 'nelegat.pdf')
    const [publicFile] = await db
      .insert(files)
      .values({ visibility: 'public', storageKey: `public/ab/${'c'.repeat(32)}.png`, originalName: 'p.png', mimeType: 'image/png', sizeBytes: 1 })
      .returning()

    // Fișierul clientului: Depozit nu vede clienții. Fișierul cererii: doar-clienți nu vede cererile.
    expect((await get(ofCustomer.id, actors.depozit!)).status).toBe(404)
    expect((await get(ofRequest.id, actors.depozit!)).status).toBe(200)
    expect((await get(ofRequest.id, actors.clientsOnly!)).status).toBe(404)
    for (const id of [ofCustomer.id, ofRequest.id]) expect((await get(id, null)).status).toBe(404)
    for (const id of [loose.id, publicFile!.id, 999_999, 'abc', '..%2F..%2Fetc', '99999999999']) {
      const response = await get(id, actors.admin!)
      expect(response.status, String(id)).toBe(404)
      expect(await response.text()).toBe('Fișierul nu există sau nu ai voie să-l vezi.')
    }

    await unlink(storagePath(ofCustomer.storageKey, root))
    expect((await get(ofCustomer.id, actors.admin!)).status).toBe(404)
  })
})

describe('POST /clienti/[id]/fisiere', () => {
  it('încarcă fișierul cu titlu și notă (201), apoi îl servește', async () => {
    const customerId = await newCustomer()
    const request = await multipart({
      file: new File([PDF], 'factura 1043.pdf', { type: 'application/pdf' }),
      title: 'Factura 1043',
      note: 'Plătită',
    })
    const response = await post(customerId, actors.vanzari!, request)
    expect(response.status).toBe(201)
    const body = (await response.json()) as { ok: true; data: { fileId: number } }
    expect(body.ok).toBe(true)
    const [link] = await db.select().from(customerFiles).where(eq(customerFiles.fileId, body.data.fileId))
    expect(link).toMatchObject({ customerId, title: 'Factura 1043', note: 'Plătită' })
    expect((await get(body.data.fileId, actors.vede!)).status).toBe(200)
  })

  it('peste 10 MB după Content-Length: 413, fără să citească nimic', async () => {
    const customerId = await newCustomer()
    const before = await filesOnDisk()
    let read = false
    // highWaterMark 0: fluxul nu se umple singur; `pull` rulează doar dacă cineva chiar citește corpul.
    const body = new ReadableStream(
      {
        pull() {
          read = true
          throw new Error('corpul nu trebuia citit')
        },
      },
      { highWaterMark: 0 },
    )
    const response = await post(customerId, actors.vanzari!, {
      body,
      headers: { 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(10_000_000 + 64 * 1024 + 1) },
      ...({ duplex: 'half' } as object),
    })
    expect(response.status).toBe(413)
    expect(((await response.json()) as { error: { fields: { file: string } } }).error.fields.file).toMatch(/^Fișierul e prea mare/)
    expect(read).toBe(false)
    expect(await filesOnDisk()).toBe(before)
  })

  it('fără Content-Length: 411; altă origine: 403; fără drept: 403; nimic scris', async () => {
    const customerId = await newCustomer()
    const before = await filesOnDisk()
    const count = await db.$count(files)
    const file = () => new File([PDF], 'a.pdf', { type: 'application/pdf' })

    const noLength = await multipart({ file: file() })
    delete (noLength.headers as Record<string, string>)['content-length']
    expect((await post(customerId, actors.vanzari!, noLength)).status).toBe(411)

    const foreign = await multipart({ file: file() }, { origin: 'https://rau.example.com' })
    expect((await post(customerId, actors.vanzari!, foreign)).status).toBe(403)
    const crossSite = await multipart({ file: file() }, { 'sec-fetch-site': 'cross-site' })
    expect((await post(customerId, actors.vanzari!, crossSite)).status).toBe(403)

    for (const actor of [actors.vede!, actors.depozit!, null]) {
      const response = await post(customerId, actor, await multipart({ file: file() }, { origin: ORIGIN }))
      expect(response.status).toBe(403)
      const body = (await response.json()) as { ok: false; error: { code: string } }
      expect(body.error.code).toBe('forbidden')
    }

    expect(await filesOnDisk()).toBe(before)
    expect(await db.$count(files)).toBe(count)
  })

  it('originea se compară cu adresa publică (BETTER_AUTH_URL), nu cu adresa internă din spatele proxy-ului', async () => {
    const customerId = await newCustomer()
    const internal = 'http://127.0.0.1:3001'
    const file = () => new File([PDF], 'a.pdf', { type: 'application/pdf' })
    const fromAdmin = await post(customerId, actors.vanzari!, await multipart({ file: file() }, { origin: ORIGIN }), internal)
    expect(fromAdmin.status).toBe(201)
    const fromInternal = await post(customerId, actors.vanzari!, await multipart({ file: file() }, { origin: internal }), internal)
    expect(fromInternal.status).toBe(403)
  })

  it('tip nepermis sau fără fișier: 400 cu mesaj pe câmp; client inexistent: 404', async () => {
    const customerId = await newCustomer()
    const exe = await multipart({ file: new File([Uint8Array.from([0x4d, 0x5a, 0, 0])], 'x.pdf', { type: 'application/pdf' }) })
    const bad = await post(customerId, actors.vanzari!, exe)
    expect(bad.status).toBe(400)
    expect(((await bad.json()) as { error: { fields: { file: string } } }).error.fields.file).toMatch(/^Se pot încărca/)

    const empty = await post(customerId, actors.vanzari!, await multipart({ title: 'fără fișier' }))
    expect(empty.status).toBe(400)

    const missing = await post(999_999, actors.vanzari!, await multipart({ file: new File([PDF], 'a.pdf', { type: 'application/pdf' }) }))
    expect(missing.status).toBe(404)
  })
})

describe('paginile după drepturi', () => {
  it('Depozit (fără Clienți) primește 404 la listă, la client și la „Client nou”', async () => {
    const customerId = await newCustomer()
    current = actors.depozit!
    await expect(CustomersPage({ searchParams: Promise.resolve({}) })).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(CustomerPage({ params: Promise.resolve({ id: String(customerId) }) })).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(NewCustomerPage()).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('„Doar se uită” vede lista și clientul, dar nu „Client nou”; un client inexistent dă 404', async () => {
    const customerId = await newCustomer()
    current = actors.vede!
    await expect(CustomersPage({ searchParams: Promise.resolve({ verifica: '1' }) })).resolves.toBeTruthy()
    await expect(CustomerPage({ params: Promise.resolve({ id: String(customerId) }) })).resolves.toBeTruthy()
    await expect(NewCustomerPage()).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(CustomerPage({ params: Promise.resolve({ id: 'nu-exista' }) })).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('„Datele clientului”: Depozit 404; „Doar se uită” și Vânzări o văd; un client inexistent dă 404', async () => {
    const customerId = await newCustomer()
    const page = (id: string) => CustomerDataPage({ params: Promise.resolve({ id }) })
    current = actors.depozit!
    await expect(page(String(customerId))).rejects.toThrow('NEXT_NOT_FOUND')
    for (const actor of [actors.vede!, actors.vanzari!, actors.admin!]) {
      current = actor
      await expect(page(String(customerId))).resolves.toBeTruthy()
    }
    await expect(page('999999')).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('fără drept la cereri, filtrul „De verificat” din adresă se ignoră (nu 404)', async () => {
    current = actors.clientsOnly!
    await expect(CustomersPage({ searchParams: Promise.resolve({ verifica: '1' }) })).resolves.toBeTruthy()
  })
})
