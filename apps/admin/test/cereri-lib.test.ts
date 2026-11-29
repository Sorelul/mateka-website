/**
 * Piesele mici ale ecranelor de cereri (cereri/lib.ts): lista din adresă, rândurile pe scurt, „Client
 * vechi · a 4-a cerere”, căsuțele de preț („1.450”, „12,5”) și totalul refăcut în browser din ce scrie omul.
 */
import { REQUEST_CONFLICT } from '@mateka/core/forms/requests'
import { describe, expect, it } from 'vitest'

import {
  createSaveQueue,
  createSentValues,
  extraText,
  historyText,
  leiInput,
  lineSummary,
  listHref,
  liveQuote,
  mergeContactEdits,
  parseList,
  quantityInput,
  readLei,
  SAVE_OFFLINE,
  settleContactEdits,
  whenText,
  withoutDraftIfSame,
  type LiveLine,
} from '../src/app/(admin)/cereri/lib'

const dulap: LiveLine = {
  id: 1,
  kind: 'lumber',
  label: 'Dulap 5 × 15 cm · 4 m',
  thicknessCm: 5,
  widthCm: 15,
  lengthM: 4,
  quantity: 20,
  unitPriceBani: 145_000,
  priceBasis: 'm3',
}
const cuie: LiveLine = {
  id: 2,
  kind: 'product',
  label: 'Cuie 100 mm',
  thicknessCm: null,
  widthCm: null,
  lengthM: null,
  quantity: 2,
  unitPriceBani: null,
  priceBasis: 'm3',
}

describe('lista din adresă', () => {
  it('o listă cunoscută sau „De sunat”; adresa păstrează căutarea', () => {
    expect(parseList('oferta')).toBe('oferta')
    expect(parseList(['asteapta', 'x'])).toBe('asteapta')
    expect(parseList('status')).toBe('sunat')
    expect(parseList(undefined)).toBe('sunat')
    expect(listHref('sunat', '')).toBe('/cereri')
    expect(listHref('verificat', 'ion pop')).toBe('/cereri?lista=verificat&cauta=ion+pop')
  })
})

describe('ce scrie în listă', () => {
  it('rândurile pe scurt, cu pluralul unităților', () => {
    expect(lineSummary({ kind: 'lumber', label: 'Dulap 5 × 15 cm · 4 m', quantity: 20, unit: null })).toBe('Dulap 5 × 15 cm · 4 m × 20 buc')
    expect(lineSummary({ kind: 'product', label: 'Pavele 6 cm', quantity: 40.5, unit: 'm2' })).toBe('Pavele 6 cm · 40,5 m²')
    expect(lineSummary({ kind: 'product', label: 'BCA 25 cm', quantity: 2, unit: 'palet' })).toBe('BCA 25 cm · 2 paleți')
    expect(lineSummary({ kind: 'product', label: 'Ciment', quantity: 1, unit: 'sac' })).toBe('Ciment · 1 sac')
    expect(lineSummary({ kind: 'product', label: 'Cuie', quantity: 3, unit: null })).toBe('Cuie · 3 buc')
  })

  it('cine e: prima cerere, client vechi, firmă, fără client', () => {
    expect(historyText({ customerId: 1, customerKind: 'person', customerRequestNumber: 1 })).toBe('Prima cerere')
    expect(historyText({ customerId: 1, customerKind: 'person', customerRequestNumber: 4 })).toBe('Client vechi · a 4-a cerere')
    expect(historyText({ customerId: 1, customerKind: 'company', customerRequestNumber: 2 })).toBe('Firmă · a 2-a cerere')
    expect(historyText({ customerId: null, customerKind: null, customerRequestNumber: null })).toBe('Fără client: de verificat')
  })

  it('volumul, poza, livrarea, oferta trimisă și ultima notiță, într-un rând', () => {
    expect(
      extraText({
        totalVolumeM3: 1.05,
        fileCount: 1,
        delivery: 'city',
        lastNote: { text: 'Am vorbit,\n vrea livrare joi.' },
        offerSentVia: 'whatsapp',
        offerTotalBani: 102_000,
        stage: 'asteapta',
      }),
    ).toBe('1,050 m³ în total · a atașat o poză cu lista · vrea livrare în Tulcea · trimisă pe WhatsApp · 1.020,00 lei · notiță: „Am vorbit, vrea livrare joi.”')
    expect(extraText({ totalVolumeM3: 0, fileCount: 0, delivery: 'pickup', lastNote: null, offerSentVia: null, offerTotalBani: null, stage: 'sunat' })).toBe('')
  })

  it('când, după listă', () => {
    const now = new Date('2026-11-29T12:00:00Z')
    const item = {
      createdAt: new Date('2026-11-29T11:48:00Z'),
      stageChangedAt: new Date('2026-11-27T12:00:00Z'),
      offerSentAt: new Date('2026-11-27T12:00:00Z'),
      stage: 'asteapta',
    }
    expect(whenText(item, 'sunat', now)).toBe('acum 12 minute')
    expect(whenText(item, 'asteapta', now)).toBe('oferta trimisă acum 2 zile')
  })
})

describe('căsuțele de preț și cantitate', () => {
  it('ce apare în căsuță se citește înapoi la fel; altceva nu e un preț', () => {
    for (const bani of [145_000, 1250, 99, 0]) expect(readLei(leiInput(bani))).toBe(bani)
    expect(leiInput(145_000)).toBe('1.450')
    expect(leiInput(1250)).toBe('12,5')
    expect(leiInput(null)).toBe('')
    expect(readLei('')).toBeNull()
    expect(readLei('1.500')).toBe(150_000)
    expect(readLei('1,450.50')).toBeUndefined()
    expect(readLei('doi lei')).toBeUndefined()
    expect(quantityInput(2.5)).toBe('2,5')
  })
})

describe('totalul, din ce scrie omul acum', () => {
  const saved = { delivery: 'city' as const, deliveryCostBani: 15_000 }

  it('prețul scris (încă nesalvat) intră în total; fără preț pe un rând, nu e total', () => {
    expect(liveQuote([dulap, cuie], { prices: {}, quantities: {}, bases: {} }, saved).offerTotalBani).toBeNull()
    const live = liveQuote([dulap, cuie], { prices: { 2: '12' }, quantities: {}, bases: {} }, saved)
    expect(live.items.map((item) => item.lineTotalBani)).toEqual([87_000, 2400])
    expect(live.offerTotalBani).toBe(87_000 + 2400 + 15_000)
  })

  it('cantitatea și felul prețului scrise acum; un preț care nu se citește lasă rândul fără valoare', () => {
    const live = liveQuote([dulap], { prices: {}, quantities: { 1: '10' }, bases: { 1: 'piece' } }, saved)
    expect(live.items[0]).toMatchObject({ quantity: 10, lineTotalBani: 1_450_000, volumeM3: 0.3 })
    expect(liveQuote([dulap], { prices: { 1: 'abc' }, quantities: {}, bases: {} }, saved).items[0]!.lineTotalBani).toBeNull()
  })

  it('transportul după livrarea aleasă acum (la ridicare nu intră) și după suma scrisă', () => {
    expect(liveQuote([dulap], { prices: {}, quantities: {}, bases: {}, delivery: 'pickup' }, saved).offerTotalBani).toBe(87_000)
    expect(liveQuote([dulap], { prices: {}, quantities: {}, bases: {}, deliveryCost: '200' }, saved).offerTotalBani).toBe(87_000 + 20_000)
  })
})

describe('coada salvărilor automate', () => {
  const okAfter = (version: number, delayMs = 0) => async () => {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
    return { ok: true as const, data: { version } }
  }

  it('salvările pleacă una după alta, fiecare cu versiunea întoarsă de cea dinainte', async () => {
    const seen: number[] = []
    const statuses: string[] = []
    const queue = createSaveQueue(5, { status: (status) => void statuses.push(status) })
    const first = queue.save(async (version) => {
      seen.push(version)
      await new Promise((resolve) => setTimeout(resolve, 20))
      return { ok: true, data: { version: version + 1 } }
    })
    const second = queue.save(async (version) => {
      seen.push(version)
      return { ok: true, data: { version: version + 1 } }
    })
    await Promise.all([first, second])
    expect(seen).toEqual([5, 6])
    expect(queue.currentVersion()).toBe(7)
    expect(statuses.at(-1)).toBe('saved')
    // Pagina refăcută de pe server cu o versiune mai nouă: o ia; cu una mai veche, nu.
    queue.syncServerVersion(9)
    queue.syncServerVersion(3)
    expect(queue.currentVersion()).toBe(9)
  })

  it('după „altcineva a schimbat cererea”, nimic nu mai pleacă până la reîncărcare', async () => {
    const conflicts: string[] = []
    const queue = createSaveQueue(1, { conflict: (message) => void conflicts.push(message) })
    const refused = await queue.save(async () => ({ ok: false, error: { code: 'conflict', message: REQUEST_CONFLICT } }))
    expect(refused.ok).toBe(false)
    expect(conflicts).toEqual([REQUEST_CONFLICT])
    let ran = false
    const blocked = await queue.save(async () => {
      ran = true
      return { ok: true, data: { version: 2 } }
    })
    expect(ran).toBe(false)
    expect(blocked).toEqual({ ok: false, error: { code: 'conflict', message: REQUEST_CONFLICT } })
    // Un conflict pe câmp (alt fel de „conflict”) nu oprește pagina.
    const other = createSaveQueue(1)
    await other.save(async () => ({ ok: false, error: { code: 'conflict', message: 'Produsul nu mai e în vânzare.' } }))
    expect(other.conflict()).toBeNull()
  })

  it('o notiță după care versiunea a sărit (a schimbat și altcineva) oprește salvările; fără salt, nu', async () => {
    const quiet = createSaveQueue(3)
    await quiet.save(okAfter(4), { versioned: false })
    expect(quiet.conflict()).toBeNull()
    const jumped = createSaveQueue(3)
    const note = await jumped.save(okAfter(6), { versioned: false })
    expect(note.ok).toBe(true)
    expect(jumped.conflict()).toBe(REQUEST_CONFLICT)
  })

  it('serverul nu răspunde: eroare clară, coada merge mai departe', async () => {
    const queue = createSaveQueue(1)
    const failed = await queue.save(async () => {
      throw new Error('fetch failed')
    })
    expect(failed).toEqual({ ok: false, error: { code: 'invalid', message: SAVE_OFFLINE } })
    expect((await queue.save(okAfter(2))).ok).toBe(true)
  })
})

describe('o valoare scrisă din nou cât se salva alta', () => {
  it('„B”, apoi iar „A” cât pleca „B”: pe server ajunge „A”', async () => {
    // Ca adresa din pagina cererii: pagina arată ce era pe server la ultima reîncărcare („A”, versiunea 1).
    const server = { value: 'A', version: 1 }
    const page = { value: 'A', version: 1 }
    const queue = createSaveQueue(1)
    const sent = createSentValues()
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const commit = async (value: string) => {
      // Comparat doar cu pagina, „A” ar fi părut neschimbat și s-ar fi pierdut.
      if (value === sent.baseline('adresa', page.value, page.version)) return 'neschimbat'
      const token = sent.send('adresa', value)
      const result = await queue.save(async (version) => {
        if (value === 'B') await gate
        server.value = value
        server.version = version + 1
        return { ok: true as const, data: { version: server.version } }
      })
      sent.done('adresa', token, value, result.ok ? result.data.version : null)
      return 'trimis'
    }
    const first = commit('B')
    const second = commit('A')
    release()
    expect(await first).toBe('trimis')
    expect(await second).toBe('trimis')
    expect(server).toEqual({ value: 'A', version: 3 })
  })

  it('cu ce se compară: ce am trimis, până o aduce pagina; după o salvare nereușită, pagina', () => {
    const sent = createSentValues()
    expect(sent.baseline('pret', '100', 1)).toBe('100')
    const token = sent.send('pret', '200')
    expect(sent.baseline('pret', '100', 1)).toBe('200')
    sent.done('pret', token, '200', 2)
    // Salvat ca versiunea 2, pagina e încă la 1: „100” scris iar e o schimbare.
    expect(sent.baseline('pret', '100', 1)).toBe('200')
    // Pagina a ajuns la 2 (sau mai departe, de exemplu „Folosește prețurile din catalog”): contează pagina.
    expect(sent.baseline('pret', '200', 2)).toBe('200')
    expect(sent.baseline('pret', '150', 3)).toBe('150')
    // O salvare care n-a mers nu rămâne „trimisă”.
    const failed = sent.send('pret', '300')
    sent.done('pret', failed, '300', null)
    expect(sent.baseline('pret', '150', 3)).toBe('150')
    // Două în drum: contează ultima; când se termină prima, a doua e tot în drum.
    const one = sent.send('pret', '400')
    const two = sent.send('pret', '500')
    sent.done('pret', one, '400', 4)
    expect(sent.baseline('pret', '150', 3)).toBe('500')
    sent.done('pret', two, '500', 5)
    expect(sent.baseline('pret', '400', 4)).toBe('500')
  })
})

describe('ciornele și contactul', () => {
  it('o ciornă se șterge doar dacă e încă textul trimis', () => {
    expect(withoutDraftIfSame({ 1: '12', 2: '5' }, 1, '12')).toEqual({ 2: '5' })
    // Omul a scris „13” cât se salva „12”: „13” rămâne (pleacă la ieșirea din căsuță).
    expect(withoutDraftIfSame({ 1: '13' }, 1, '12')).toEqual({ 1: '13' })
  })

  it('contactul: schimbările apropiate se adună; după salvare ies (o salvare de mai târziu pleacă de la server)', () => {
    type Contact = { address: string; delivery: string; name: string }
    let edited: Partial<Contact> = {}
    edited = mergeContactEdits(edited, { address: 'Str. Nouă 1' })
    edited = mergeContactEdits(edited, { delivery: 'city' })
    expect(edited).toEqual({ address: 'Str. Nouă 1', delivery: 'city' })
    // Adresa s-a salvat; între timp omul a ales altă livrare: aceea rămâne.
    edited = mergeContactEdits(edited, { delivery: 'county' })
    edited = settleContactEdits(edited, { address: 'Str. Nouă 1' })
    expect(edited).toEqual({ delivery: 'county' })
    edited = settleContactEdits(edited, { delivery: 'city' })
    expect(edited).toEqual({ delivery: 'county' })
    edited = settleContactEdits(edited, { delivery: 'county' })
    expect(edited).toEqual({})
  })
})
