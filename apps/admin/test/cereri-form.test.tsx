// @vitest-environment jsdom
/**
 * „Cerere primită la telefon” în browser (jsdom, fără bază): o singură trimitere la două apăsări în aceeași
 * clipă, și panoul „Adaugă un produs” fără `<form>` în formular (altfel adăugarea unui rând trimitea și
 * golea tot formularul).
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ create: [] as unknown[], push: [] as string[], release: () => {} }))

vi.mock('../src/app/(admin)/cereri/actions', () => ({
  createPhoneRequestAction: (input: unknown) => {
    calls.create.push(input)
    return new Promise((resolve) => {
      calls.release = () => resolve({ ok: true, data: { id: 1234, version: 1 } })
    })
  },
  searchProductsAction: async () => ({ ok: true, data: [] }),
}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: (href: string) => void calls.push.push(href), refresh: () => {} }),
}))
vi.mock('sonner', () => ({ toast: { success: () => {}, error: () => {} } }))

const { PhoneRequestForm } = await import('../src/app/(admin)/cereri/nou/phone-request-form')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  calls.create.length = 0
  calls.push.length = 0
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

/** Scrie într-o căsuță ca un om (React ascultă evenimentul `input`). */
const type = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

const button = (text: string) => [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes(text))!

describe('Cerere primită la telefon', () => {
  it('două trimiteri în aceeași clipă: pleacă una; după reușită butonul rămâne oprit', async () => {
    await act(async () => root.render(<PhoneRequestForm />))
    const form = container.querySelector('form')!
    await act(async () => {
      type(container.querySelector<HTMLInputElement>('#nou-name')!, 'Test local')
      type(container.querySelector<HTMLInputElement>('#nou-phone')!, '0700 000 021')
    })
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    })
    expect(calls.create).toHaveLength(1)
    expect(calls.create[0]).toMatchObject({ name: 'Test local', phone: '0700 000 021', stage: 'oferta', lines: [] })

    await act(async () => calls.release())
    expect(calls.push).toEqual(['/cereri/1234'])
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true)
    await act(async () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(calls.create).toHaveLength(1)
  })

  it('panoul „Adaugă un produs” nu pune un formular în formular; un rând scris de mână se adaugă fără să trimită nimic', async () => {
    await act(async () => root.render(<PhoneRequestForm />))
    await act(async () => type(container.querySelector<HTMLInputElement>('#nou-name')!, 'Test local'))
    await act(async () => button('Adaugă un produs').click())
    expect(container.querySelectorAll('form form')).toHaveLength(0)

    await act(async () => button('Scris de mână').click())
    expect(container.querySelectorAll('form form')).toHaveLength(0)
    const inputs = [...container.querySelectorAll<HTMLInputElement>('input[id*="-manual-"]')]
    const label = inputs.find((input) => input.id.endsWith('-manual-label'))!
    const quantity = inputs.find((input) => input.id.endsWith('-manual-quantity'))!
    await act(async () => {
      type(label, 'Cuie 100 mm')
      type(quantity, '2')
    })
    await act(async () => button('Adaugă rândul').click())

    expect(calls.create).toHaveLength(0)
    expect(container.textContent).toContain('Cuie 100 mm')
    // Ce era scris în formularul mare a rămas.
    expect(container.querySelector<HTMLInputElement>('#nou-name')!.value).toBe('Test local')
  })
})
