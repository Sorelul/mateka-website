/**
 * Mașinile și actele lor, pe baza de test: drepturile (`flota`), numărul unic printre mașinile în
 * folosință, versiunile, seriile de acte (reînnoire, „Nu se mai reînnoiește”), lista cu cele mai urgente
 * primele și istoricul scris în aceeași tranzacție.
 */
import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { auditLog, vehicleDocuments, vehicles } from '@mateka/db/schema'
import { and, desc, eq, isNull } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import {
  addVehicleDocument,
  createVehicle,
  deleteVehicle,
  deleteVehicleDocument,
  DOCUMENT_CONFLICT,
  getVehicle,
  listVehicles,
  setVehicleArchived,
  setVehicleDocumentClosed,
  updateVehicle,
  updateVehicleDocument,
  updateVehicleKm,
  PAPER_CHANGED,
  VEHICLE_CONFLICT,
} from '../src/services/fleet'
import { normalizeSearch } from '../src/search'
import { contextFor, createTestUser, testDb } from './helpers'

let db: Db
let admin: Actor
let depozit: Actor
let vede: Actor
let vanzari: Actor
/** Doar „Vede” și „Adaugă” la Mașini. */
let addOnly: Actor
/** Doar „Vede” și „Modifică” la Mașini. */
let updateOnly: Actor

/** 30 noiembrie 2026, 12:00 în București. */
const NOW = new Date('2026-11-30T10:00:00Z')
const ctx = (actor: Actor | null, now = NOW) => contextFor(db, actor, now)

let plateCounter = 0
/** Un număr de probă, unic în rulare: „TL 01 TAB”. */
const testPlate = () => {
  plateCounter += 1
  const letters = randomUUID().replace(/[^a-f]/g, '').slice(0, 2).toUpperCase().padEnd(2, 'X')
  return `TL ${String(plateCounter).padStart(2, '0')} T${letters}`
}

const vehicleForm = (overrides: Record<string, unknown> = {}) => ({
  kind: 'duba',
  plate: testPlate(),
  name: 'Test local',
  brand: '',
  model: '',
  year: '',
  vin: '',
  note: '',
  km: '',
  ...overrides,
})

const documentForm = (overrides: Record<string, unknown> = {}) => ({
  kind: 'itp',
  label: '',
  validFrom: '',
  validUntil: '2027-03-12',
  reference: '',
  provider: '',
  cost: '',
  note: '',
  ...overrides,
})

const newVehicle = async (overrides: Record<string, unknown> = {}) => {
  const result = await createVehicle(ctx(admin), vehicleForm(overrides))
  if (!result.ok) throw new Error(`n-a mers adăugarea: ${result.error.message}`)
  return result.data.id
}

/** Actul de acum al seriei, așa cum l-ar vedea omul pe pagină (îl trimite formularul ca `currentId`). */
const currentOf = async (vehicleId: number, kind: string, label: string) => {
  const labelKey = kind === 'altul' ? normalizeSearch(label) : null
  const [row] = await db
    .select({ id: vehicleDocuments.id })
    .from(vehicleDocuments)
    .where(
      and(
        eq(vehicleDocuments.vehicleId, vehicleId),
        eq(vehicleDocuments.kind, kind as 'itp'),
        labelKey === null ? isNull(vehicleDocuments.labelKey) : eq(vehicleDocuments.labelKey, labelKey),
      ),
    )
    .orderBy(desc(vehicleDocuments.validUntil), desc(vehicleDocuments.id))
    .limit(1)
  return row?.id ?? null
}

/** Formularul unui act nou, cu `currentId` luat din bază (dacă testul nu-l dă el). */
const paperInput = async (vehicleId: number, overrides: Record<string, unknown> = {}) => {
  const form = documentForm({ vehicleId, ...overrides })
  const currentId = 'currentId' in overrides ? overrides.currentId : await currentOf(vehicleId, form.kind, form.label)
  return { ...form, currentId }
}

const addPaper = async (vehicleId: number, overrides: Record<string, unknown> = {}, actor = admin) => {
  const result = await addVehicleDocument(ctx(actor), await paperInput(vehicleId, overrides))
  if (!result.ok) throw new Error(`n-a mers actul: ${result.error.message}`)
  return result.data.id
}

const documentRow = async (id: number) => {
  const [row] = await db.select().from(vehicleDocuments).where(eq(vehicleDocuments.id, id))
  return row!
}

const vehicleRow = async (id: number) => {
  const [row] = await db.select().from(vehicles).where(eq(vehicles.id, id))
  return row
}

const auditRows = (vehicleId: number) =>
  db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, 'vehicle'), eq(auditLog.entityId, String(vehicleId))))
    .orderBy(auditLog.id)

const details = async (id: number, now = NOW) => {
  const result = await getVehicle(ctx(admin, now), id)
  if (!result.ok) throw new Error(result.error.message)
  return result.data
}

beforeAll(async () => {
  db = testDb()
  admin = await createTestUser(db, { role: 'admin' })
  depozit = await createTestUser(db, { role: 'depozit' })
  vede = await createTestUser(db, { role: 'vede' })
  vanzari = await createTestUser(db, { role: 'vanzari' })
  addOnly = await createTestUser(db, { permissions: { flota: { read: true, create: true } } })
  updateOnly = await createTestUser(db, { permissions: { flota: { read: true, update: true } } })
})

afterAll(async () => {
  await db.$client.end()
})

describe('drepturi', () => {
  it('fără cont sau fără drept la Mașini: forbidden la orice', async () => {
    for (const actor of [null, vanzari]) {
      const c = ctx(actor)
      for (const result of [
        await listVehicles(c),
        await getVehicle(c, 1),
        await createVehicle(c, vehicleForm()),
        await updateVehicle(c, { ...vehicleForm(), id: 1, version: 1 }),
        await updateVehicleKm(c, { id: 1, version: 1, km: '100' }),
        await setVehicleArchived(c, { id: 1, version: 1, archived: true }),
        await deleteVehicle(c, { id: 1, version: 1 }),
        await addVehicleDocument(c, documentForm({ vehicleId: 1 })),
        await updateVehicleDocument(c, { ...documentForm(), id: 1, version: 1 }),
        await setVehicleDocumentClosed(c, { id: 1, version: 1, closed: true }),
        await deleteVehicleDocument(c, { id: 1, version: 1 }),
      ]) {
        expect(result.ok).toBe(false)
        if (!result.ok) expect(result.error.code).toBe('forbidden')
      }
    }
  })

  it('„Depozit” și „Doar se uită” văd, dar nu adaugă și nu schimbă nimic', async () => {
    const id = await newVehicle()
    for (const actor of [depozit, vede]) {
      expect((await listVehicles(ctx(actor))).ok).toBe(true)
      expect((await getVehicle(ctx(actor), id)).ok).toBe(true)
      const plate = testPlate()
      expect(await createVehicle(ctx(actor), vehicleForm({ plate }))).toEqual({
        ok: false,
        error: { code: 'forbidden', message: 'Îți lipsește dreptul „Adaugă” la Mașini. Cere-i unui administrator să ți-l dea.' },
      })
      const added = await addVehicleDocument(ctx(actor), documentForm({ vehicleId: id }))
      expect(added.ok ? null : added.error.code).toBe('forbidden')
    }
    expect(await db.select().from(vehicleDocuments).where(eq(vehicleDocuments.vehicleId, id))).toHaveLength(0)
  })

  it('un act de un fel nou cere „Adaugă”; reînnoirea cere „Modifică”', async () => {
    const id = await newVehicle()
    // Doar „Adaugă”: pune ITP-ul, dar nu-l poate reînnoi.
    await addPaper(id, {}, addOnly)
    const renewal = await addVehicleDocument(ctx(addOnly), await paperInput(id, { validUntil: '2028-03-12' }))
    expect(renewal.ok ? null : renewal.error).toMatchObject({ code: 'forbidden', message: expect.stringContaining('Modifică') })
    // Un act mai vechi decât cel de acum nu e reînnoire: merge cu „Adaugă”.
    const older = await addVehicleDocument(ctx(addOnly), await paperInput(id, { validUntil: '2026-03-12' }))
    expect(older).toMatchObject({ ok: true, data: { renewal: false, older: true, currentUntil: '2027-03-12' } })

    // Doar „Modifică”: reînnoiește ITP-ul, dar nu poate pune un RCA (fel nou).
    const renewed = await addVehicleDocument(ctx(updateOnly), await paperInput(id, { validUntil: '2028-03-12' }))
    expect(renewed).toMatchObject({ ok: true, data: { renewal: true, older: false } })
    const rca = await addVehicleDocument(ctx(updateOnly), await paperInput(id, { kind: 'rca' }))
    expect(rca.ok ? null : rca.error).toMatchObject({ code: 'forbidden', message: expect.stringContaining('Adaugă') })

    const rows = await db.select().from(vehicleDocuments).where(eq(vehicleDocuments.vehicleId, id))
    expect(rows.map((row) => row.kind).sort()).toEqual(['itp', 'itp', 'itp'])
  })
})

describe('mașina', () => {
  it('adaugă, cu numărul scris frumos, cheia lui, kilometrii și istoricul', async () => {
    const result = await createVehicle(
      ctx(admin),
      vehicleForm({ plate: ' tl-77  tst ', name: 'Duba  mare', brand: 'Ford', model: 'Transit', year: '2019', vin: 'wf0xxx123', km: '123.456' }),
    )
    if (!result.ok) throw new Error(result.error.message)
    const row = await vehicleRow(result.data.id)
    expect(row).toMatchObject({
      plate: 'TL-77 TST',
      plateKey: 'TL77TST',
      name: 'Duba mare',
      kind: 'duba',
      year: 2019,
      vin: 'WF0XXX123',
      km: 123456,
      kmUpdatedAt: NOW,
      version: 1,
    })
    expect(row!.searchText).toContain('tl77tst')
    const audit = await auditRows(result.data.id)
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({ action: 'create', actorId: admin.id, summary: 'A adăugat mașina „TL-77 TST · Duba mare” (dubă).' })
    await db.delete(vehicles).where(eq(vehicles.id, result.data.id))
  })

  it('mesaje pe câmp, în română; un stivuitor merge fără număr', async () => {
    const missing = await createVehicle(ctx(admin), vehicleForm({ kind: 'camion', plate: '' }))
    expect(missing.ok ? null : missing.error).toMatchObject({ code: 'invalid', fields: { plate: expect.stringContaining('Scrie numărul') } })
    const badKm = await createVehicle(ctx(admin), vehicleForm({ km: '99999999' }))
    expect(badKm.ok ? null : badKm.error.fields).toHaveProperty('km')
    const forklift = await createVehicle(ctx(admin), vehicleForm({ kind: 'stivuitor', plate: '', name: 'Stivuitorul de test' }))
    const second = await createVehicle(ctx(admin), vehicleForm({ kind: 'stivuitor', plate: '  ', name: 'Alt stivuitor de test' }))
    expect(forklift.ok && second.ok).toBe(true)
    if (forklift.ok) expect(await vehicleRow(forklift.data.id)).toMatchObject({ plate: null, plateKey: null })
  })

  it('numărul e unic printre mașinile în folosință (fără spații, cratime, litere mici)', async () => {
    const plate = testPlate()
    const first = await newVehicle({ plate })
    const again = await createVehicle(ctx(admin), vehicleForm({ plate: plate.toLowerCase().replace(/ /g, '-') }))
    expect(again).toEqual({
      ok: false,
      error: {
        code: 'conflict',
        message: `Mai e o mașină în folosință cu numărul ${plate}.`,
        fields: { plate: `Mai e o mașină în folosință cu numărul ${plate}. Deschide-o pe aceea sau scoate-o întâi din folosință.` },
      },
    })

    // Scoasă din folosință, numărul ei e liber; pusă înapoi, se lovește de cea nouă.
    expect((await setVehicleArchived(ctx(admin), { id: first, version: 1, archived: true })).ok).toBe(true)
    const replacement = await newVehicle({ plate })
    const restore = await setVehicleArchived(ctx(admin), { id: first, version: 2, archived: false })
    expect(restore.ok ? null : restore.error).toMatchObject({ code: 'conflict', fields: { plate: expect.stringContaining(plate) } })
    expect((await vehicleRow(first))!.archivedAt).not.toBeNull()

    // La schimbare: alt număr luat de altă mașină în folosință.
    const other = await newVehicle()
    const taken = await updateVehicle(ctx(admin), { ...vehicleForm({ plate }), id: other, version: 1 })
    expect(taken.ok ? null : taken.error).toMatchObject({ code: 'conflict', fields: { plate: expect.any(String) } })
    expect(replacement).toBeGreaterThan(0)
  })

  it('două adăugări simultane cu același număr: una trece, cealaltă primește conflict pe câmp', async () => {
    const plate = testPlate()
    const results = await Promise.all([1, 2, 3].map(() => createVehicle(ctx(admin), vehicleForm({ plate }))))
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    for (const result of results.filter((item) => !item.ok)) {
      expect(result.ok ? null : result.error).toMatchObject({ code: 'conflict', fields: { plate: expect.any(String) } })
    }
  })

  it('schimbă cu versiunea văzută; versiunea veche dă conflict; fără schimbare, aceeași versiune', async () => {
    const id = await newVehicle({ brand: 'Ford' })
    const plate = (await vehicleRow(id))!.plate
    const same = await updateVehicle(ctx(admin), { ...vehicleForm({ plate, brand: 'Ford' }), id, version: 1 })
    expect(same).toEqual({ ok: true, data: { id, version: 1 } })
    const saved = await updateVehicle(ctx(admin), { ...vehicleForm({ plate, brand: 'Iveco', name: 'Camionul' }), id, version: 1 })
    expect(saved).toEqual({ ok: true, data: { id, version: 2 } })
    const stale = await updateVehicle(ctx(admin), { ...vehicleForm({ plate, brand: 'MAN' }), id, version: 1 })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: VEHICLE_CONFLICT } })
    const audit = await auditRows(id)
    expect(audit.at(-1)).toMatchObject({ action: 'update', summary: `A schimbat mașina „${plate} · Camionul”: numele, marca.` })
    expect(audit.at(-1)!.changes).toMatchObject({ brand: { from: 'Ford', to: 'Iveco' } })
  })

  it('kilometrii: se scriu cu ziua și cresc versiunea', async () => {
    const id = await newVehicle()
    const result = await updateVehicleKm(ctx(admin), { id, version: 1, km: '150 000' })
    expect(result).toEqual({ ok: true, data: { id, version: 2 } })
    expect(await vehicleRow(id)).toMatchObject({ km: 150000, kmUpdatedAt: NOW })
    const bad = await updateVehicleKm(ctx(admin), { id, version: 2, km: 'mult' })
    expect(bad.ok ? null : bad.error.fields).toHaveProperty('km')
    expect((await auditRows(id)).at(-1)!.summary).toContain('150.000 km')
  })

  it('id-uri ciudate: not_found sau invalid, nu eroare din Postgres', async () => {
    expect((await getVehicle(ctx(admin), '99999999999')).ok).toBe(false)
    expect((await getVehicle(ctx(admin), 'abc')).ok).toBe(false)
    const result = await updateVehicle(ctx(admin), { ...vehicleForm(), id: -1, version: 1 })
    expect(result.ok ? null : result.error.code).toBe('invalid')
    const missing = await addVehicleDocument(ctx(admin), documentForm({ vehicleId: 2_000_000_000, currentId: null }))
    expect(missing.ok ? null : missing.error.code).toBe('not_found')
  })

  it('șterge mașina cu actele ei; istoricul le păstrează', async () => {
    const id = await newVehicle()
    await addPaper(id)
    await addPaper(id, { kind: 'rca', cost: '1.450,50' })
    const stale = await deleteVehicle(ctx(admin), { id, version: 2 })
    expect(stale.ok ? null : stale.error.code).toBe('conflict')
    const result = await deleteVehicle(ctx(admin), { id, version: 1 })
    expect(result).toMatchObject({ ok: true, data: { id, documentCount: 2 } })
    expect(await vehicleRow(id)).toBeUndefined()
    expect(await db.select().from(vehicleDocuments).where(eq(vehicleDocuments.vehicleId, id))).toHaveLength(0)
    const last = (await auditRows(id)).at(-1)!
    expect(last).toMatchObject({ action: 'delete', summary: expect.stringContaining('cu 2 acte') })
    const removed = last.changes as unknown as { documents: { from: { costBani: number | null }[] } }
    expect(removed.documents.from.map((d) => d.costBani)).toEqual([
      null,
      145050,
    ])
  })

  it('dacă istoricul nu se poate scrie, mașina nu rămâne scrisă', async () => {
    const ghost: Actor = { ...admin, id: `nu-exista-${randomUUID()}` }
    const plate = testPlate()
    await expect(createVehicle(ctx(ghost), vehicleForm({ plate }))).rejects.toThrow()
    expect(await db.select().from(vehicles).where(eq(vehicles.plate, plate))).toHaveLength(0)
  })
})

describe('lista', () => {
  it('cele mai urgente primele; căutare după număr, nume, marcă; cele scoase doar la cerere', async () => {
    const tag = `Lista ${randomUUID().slice(0, 6)}`
    const ok = await newVehicle({ name: `${tag} ok`, kind: 'remorca' })
    await addPaper(ok, { validUntil: '2027-06-01' })
    await addPaper(ok, { kind: 'rca', validUntil: '2027-06-01' })
    const expired = await newVehicle({ name: `${tag} expirat`, kind: 'remorca', brand: 'Schmitz' })
    await addPaper(expired, { validUntil: '2026-11-27' })
    await addPaper(expired, { kind: 'rca', validUntil: '2027-06-01' })
    const soon = await newVehicle({ name: `${tag} curând`, kind: 'remorca' })
    await addPaper(soon, { validUntil: '2026-12-12' })
    await addPaper(soon, { kind: 'rca', validUntil: '2027-06-01' })
    const missing = await newVehicle({ name: `${tag} lipsă`, kind: 'remorca' })
    await addPaper(missing, { validUntil: '2027-06-01' })
    const archived = await newVehicle({ name: `${tag} scoasă`, kind: 'remorca' })
    await setVehicleArchived(ctx(admin), { id: archived, version: 1, archived: true })

    const list = await listVehicles(ctx(admin), { search: tag })
    if (!list.ok) throw new Error(list.error.message)
    expect(list.data.today).toBe('2026-11-30')
    expect(list.data.items.map((item) => item.id)).toEqual([expired, soon, missing, ok])
    expect(list.data.counts).toEqual({ expired: 1, soon: 1, missing: 1 })
    const first = list.data.items[0]!
    expect(first.chips.map((chip) => `${chip.text} · ${chip.when}`)).toEqual([
      'ITP până la 27.11.2026 · a expirat de 3 zile',
      'RCA până la 01.06.2027 · încă 183 de zile',
    ])
    expect(list.data.items[2]!.chips.find((chip) => chip.state === 'missing')?.text).toBe('RCA lipsește')

    const withArchived = await listVehicles(ctx(admin), { search: tag, archived: true })
    if (!withArchived.ok) throw new Error(withArchived.error.message)
    expect(withArchived.data.items.at(-1)).toMatchObject({ id: archived, archived: true, chips: [] })

    const plate = (await vehicleRow(expired))!.plate!
    for (const search of [plate.replace(/ /g, '').toLowerCase(), `${plate.replace(/ /g, '-')} ${tag}`, `${tag} schmitz`]) {
      const found = await listVehicles(ctx(admin), { search })
      expect(found.ok ? found.data.items.map((item) => item.id) : null, search).toEqual([expired])
    }
  })

  it('ziua e cea din București: la 00:30 actul valabil „ieri” a expirat', async () => {
    const id = await newVehicle({ kind: 'remorca' })
    await addPaper(id, { validUntil: '2026-11-29' })
    const late = new Date('2026-11-29T22:30:00Z')
    const vehicle = await details(id, late)
    expect(vehicle.today).toBe('2026-11-30')
    expect(vehicle.series[0]!.deadline).toEqual({ state: 'expired', days: -1, text: 'a expirat ieri' })
    const before = await details(id, new Date('2026-11-29T21:30:00Z'))
    expect(before.series[0]!.deadline?.text).toBe('expiră azi')
  })
})

describe('actele', () => {
  it('reînnoirea: actul nou devine cel de acum, cel vechi rămâne dedesubt; istoricul spune ce s-a întâmplat', async () => {
    const id = await newVehicle()
    const first = await addPaper(id, { validFrom: '2025-03-13', validUntil: '2026-03-12', provider: 'Stația de test' })
    const second = await addPaper(id, { validFrom: '13.03.2026', validUntil: '12.03.2027', cost: '250' })
    const vehicle = await details(id)
    const itp = vehicle.series.find((item) => item.kind === 'itp')!
    expect(itp.current).toMatchObject({ id: second, validFrom: '2026-03-13', validUntil: '2027-03-12', costBani: 25000, createdByName: 'Test local' })
    expect(itp.older.map((item) => item.id)).toEqual([first])
    expect(vehicle.missing).toEqual(['rca', 'rovinieta'])
    const audit = await auditRows(id)
    expect(audit.at(-2)!.summary).toMatch(/^A adăugat ITP la „TL .+ · Test local”, valabil până la 12\.03\.2026\.$/)
    expect(audit.at(-1)!.summary).toMatch(/^A reînnoit ITP la „.+”: acum e valabil până la 12\.03\.2027\.$/)
  })

  it('„altul” cere nume; același nume fără diacritice e aceeași serie', async () => {
    const id = await newVehicle()
    const noLabel = await addVehicleDocument(ctx(admin), documentForm({ vehicleId: id, kind: 'altul', currentId: null }))
    expect(noLabel.ok ? null : noLabel.error.fields).toHaveProperty('label')
    await addPaper(id, { kind: 'altul', label: 'Verificare extinctor', validUntil: '2026-12-01' })
    const renewed = await addVehicleDocument(
      ctx(admin),
      await paperInput(id, { kind: 'altul', label: 'verificare  EXTINCTOR', validUntil: '2027-12-01' }),
    )
    expect(renewed).toMatchObject({ ok: true, data: { renewal: true } })
    // Un ITP cu etichetă: eticheta nu se păstrează (doar „altul” are nume).
    const itp = await addPaper(id, { kind: 'itp', label: 'ceva' })
    expect(await documentRow(itp)).toMatchObject({ label: null, labelKey: null })
    const series = (await details(id)).series
    expect(series.map((item) => [item.key, item.older.length])).toEqual([
      ['itp', 0],
      ['altul:verificare extinctor', 1],
    ])
  })

  it('„Nu se mai reînnoiește”: doar pe actul de acum; fără alertă și fără „lipsește”; un act nou o scoate', async () => {
    const id = await newVehicle()
    const old = await addPaper(id, { kind: 'rovinieta', validUntil: '2025-11-01' })
    const current = await addPaper(id, { kind: 'rovinieta', validUntil: '2026-11-01' })

    const onOld = await setVehicleDocumentClosed(ctx(admin), { id: old, version: 1, closed: true })
    expect(onOld.ok ? null : onOld.error.code).toBe('conflict')
    expect((await setVehicleDocumentClosed(ctx(depozit), { id: current, version: 1, closed: true })).ok).toBe(false)

    const closed = await setVehicleDocumentClosed(ctx(admin), { id: current, version: 1, closed: true })
    expect(closed).toEqual({ ok: true, data: { id: current, version: 2 } })
    let vehicle = await details(id)
    const rovinieta = vehicle.series.find((item) => item.kind === 'rovinieta')!
    expect(rovinieta).toMatchObject({ closed: true, deadline: null })
    expect(vehicle.missing).toEqual(['itp', 'rca'])
    expect(vehicle.chips.map((chip) => chip.title)).toEqual(['ITP', 'RCA'])

    const stale = await setVehicleDocumentClosed(ctx(admin), { id: current, version: 1, closed: false })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: DOCUMENT_CONFLICT } })

    // Un act mai vechi decât cel de acum intră la cele de dinainte: seria rămâne oprită.
    const backfill = await addVehicleDocument(ctx(admin), await paperInput(id, { kind: 'rovinieta', validUntil: '2024-11-01' }))
    expect(backfill).toMatchObject({ ok: true, data: { renewal: false, older: true, currentUntil: '2026-11-01' } })
    vehicle = await details(id)
    expect(vehicle.series.find((item) => item.kind === 'rovinieta')).toMatchObject({ closed: true, current: { id: current } })
    expect((await documentRow(current)).closedAt).not.toBeNull()
    expect((await auditRows(id)).at(-1)!.summary).toMatch(
      /^A pus la actele de dinainte Rovinietă valabil până la 01\.11\.2024, la „.+” \(cel de acum e valabil până la 01\.11\.2026\)\.$/,
    )

    // Un act care devine cel de acum pornește iar seria.
    const renewed = await addPaper(id, { kind: 'rovinieta', validUntil: '2027-11-01' })
    vehicle = await details(id)
    expect(vehicle.series.find((item) => item.kind === 'rovinieta')).toMatchObject({
      closed: false,
      current: { id: renewed },
      deadline: { state: 'ok' },
    })
    expect((await documentRow(current)).closedAt).toBeNull()
    expect((await auditRows(id)).at(-1)!.summary).toContain('acum e valabil până la 01.11.2027. Se reînnoiește din nou.')
  })

  it('„Nu se mai reînnoiește” rămâne pe actul de acum când o schimbare de dată sau o ștergere schimbă care e acela', async () => {
    const id = await newVehicle()
    const a = await addPaper(id, { kind: 'casco', validUntil: '2024-06-01' })
    const b = await addPaper(id, { kind: 'casco', validUntil: '2025-06-01' })
    const c = await addPaper(id, { kind: 'casco', validUntil: '2026-06-01' })
    await setVehicleDocumentClosed(ctx(admin), { id: c, version: 1, closed: true })

    // C mutat (greșeală) înaintea lui B: B devine cel de acum și primește oprirea.
    const moved = await updateVehicleDocument(ctx(admin), { ...documentForm({ kind: 'casco', validUntil: '2023-06-01' }), id: c, version: 2 })
    expect(moved).toEqual({ ok: true, data: { id: c, version: 4 } })
    expect((await documentRow(b)).closedAt).not.toBeNull()
    expect((await documentRow(c)).closedAt).toBeNull()
    expect((await details(id)).series.find((item) => item.kind === 'casco')).toMatchObject({ closed: true, current: { id: b } })

    // Ștergerea unui act vechi nu schimbă nimic; ștergerea celui de acum mută oprirea pe A.
    expect((await deleteVehicleDocument(ctx(admin), { id: c, version: 4 })).ok).toBe(true)
    expect((await documentRow(b)).closedAt).not.toBeNull()
    expect((await deleteVehicleDocument(ctx(admin), { id: b, version: (await documentRow(b)).version })).ok).toBe(true)
    const rows = await db.select().from(vehicleDocuments).where(eq(vehicleDocuments.vehicleId, id))
    expect(rows.map((row) => [row.id, row.closedAt !== null])).toEqual([[a, true]])
  })

  it('reînnoiri pornite din aceeași pagină: doar prima trece, a doua primește conflict', async () => {
    const id = await newVehicle()
    const seen = await addPaper(id, { validUntil: '2026-12-12' })
    const first = await addVehicleDocument(ctx(admin), await paperInput(id, { validUntil: '2027-12-12', currentId: seen }))
    expect(first.ok).toBe(true)
    const second = await addVehicleDocument(ctx(admin), await paperInput(id, { validUntil: '2027-12-12', currentId: seen }))
    expect(second).toEqual({ ok: false, error: { code: 'conflict', message: PAPER_CHANGED } })
    // Un fel nou, văzut ca „lipsește”, dar pus între timp de altcineva.
    await addPaper(id, { kind: 'rca' })
    const late = await addVehicleDocument(ctx(admin), await paperInput(id, { kind: 'rca', currentId: null }))
    expect(late.ok ? null : late.error.code).toBe('conflict')
    expect(await addVehicleDocument(ctx(admin), documentForm({ vehicleId: id }))).toMatchObject({ ok: false, error: { code: 'invalid' } })

    // În aceeași clipă: exact una trece.
    const latest = await currentOf(id, 'itp', '')
    const results = await Promise.all(
      [1, 2, 3].map(() => addVehicleDocument(ctx(admin), documentForm({ vehicleId: id, validUntil: '2028-12-12', currentId: latest }))),
    )
    expect(results.filter((result) => result.ok)).toHaveLength(1)
    const itps = await db
      .select()
      .from(vehicleDocuments)
      .where(and(eq(vehicleDocuments.vehicleId, id), eq(vehicleDocuments.kind, 'itp')))
    expect(itps).toHaveLength(3)
  })

  it('o ultimă zi la peste 5 ani cere confirmare („Sigur 2072?”), și la adăugare, și la schimbare', async () => {
    const id = await newVehicle()
    const far = await addVehicleDocument(ctx(admin), await paperInput(id, { validUntil: '2072-03-12' }))
    expect(far).toEqual({
      ok: false,
      error: {
        code: 'invalid',
        message: 'Verifică ultima zi a actului.',
        fields: {
          validUntil: 'Sigur 2072? E peste mai mult de 5 ani. Verifică anul; dacă e bun, apasă încă o dată pe salvare.',
          confirm: 'validUntil',
        },
      },
    })
    // Până la 5 ani fără întrebare; peste, cu confirmarea.
    const fine = await addPaper(id, { validUntil: '2031-11-30' })
    expect(await addVehicleDocument(ctx(admin), await paperInput(id, { validUntil: '2031-12-01' }))).toMatchObject({
      ok: false,
      error: { fields: { confirm: 'validUntil' } },
    })
    const confirmed = await addVehicleDocument(ctx(admin), await paperInput(id, { validUntil: '2072-03-12', confirmFarDate: true }))
    expect(confirmed.ok).toBe(true)
    if (!confirmed.ok) return

    // La schimbare: doar dacă se schimbă ultima zi.
    const note = await updateVehicleDocument(ctx(admin), {
      ...documentForm({ validUntil: '2072-03-12', note: 'verificat' }),
      id: confirmed.data.id,
      version: 1,
    })
    expect(note.ok).toBe(true)
    const moved = await updateVehicleDocument(ctx(admin), { ...documentForm({ validUntil: '2032-03-12' }), id: fine, version: 1 })
    expect(moved.ok ? null : moved.error.fields).toMatchObject({ confirm: 'validUntil', validUntil: expect.stringContaining('Sigur 2032?') })
  })

  it('ștergerea actului de acum dintr-o serie oprită lasă seria oprită', async () => {
    const id = await newVehicle()
    const previous = await addPaper(id, { kind: 'casco', validUntil: '2025-06-01' })
    const current = await addPaper(id, { kind: 'casco', validUntil: '2026-06-01' })
    await setVehicleDocumentClosed(ctx(admin), { id: current, version: 1, closed: true })
    expect((await deleteVehicleDocument(ctx(depozit), { id: current, version: 2 })).ok).toBe(false)
    expect(await deleteVehicleDocument(ctx(admin), { id: current, version: 2 })).toEqual({ ok: true, data: { id: current, vehicleId: id } })
    expect((await documentRow(previous)).closedAt).not.toBeNull()
    expect((await details(id)).series.find((item) => item.kind === 'casco')).toMatchObject({ closed: true, current: { id: previous } })
  })

  it('schimbarea unui act: versiunea, felul rămâne, numele „altul” trece pe toată seria', async () => {
    const id = await newVehicle()
    const itp = await addPaper(id, { validUntil: '2027-03-12' })
    const changed = await updateVehicleDocument(ctx(admin), {
      ...documentForm({ kind: 'rca', validUntil: '2027-03-13', cost: '300' }),
      id: itp,
      version: 1,
    })
    expect(changed).toEqual({ ok: true, data: { id: itp, version: 2 } })
    expect(await documentRow(itp)).toMatchObject({ kind: 'itp', validUntil: '2027-03-13', costBani: 30000 })
    expect((await auditRows(id)).at(-1)!.summary).toContain('ultima zi: 12.03.2027 → 13.03.2027, costul: — → 300,00 lei')
    const stale = await updateVehicleDocument(ctx(admin), { ...documentForm(), id: itp, version: 1 })
    expect(stale).toEqual({ ok: false, error: { code: 'conflict', message: DOCUMENT_CONFLICT } })

    const a = await addPaper(id, { kind: 'altul', label: 'Extinctr', validUntil: '2025-01-01' })
    const b = await addPaper(id, { kind: 'altul', label: 'Extinctr', validUntil: '2026-01-01' })
    await addPaper(id, { kind: 'altul', label: 'Trusa medicală', validUntil: '2026-01-01' })
    const renamed = await updateVehicleDocument(ctx(admin), {
      ...documentForm({ kind: 'altul', label: 'Extinctor', validUntil: '2026-01-01' }),
      id: b,
      version: 1,
    })
    expect(renamed.ok).toBe(true)
    expect(await documentRow(a)).toMatchObject({ label: 'Extinctor', labelKey: 'extinctor' })
    const collision = await updateVehicleDocument(ctx(admin), {
      ...documentForm({ kind: 'altul', label: 'trusa medicala', validUntil: '2026-01-01' }),
      id: b,
      version: 2,
    })
    expect(collision.ok ? null : collision.error).toMatchObject({ code: 'invalid', fields: { label: expect.stringContaining('are deja') } })
  })

  it('o mașină scoasă din folosință nu are alerte și nici „lipsește”', async () => {
    const id = await newVehicle()
    await addPaper(id, { validUntil: '2026-01-01' })
    await setVehicleArchived(ctx(admin), { id, version: 1, archived: true })
    const vehicle = await details(id)
    expect(vehicle.chips).toEqual([])
    expect(vehicle.missing).toEqual([])
    expect((await auditRows(id)).at(-1)).toMatchObject({ summary: expect.stringContaining('A scos din folosință'), changes: { inUse: { from: true, to: false } } })
  })
})
