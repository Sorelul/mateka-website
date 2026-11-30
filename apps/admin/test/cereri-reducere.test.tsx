// @vitest-environment jsdom
/**
 * Reducerea și PDF-ul pe pagina cererii, în browser (jsdom, fără bază): „Arată reducere” deschide căsuța
 * „Preț standard” goală (nu se ia niciodată din catalog sau din preț), standardul se salvează singur, un
 * standard prea mic se spune pe rând, procentele pleacă la server; „Descarcă PDF” și PDF-ul fiecărei trimiteri.
 */
import type { RequestDetailItem, RequestOfferSend } from '@mateka/core/services/requests'
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({
  line: [] as Record<string, unknown>[],
  offer: [] as Record<string, unknown>[],
  toasts: [] as string[],
  /** Dacă e pus, salvarea ofertei așteaptă până îl cheamă testul. */
  holdOffer: null as null | { release: () => void },
}))

vi.mock('../src/app/(admin)/cereri/actions', () => ({
  updateLineAction: async (input: Record<string, unknown>) => {
    calls.line.push(input)
    return { ok: true, data: { version: Number(input.version) + 1 } }
  },
  updateOfferAction: async (input: Record<string, unknown>) => {
    calls.offer.push(input)
    if (calls.holdOffer) await new Promise<void>((resolve) => (calls.holdOffer!.release = resolve))
    return { ok: true, data: { version: Number(input.version) + 1, offerTotalBani: null } }
  },
  addLineAction: async () => ({ ok: true, data: { itemId: 99, version: 2 } }),
  removeLineAction: async () => ({ ok: true, data: { version: 2 } }),
  searchProductsAction: async () => ({ ok: true, data: [] }),
  previewOfferAction: async () => ({ ok: false, error: { code: 'invalid', message: 'test' } }),
  recordWhatsappAction: async () => ({ ok: false, error: { code: 'invalid', message: 'test' } }),
  sendOfferEmailAction: async () => ({ ok: false, error: { code: 'invalid', message: 'test' } }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }) }))
vi.mock('sonner', () => ({ toast: { success: (message: string) => void calls.toasts.push(message), error: () => {} } }))

const { LinesCard } = await import('../src/app/(admin)/cereri/[id]/lines-card')
const { OfferCard } = await import('../src/app/(admin)/cereri/[id]/offer-card')
const { EditorProvider, useRequestEditor } = await import('../src/app/(admin)/cereri/[id]/editor')
const { EMPTY_DRAFTS, hasLineDrafts, liveQuote } = await import('../src/app/(admin)/cereri/lib')

/** Un dulap de 0,6 m³ cu preț 1.450 lei/m³; în catalog 1.700 (doar sugestie). */
const line = (overrides: Partial<RequestDetailItem> = {}): RequestDetailItem => ({
  id: 1,
  position: 0,
  kind: 'lumber',
  productId: 7,
  productSlug: null,
  label: 'Dulap 5 × 15 cm · 4 m',
  thicknessCm: 5,
  widthCm: 15,
  lengthM: 4,
  quantity: 20,
  unit: null,
  volumeM3: 0.6,
  unitPriceBani: 145_000,
  priceBasis: 'm3',
  lineTotalBani: 87_000,
  listUnitPriceBani: null,
  addedByName: null,
  suggestedPriceBani: 170_000,
  suggestedBasis: 'm3',
  ...overrides,
})

const Harness = ({ items, sends = [] }: { items: RequestDetailItem[]; sends?: RequestOfferSend[] }) => {
  const editor = useRequestEditor(12, 3)
  const [drafts, setDrafts] = useState(EMPTY_DRAFTS)
  const live = liveQuote(items, drafts, { delivery: 'pickup', deliveryCostBani: null })
  return (
    <EditorProvider editor={editor}>
      <LinesCard items={items} computed={live.items} drafts={drafts} setDrafts={setDrafts} canUpdate totals={live} />
      <OfferCard
        requestId={12}
        totalBani={live.offerTotalBani}
        discount={live.discount}
        transportBani={live.transportBani}
        delivery="pickup"
        validDays={7}
        problems={[]}
        email={null}
        phone="0700 000 031"
        sends={sends}
        emailReady={false}
        canUpdate
        unsaved={editor.saving || hasLineDrafts(drafts) || editor.dirtyKeys.length > 0}
        now="2026-11-30T10:00:00Z"
      />
    </EditorProvider>
  )
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  calls.line.length = 0
  calls.offer.length = 0
  calls.toasts.length = 0
  calls.holdOffer = null
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const type = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
const button = (text: string) => [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes(text))
const listInput = () => container.querySelector<HTMLInputElement>('#pret-standard-1')
const priceInput = () => container.querySelector<HTMLInputElement>('#pret-1')
const percentInput = () => container.querySelector<HTMLInputElement>('#reducere-procente')!
const blur = (input: HTMLInputElement) => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
const enter = (input: HTMLInputElement) => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
const downloadLink = () => [...container.querySelectorAll('a')].find((link) => link.textContent?.includes('Descarcă PDF'))

describe('reducerea pe rânduri', () => {
  it('„Arată reducere” deschide „Preț standard” gol, nu cu prețul din catalog; standardul se salvează singur', async () => {
    await act(async () => root.render(<Harness items={[line()]} />))
    expect(listInput()).toBeNull()
    await act(async () => button('Arată reducere')!.click())
    expect(listInput()!.value).toBe('')

    await act(async () => type(listInput()!, '1.600'))
    // Cât scrie: valoarea la prețul standard apare tăiată lângă valoarea rândului.
    expect(container.querySelector('li .line-through')?.textContent).toBe('960,00 lei')
    await act(async () => listInput()!.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    expect(calls.line).toEqual([{ requestId: 12, version: 3, itemId: 1, listUnitPrice: '1.600' }])
  })

  it('un standard care nu e mai mare decât prețul se spune pe rând', async () => {
    await act(async () => root.render(<Harness items={[line({ listUnitPriceBani: 145_000 })]} />))
    expect(listInput()!.value).toBe('1.450')
    expect(container.textContent).toContain('Prețul standard trebuie să fie mai mare decât prețul din ofertă.')
  })

  it('procentele pleacă la server, pe rândurile cu preț standard; totalul arată reducerea', async () => {
    await act(async () => root.render(<Harness items={[line({ listUnitPriceBani: 160_000 })]} />))
    expect(container.textContent).toContain('reducere 90,00 lei')
    await act(async () => type(container.querySelector<HTMLInputElement>('#reducere-procente')!, '10'))
    await act(async () => button('Pune reducerea pe rânduri')!.click())
    expect(calls.offer).toEqual([{ requestId: 12, version: 3, discountPercent: '10' }])
  })
})

describe('reducerea: salvări pe mai multe rânduri', () => {
  it('un preț scris cât se pun procentele rămâne; după procente, prețul de dinainte scris din nou se salvează', async () => {
    await act(async () => root.render(<Harness items={[line({ listUnitPriceBani: 160_000 })]} />))
    await act(async () => type(percentInput(), '10'))
    calls.holdOffer = { release: () => {} }
    let applying: Promise<void> | undefined
    await act(async () => {
      button('Pune reducerea pe rânduri')!.click()
      applying = Promise.resolve()
    })
    // Cât se salvează procentele, omul scrie un preț pe rând.
    await act(async () => type(priceInput()!, '1.300'))
    await act(async () => {
      calls.holdOffer!.release()
      await applying
    })
    expect(calls.offer).toEqual([{ requestId: 12, version: 3, discountPercent: '10' }])
    expect(priceInput()!.value).toBe('1.300')

    // Prețul de pe pagină (încă neîmprospătată) e 1.450, dar pe server e acum 1.440: 1.450 scris din nou pleacă.
    calls.holdOffer = null
    await act(async () => type(priceInput()!, '1.450'))
    await act(async () => blur(priceInput()!))
    expect(calls.line).toEqual([{ requestId: 12, version: 4, itemId: 1, unitPrice: '1.450' }])
  })

  it('Enter în căsuța de procente ține cont de aceleași reguli ca butonul; procentele nepuse opresc oferta', async () => {
    await act(async () => root.render(<Harness items={[line({ listUnitPriceBani: 160_000 })]} />))
    expect(downloadLink()).toBeTruthy()
    // Un preț standard încă nesalvat: nici butonul, nici Enter.
    await act(async () => type(listInput()!, '1.700'))
    await act(async () => type(percentInput(), '10'))
    expect(button('Pune reducerea pe rânduri')!.disabled).toBe(true)
    await act(async () => enter(percentInput()))
    expect(calls.offer).toEqual([])
    // Procentele scrise și nepuse: „Descarcă PDF” așteaptă, iar căsuța spune de ce.
    expect(downloadLink()).toBeUndefined()
    expect(container.textContent).toContain('Reducerea nu e pusă încă')
    await act(async () => blur(listInput()!))
    await act(async () => enter(percentInput()))
    expect(calls.offer).toEqual([{ requestId: 12, version: 4, discountPercent: '10' }])
    expect(percentInput().value).toBe('')
    expect(downloadLink()).toBeTruthy()
  })

  it('alt fel de preț golește prețul standard: omul află, iar standardul vechi scris din nou se salvează', async () => {
    await act(async () => root.render(<Harness items={[line({ listUnitPriceBani: 160_000 })]} />))
    const basis = container.querySelector<HTMLSelectElement>('#fel-pret-1')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(basis, 'piece')
      basis.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(calls.line).toEqual([{ requestId: 12, version: 3, itemId: 1, priceBasis: 'piece' }])
    expect(calls.toasts).toContain('Am șters prețul standard al rândului: era pe celălalt fel de preț. Scrie-l din nou, dacă e cazul.')
    // Pagina încă arată 1.600; pe server e gol: 1.600 scris din nou pleacă.
    await act(async () => type(listInput()!, '1.6'))
    await act(async () => type(listInput()!, '1.600'))
    await act(async () => blur(listInput()!))
    expect(calls.line.at(-1)).toEqual({ requestId: 12, version: 4, itemId: 1, listUnitPrice: '1.600' })
  })
})

describe('PDF-ul', () => {
  it('„Descarcă PDF” la oferta în lucru și „PDF” la fiecare trimitere', async () => {
    const sends: RequestOfferSend[] = [
      { id: 41, number: 2, sentAt: new Date('2026-11-30T09:00:00Z'), sentVia: 'whatsapp', recipient: '0700 000 031', totalBani: 87_000, validUntil: null, sentByName: 'Test local' },
    ]
    await act(async () => root.render(<Harness items={[line()]} sends={sends} />))
    const download = [...container.querySelectorAll('a')].find((link) => link.textContent?.includes('Descarcă PDF'))!
    expect(download.getAttribute('href')).toBe('/cereri/12/pdf')
    expect(download.hasAttribute('download')).toBe(true)
    const sent = container.querySelector<HTMLAnchorElement>('a[aria-label="PDF-ul ofertei nr. 12-2"]')!
    expect(sent.getAttribute('href')).toBe('/cereri/12/pdf/41')
  })
})
