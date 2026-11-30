/**
 * „De făcut azi” la Mașini (`fleetTodo`): null fără „Vede” la Mașini; altfel actele expirate și cele care
 * expiră în cel mult 30 de zile, la mașinile în folosință, pe ziua din București. Seriile oprite și
 * mașinile scoase din folosință nu apar.
 */
import { randomUUID } from 'node:crypto'

import type { Db } from '@mateka/db'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import type { Actor } from '../src/services/context'
import { addVehicleDocument, createVehicle, setVehicleArchived, setVehicleDocumentClosed } from '../src/services/fleet'
import { fleetTodo } from '../src/services/fleet-home'
import { contextFor, createTestUser, testDb } from './helpers'

let db: Db
let admin: Actor
/** Numerele de probă din fișierul ăsta: „TL 11 HOM”, „TL 12 HOM”. */
let plateCounter = 0

const vehicle = async (name: string, kind = 'remorca') => {
  plateCounter += 1
  const plate = `TL ${10 + plateCounter} HOM`
  const result = await createVehicle(contextFor(db, admin), {
    kind,
    plate,
    name,
    brand: '',
    model: '',
    year: '',
    vin: '',
    note: '',
    km: '',
  })
  if (!result.ok) throw new Error(result.error.message)
  return result.data.id
}

const paper = async (vehicleId: number, kind: string, validUntil: string, label = '') => {
  const result = await addVehicleDocument(contextFor(db, admin), {
    vehicleId,
    // Fiecare fel e pus o singură dată: nu era niciun act de acum.
    currentId: null,
    kind,
    label,
    validFrom: '',
    validUntil,
    reference: '',
    provider: '',
    cost: '',
    note: '',
  })
  if (!result.ok) throw new Error(result.error.message)
  return result.data.id
}

beforeAll(async () => {
  db = testDb()
  admin = await createTestUser(db, { role: 'admin' })
})

afterAll(async () => {
  await db.$client.end()
})

describe('fleetTodo', () => {
  it('null fără „Vede” la Mașini', async () => {
    expect(await fleetTodo(contextFor(db, null))).toBeNull()
    expect(await fleetTodo(contextFor(db, await createTestUser(db, { role: 'vanzari' })))).toBeNull()
    expect(await fleetTodo(contextFor(db, await createTestUser(db, { role: 'depozit' })))).not.toBeNull()
  })

  it('expirate și „expiră curând”, cele mai urgente primele, pe ziua din București', async () => {
    const tag = `Acasă ${randomUUID().slice(0, 6)}`
    const truck = await vehicle(`${tag} camion`, 'camion')
    await paper(truck, 'itp', '2026-11-29')
    await paper(truck, 'rca', '2026-12-30')
    await paper(truck, 'rovinieta', '2026-12-31')
    await paper(truck, 'altul', '2026-12-05', 'Verificare extinctor')
    const closed = await paper(truck, 'casco', '2026-11-01')
    await setVehicleDocumentClosed(contextFor(db, admin), { id: closed, version: 1, closed: true })

    const sold = await vehicle(`${tag} vândută`)
    await paper(sold, 'itp', '2026-01-01')
    await setVehicleArchived(contextFor(db, admin), { id: sold, version: 1, archived: true })

    // 30 noiembrie, 00:30 în București (în UTC e încă 29).
    const todo = await fleetTodo(contextFor(db, admin, new Date('2026-11-29T22:30:00Z')))
    if (!todo) throw new Error('fără drept?')
    const mine = todo.items.filter((item) => item.vehicleLabel.includes(tag))
    expect(mine.map((item) => [item.paper, item.state, item.days, item.text])).toEqual([
      ['ITP', 'expired', -1, 'a expirat ieri'],
      ['Verificare extinctor', 'soon', 5, 'încă 5 zile'],
      ['RCA', 'soon', 30, 'încă 30 de zile'],
    ])
    expect(mine[0]).toMatchObject({ vehicleId: truck, validUntil: '2026-11-29', href: `/masini/${truck}` })
    expect(todo.soonDays).toBe(30)
    expect(todo.count).toBe(todo.expired + todo.soon)
    expect(todo.items.some((item) => item.vehicleId === sold)).toBe(false)

    // Cu o oră mai devreme (23:30 pe 29), ITP-ul e încă bun azi.
    const earlier = await fleetTodo(contextFor(db, admin, new Date('2026-11-29T21:30:00Z')))
    expect(earlier!.items.find((item) => item.vehicleId === truck && item.paper === 'ITP')?.text).toBe('expiră azi')
  })
})
