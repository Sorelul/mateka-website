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

describe('Datele firmei', () => {
  const company = {
    companyName: 'MATEKA PRO DISTRIBUTION SRL',
    companyCif: 'RO33266263',
    companyRegCom: 'J2014000218361',
    companyRegisteredAddress: 'Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237',
  }

  it('se salvează cu „Modifică” la Date de pe site; un cod fiscal greșit primește mesaj pe câmp', async () => {
    await db.delete(siteSettings)
    current = await actorWith('altfel', { setari: { read: true, update: true } })
    const refused = await action({ ...emptySiteSettingsForm, ...company, companyCif: 'RO33266264', companyRegCom: 'J36-218', version: 0 })
    expect(refused.ok).toBe(false)
    if (!refused.ok) {
      expect(refused.error.code).toBe('invalid')
      expect(Object.keys(refused.error.fields ?? {}).sort()).toEqual(['companyCif', 'companyRegCom'])
    }

    const saved = await action({ ...emptySiteSettingsForm, ...company, companyRegCom: 'j36/218/2014', version: 0 })
    expect(saved).toEqual({ ok: true, data: { version: 1, changed: true } })
    expect((await db.select().from(siteSettings))[0]).toMatchObject({ ...company, companyRegCom: 'J36/218/2014' })
  })

  it('formularul are secțiunea cu cele patru câmpuri; fără „Modifică”, câmpurile sunt blocate', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server')
    const { SettingsForm } = await import('../src/app/(admin)/date-site/settings-form')
    // Valorile le pune react-hook-form în browser (câmpuri necontrolate), deci aici se văd doar câmpurile.
    const initial = { ...emptySiteSettingsForm, ...company }
    const html = renderToStaticMarkup(<SettingsForm initial={initial} version={1} canUpdate />)
    for (const text of ['Datele firmei', 'Numele firmei', 'Cod fiscal (CIF)', 'Nr. Registrul Comerțului', 'Sediul social', 'Capital social']) {
      expect(html).toContain(text)
    }
    for (const name of ['companyName', 'companyCif', 'companyRegCom', 'companyRegisteredAddress', 'companyShareCapital']) {
      expect(html).toContain(`name="${name}"`)
    }
    // Toate patru completate: fără avertisment (capitalul social nu e cerut).
    expect(html).not.toContain('Fără ele, subsolul site-ului')

    // Cu un câmp gol: avertismentul spune ce lipsește.
    const missing = renderToStaticMarkup(<SettingsForm initial={{ ...initial, companyRegCom: '' }} version={1} canUpdate />)
    expect(missing).toContain('Lipsește numărul de la Registrul Comerțului. Fără ele, subsolul site-ului și paginile legale nu au datele')

    const readOnly = renderToStaticMarkup(<SettingsForm initial={initial} version={1} canUpdate={false} />)
    expect(readOnly).toMatch(/<fieldset disabled=""/)
  })
})
