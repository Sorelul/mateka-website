// @vitest-environment jsdom
/**
 * Actele unei mașini în browser (jsdom, fără bază): „Am reînnoit” deschide formularul cu prima zi = ziua
 * de după vechiul termen, „1 an” pune ultima zi, iar trimiterea pleacă o dată, la mașina potrivită.
 * Fără drepturi de schimbare, butoanele nu apar; actul așteptat care lipsește apare gri.
 */
import type { SeriesView } from '../src/app/(admin)/masini/[id]/paper-view'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ add: [] as unknown[], refresh: 0 }))

vi.mock('../src/app/(admin)/masini/actions', () => ({
  addVehicleDocumentAction: async (input: unknown) => {
    calls.add.push(input)
    return { ok: true, data: { id: 99, vehicleId: 7, renewal: true } }
  },
  updateVehicleDocumentAction: async () => ({ ok: true, data: { id: 1, version: 2 } }),
  setVehicleDocumentClosedAction: async () => ({ ok: true, data: { id: 1, version: 2 } }),
  deleteVehicleDocumentAction: async () => ({ ok: true, data: { id: 1, vehicleId: 7 } }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => void (calls.refresh += 1) }),
}))
vi.mock('sonner', () => ({ toast: { success: () => {}, error: () => {} } }))

const { PapersCard } = await import('../src/app/(admin)/masini/[id]/papers-card')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  calls.add.length = 0
  calls.refresh = 0
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const itp: SeriesView = {
  key: 'itp',
  kind: 'itp',
  title: 'ITP',
  closed: false,
  deadline: { state: 'soon', days: 12, text: 'încă 12 zile' },
  current: {
    id: 11,
    version: 1,
    kind: 'itp',
    label: null,
    validFrom: '2026-03-13',
    validUntil: '2026-12-12',
    reference: 'RAR 123',
    provider: 'Stația de test',
    costBani: 25000,
    note: null,
    createdByName: 'Test local',
  },
  older: [],
}

const type = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const button = (text: string) =>
  [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text)

const ALL = { create: true, update: true, delete: true }

const render = (
  rights: { create: boolean; update: boolean; delete: boolean },
  options: { series?: SeriesView[]; missing?: ('rca' | 'rovinieta')[] } = {},
) =>
  act(async () =>
    root.render(
      <PapersCard
        vehicleId={7}
        vehicleKind="duba"
        archived={false}
        today="2026-11-30"
        series={options.series ?? [itp]}
        missing={options.missing ?? ['rca']}
        rights={rights}
      />,
    ),
  )

const submit = (label: string) =>
  act(async () => {
    container
      .querySelector<HTMLFormElement>(`form[aria-label="${label}"]`)!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })

describe('actele unei mașini', () => {
  it('„Am reînnoit”: prima zi e ziua de după vechiul termen; „1 an” pune ultima zi; pleacă o singură dată', async () => {
    await render({ create: true, update: true, delete: true })
    expect(container.textContent).toContain('încă 12 zile')
    expect(container.textContent).toContain('Lipsește')

    await act(async () => button('Am reînnoit')!.click())
    const from = container.querySelector<HTMLInputElement>('#act-renew-11-validFrom')!
    const until = container.querySelector<HTMLInputElement>('#act-renew-11-validUntil')!
    expect(from.value).toBe('2026-12-13')
    expect(until.value).toBe('')
    expect(container.querySelector<HTMLInputElement>('#act-renew-11-provider')!.value).toBe('Stația de test')

    await act(async () => button('1 an')!.click())
    expect(until.value).toBe('2027-12-12')
    await act(async () => type(container.querySelector<HTMLInputElement>('#act-renew-11-cost')!, '1.450,50'))

    const form = container.querySelector<HTMLFormElement>('form[aria-label="Actul nou"]')!
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(calls.add).toEqual([
      expect.objectContaining({
        vehicleId: 7,
        currentId: 11,
        kind: 'itp',
        validFrom: '2026-12-13',
        validUntil: '2027-12-12',
        cost: '1.450,50',
        confirmFarDate: false,
      }),
    ])
    expect(calls.refresh).toBe(1)
    // Formularul s-a închis.
    expect(container.querySelector('form[aria-label="Actul nou"]')).toBeNull()
  })

  it('fără ultima zi nu pleacă nimic, iar mesajul apare lângă câmp', async () => {
    await render({ create: true, update: true, delete: true })
    await act(async () => button('Adaugă RCA')!.click())
    const form = container.querySelector<HTMLFormElement>('form[aria-label="Adaugă un act"]')!
    expect(container.querySelector<HTMLSelectElement>('#act-nou-kind')!.value).toBe('rca')
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(calls.add).toHaveLength(0)
    expect(container.querySelector('#act-nou-validUntil-error')?.textContent).toBe('Scrie până când e valabil.')
  })

  it('„Am reînnoit” la un act expirat de mult: prima zi e azi, nu o zi din trecut', async () => {
    const expired: SeriesView = {
      ...itp,
      deadline: { state: 'expired', days: -690, text: 'a expirat de 690 de zile' },
      current: { ...itp.current, validFrom: '2024-01-11', validUntil: '2025-01-10' },
    }
    await render(ALL, { series: [expired] })
    await act(async () => button('Am reînnoit')!.click())
    expect(container.querySelector<HTMLInputElement>('#act-renew-11-validFrom')!.value).toBe('2026-11-30')
  })

  it('„Adaugă RCA” apoi „Adaugă Rovinietă”: formularul stă în căsuța apăsată și are felul ei', async () => {
    await render(ALL, { missing: ['rca', 'rovinieta'] })
    await act(async () => button('Adaugă RCA')!.click())
    const kind = () => container.querySelector<HTMLSelectElement>('#act-nou-kind')!
    expect(kind().value).toBe('rca')
    expect(kind().closest('section')?.getAttribute('aria-label')).toBe('RCA lipsește')

    await act(async () => button('Adaugă Rovinietă')!.click())
    expect(container.querySelectorAll('#act-nou-kind')).toHaveLength(1)
    expect(kind().value).toBe('rovinieta')
    expect(kind().closest('section')?.getAttribute('aria-label')).toBe('Rovinietă lipsește')

    await act(async () => type(container.querySelector<HTMLInputElement>('#act-nou-validUntil')!, '2027-06-01'))
    await submit('Adaugă un act')
    expect(calls.add).toEqual([expect.objectContaining({ kind: 'rovinieta', currentId: null, validUntil: '2027-06-01' })])
  })

  it('o ultimă zi la peste 5 ani întreabă „Sigur 2072?” și pleacă abia la a doua apăsare', async () => {
    await render(ALL)
    await act(async () => button('Am reînnoit')!.click())
    await act(async () => type(container.querySelector<HTMLInputElement>('#act-renew-11-validUntil')!, '2072-03-12'))
    await submit('Actul nou')
    expect(calls.add).toHaveLength(0)
    expect(container.querySelector('#act-renew-11-validUntil-error')?.textContent).toContain('Sigur 2072?')
    await submit('Actul nou')
    expect(calls.add).toEqual([expect.objectContaining({ validUntil: '2072-03-12', confirmFarDate: true })])
  })

  it('doar „Vede”: fără butoane de schimbare, cu explicația', async () => {
    await render({ create: false, update: false, delete: false })
    for (const label of ['Am reînnoit', 'Schimbă', 'Șterge', 'Nu se mai reînnoiește', 'Adaugă un act', 'Adaugă RCA']) {
      expect(button(label), label).toBeUndefined()
    }
    expect(container.textContent).toContain('Poți doar să vezi actele')
  })
})
