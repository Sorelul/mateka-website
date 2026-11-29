// @vitest-environment node
/**
 * `siteDb()` refuză baza veche a Payload (`mateka`), oricum ar fi scrisă adresa, și merge mai departe la
 * `getDb()` pentru orice altă bază. `@mateka/db` e înlocuit: testul nu deschide nicio conexiune.
 */
import { getDb } from '@mateka/db'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { databaseNameOf, isOldPayloadDatabase, siteDb } from '@/lib/new-db'

vi.mock('server-only', () => ({}))
vi.mock('@mateka/db', () => ({ getDb: vi.fn(() => ({ fake: true })) }))

let previousUrl: string | undefined

beforeEach(() => {
  previousUrl = process.env.DATABASE_URL
  vi.mocked(getDb).mockClear()
})

afterEach(() => {
  if (previousUrl === undefined) delete process.env.DATABASE_URL
  else process.env.DATABASE_URL = previousUrl
})

describe('baza site-ului', () => {
  it('citește numele bazei din adresă, fără / la capete și decodat', () => {
    expect(databaseNameOf('postgres://u:p@127.0.0.1:5433/mateka_app')).toBe('mateka_app')
    expect(databaseNameOf('postgres://u:p@127.0.0.1:5433/mateka/')).toBe('mateka')
    expect(databaseNameOf('postgres://u:p@127.0.0.1:5433/%6Dateka?sslmode=require')).toBe('mateka')
  })

  it('recunoaște baza veche a Payload', () => {
    expect(isOldPayloadDatabase('postgres://u:p@127.0.0.1:5433/mateka')).toBe(true)
    expect(isOldPayloadDatabase('postgres://u:p@127.0.0.1:5433//mateka//')).toBe(true)
    expect(isOldPayloadDatabase('postgres://u:p@127.0.0.1:5433/mateka_app')).toBe(false)
  })

  it('refuză DATABASE_URL spre mateka, fără să deschidă conexiunea', () => {
    process.env.DATABASE_URL = 'postgres://u:p@127.0.0.1:5433/mateka'
    expect(() => siteDb()).toThrow(/baza veche a Payload/)
    expect(getDb).not.toHaveBeenCalled()
  })

  it('merge la getDb() pentru baza nouă', () => {
    process.env.DATABASE_URL = 'postgres://u:p@127.0.0.1:5433/mateka_app'
    expect(siteDb()).toEqual({ fake: true })
    expect(getDb).toHaveBeenCalledTimes(1)
  })
})
