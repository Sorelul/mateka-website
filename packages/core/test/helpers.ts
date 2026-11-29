/** Conexiunea la baza de test și colegi de probă („Test local”, @example.com). */
import { randomUUID } from 'node:crypto'

import { createDb, type Db } from '@mateka/db'
import { users } from '@mateka/db/schema'
import type { TeamRole, UserPermissions } from '@mateka/db/values'
import { inject } from 'vitest'

import { permissionsForRole } from '../src/permissions'
import { createContext, type Actor, type ServiceContext } from '../src/services/context'

export const testDb = (): Db => createDb(inject('databaseUrl'), { max: 4 })

/** Un coleg de probă, scris în bază, cu rolul dat (sau bife de mână la „altfel”). */
export const createTestUser = async (
  db: Db,
  options: { role?: TeamRole; permissions?: UserPermissions; active?: boolean } = {},
): Promise<Actor> => {
  const role = options.role ?? 'altfel'
  const preset = permissionsForRole(role, options.permissions ?? {})
  const id = randomUUID()
  const [row] = await db
    .insert(users)
    .values({
      id,
      name: 'Test local',
      email: `test-${id.slice(0, 8)}@example.com`,
      emailVerified: true,
      active: options.active ?? true,
      ...preset,
    })
    .returning()
  return {
    id: row!.id,
    name: row!.name,
    email: row!.email,
    isAdmin: row!.isAdmin,
    active: row!.active,
    role: row!.role,
    permissions: row!.permissions,
  }
}

export const contextFor = (db: Db, actor: Actor | null, now = new Date('2026-11-29T12:30:00Z')): ServiceContext =>
  createContext(db, actor, now)

/** Un nume unic, ca testele să nu se calce pe picioare în aceeași bază. */
export const unique = (prefix: string) => `${prefix} ${randomUUID().slice(0, 6)}`
