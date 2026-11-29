/**
 * Date de pe site în admin: pagina răspunde 404 fără „Vede” la Date de pe site; „Doar se uită” o vede
 * dar acțiunea de salvare îi răspunde `forbidden`. Sesiunea e înlocuită (ca în module-page.test.tsx).
 */
import { permissionsForRole, type TeamRole, type UserPermissions } from '@mateka/core/permissions'
import { createContext, type Actor } from '@mateka/core/services/context'
import { emptySiteSettingsForm } from '@mateka/core/forms/settings'
import type { Db } from '@mateka/db'
import { siteSettings, users } from '@mateka/db/schema'
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest'

let db: Db
let current: Actor | null = null

vi.mock('@/lib/session', () => ({
  requireActor: async () => current,
  getActor: async () => current,
  serviceContext: async () => createContext(db, current),
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
  redirect: () => {
    throw new Error('NEXT_REDIRECT')
  },
}))

vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

/** `after()` din Next: ținem minte ce s-ar rula după răspuns, ca testul să-l poată rula el. */
const scheduled: (() => Promise<unknown>)[] = []
vi.mock('next/server', () => ({ after: (task: () => Promise<unknown>) => void scheduled.push(task) }))

let page: (typeof import('../src/app/(admin)/date-site/page'))['default']
let action: (typeof import('../src/app/(admin)/date-site/actions'))['updateSiteSettingsAction']

const actorWith = async (role: TeamRole, manual?: UserPermissions): Promise<Actor> => {
  const id = crypto.randomUUID()
  const [row] = await db
    .insert(users)
    .values({ id, name: 'Test local', email: `test-${id.slice(0, 8)}@example.com`, emailVerified: true, ...permissionsForRole(role, manual) })
    .returning()
  return { id, name: row!.name, email: row!.email, isAdmin: row!.isAdmin, active: true, role: row!.role, permissions: row!.permissions }
}

beforeAll(async () => {
  process.env.DATABASE_URL = inject('databaseUrl')
  delete process.env.SITE_REVALIDATE_URL
  db = (await import('@mateka/db')).getDb()
  page = (await import('../src/app/(admin)/date-site/page')).default
  action = (await import('../src/app/(admin)/date-site/actions')).updateSiteSettingsAction
})

afterAll(async () => {
  await db.$client.end()
})

describe('/date-site', () => {
  it('fără „Vede” la Date de pe site: 404', async () => {
    for (const role of ['vanzari', 'depozit', 'altfel'] as const) {
      current = await actorWith(role)
      await expect(page(), role).rejects.toThrow('NEXT_NOT_FOUND')
    }
  })

  it('„Doar se uită” și administratorul văd pagina', async () => {
    for (const role of ['vede', 'admin'] as const) {
      current = await actorWith(role)
      await expect(page(), role).resolves.toBeTruthy()
    }
  })

  it('salvarea: forbidden fără „Modifică”, merge cu el', async () => {
    current = await actorWith('vede')
    const refused = await action({ ...emptySiteSettingsForm, address: 'Nu se scrie', version: 0 })
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.error.code).toBe('forbidden')

    await db.delete(siteSettings)
    current = await actorWith('altfel', { setari: { read: true, update: true } })
    scheduled.length = 0
    const saved = await action({ ...emptySiteSettingsForm, address: 'Str. Taberei 47, Tulcea', version: 0 })
    // Răspunsul către browser nu are anunțul; anunțul către site e programat după răspuns.
    expect(saved).toEqual({ ok: true, data: { version: 1, changed: true } })
    expect(scheduled).toHaveLength(1)
    // Fără SITE_REVALIDATE_URL (local), anunțul nu face nimic și nu aruncă.
    await expect(scheduled[0]!()).resolves.toBeUndefined()

    // Aceleași date încă o dată: nimic de anunțat.
    const same = await action({ ...emptySiteSettingsForm, address: 'Str. Taberei 47, Tulcea', version: 1 })
    expect(same).toEqual({ ok: true, data: { version: 1, changed: false } })
    expect(scheduled).toHaveLength(1)
  })
})
