/**
 * Calculele cererii (forms/requests, singurul lor loc): eticheta rândului de cherestea, volumul, valoarea
 * pe rând (m³ / bucată / produs), transportul doar la livrare, totalul doar cu toate prețurile; plus ce
 * scrie omul („2,5”, „1.450,50”), textul de căutare și textele ofertei.
 */
import { describe, expect, it } from 'vitest'

import {
  chargedTransportBani,
  computeQuote,
  discountTotals,
  hasDiscount,
  lineTotalBani,
  LIST_PRICE_NOT_HIGHER,
  listLineTotalBani,
  lineVolumeM3,
  lumberLineLabel,
  catalogPriceSuggestion,
  formatLineVolume,
  isValidEmail,
  LUMBER_LABELS,
  offerFieldsSchema,
  offerProblems,
  parseDiscountPercent,
  parsePriceBani,
  priceAfterPercent,
  parseQuantity,
  quantityProblem,
  phoneRequestSchema,
  requestLineSchema,
  requestSearchText,
  roundVolume,
  stageChangeSchema,
  type QuoteLineInput,
} from '../src/forms/requests'
import { offerMessages, quoteSummaryParts, whatsappLinks, WHATSAPP_URL_LIMIT } from '../src/services/requests-emails'

const lumber = (overrides: Partial<QuoteLineInput> = {}): QuoteLineInput => ({
  kind: 'lumber',
  thicknessCm: 5,
  widthCm: 15,
  lengthM: 4,
  quantity: 20,
  unitPriceBani: null,
  priceBasis: 'm3',
  ...overrides,
})

const product = (overrides: Partial<QuoteLineInput> = {}): QuoteLineInput => ({
  kind: 'product',
  thicknessCm: null,
  widthCm: null,
  lengthM: null,
  quantity: 2,
  unitPriceBani: null,
  priceBasis: 'm3',
  ...overrides,
})

describe('eticheta și volumul la cherestea', () => {
  it('„Dulap 5 × 15 cm · 4 m”, cu virgulă la zecimale; fără tip, „Cherestea”', () => {
    expect(lumberLineLabel({ lumberType: 'dulap', thicknessCm: 5, widthCm: 15, lengthM: 4 })).toBe('Dulap 5 × 15 cm · 4 m')
    expect(lumberLineLabel({ lumberType: 'scandura', thicknessCm: 2.5, widthCm: 15, lengthM: 3 })).toBe('Scândură 2,5 × 15 cm · 3 m')
    expect(lumberLineLabel({ lumberType: null, thicknessCm: 5, widthCm: 5, lengthM: 4.5 })).toBe('Cherestea 5 × 5 cm · 4,5 m')
    expect(lumberLineLabel({ lumberType: 'rigla', thicknessCm: 5, widthCm: 5, lengthM: null })).toBe('Riglă 5 × 5 cm')
  })

  it('volumul: grosime × lățime × lungime × bucăți, rotunjit la 4 zecimale; null la produse sau fără dimensiuni', () => {
    expect(lineVolumeM3(lumber())).toBe(0.6)
    expect(lineVolumeM3(lumber({ thicknessCm: 2.5, lengthM: 3, quantity: 40 }))).toBe(0.45)
    // 0,3 × 0,1 … erori de virgulă mobilă rotunjite
    expect(lineVolumeM3(lumber({ thicknessCm: 3, widthCm: 10, lengthM: 1, quantity: 1 }))).toBe(0.003)
    expect(roundVolume(0.30000000000000004)).toBe(0.3)
    expect(lineVolumeM3(lumber({ lengthM: null }))).toBeNull()
    expect(lineVolumeM3(product())).toBeNull()
  })
})

describe('valoarea pe rând și totalul', () => {
  it('exemplul din ecranul aprobat: 870 + 630 + 24 + transport 150 = 1.674,00 lei', () => {
    const items = [
      lumber({ unitPriceBani: 145_000 }),
      lumber({ thicknessCm: 2.5, lengthM: 3, quantity: 40, unitPriceBani: 140_000 }),
      product({ quantity: 2, unitPriceBani: 1200 }),
    ]
    const quote = computeQuote(items, chargedTransportBani('city', 15_000))
    expect(quote.items.map((item) => item.lineTotalBani)).toEqual([87_000, 63_000, 2400])
    expect(quote.items.map((item) => item.volumeM3)).toEqual([0.6, 0.45, null])
    expect(quote).toMatchObject({ totalPieces: 60, totalVolumeM3: 1.05, linesTotalBani: 152_400, offerTotalBani: 167_400, tooLarge: false })
  })

  it('cherestea pe bucată: bucăți × preț; la produse felul prețului nu contează', () => {
    expect(lineTotalBani(lumber({ priceBasis: 'piece', unitPriceBani: 4550 }))).toBe(91_000)
    expect(lineTotalBani(product({ quantity: 2.5, unitPriceBani: 1999, priceBasis: 'piece' }))).toBe(4998)
    expect(lineTotalBani(product({ quantity: 2.5, unitPriceBani: 1999, priceBasis: 'm3' }))).toBe(4998)
  })

  it('fără preț, sau pe m³ fără dimensiuni: rândul n-are valoare și oferta n-are total', () => {
    expect(lineTotalBani(lumber())).toBeNull()
    expect(lineTotalBani(lumber({ lengthM: null, unitPriceBani: 100_000 }))).toBeNull()
    const quote = computeQuote([lumber({ unitPriceBani: 100_000 }), product()], 0)
    expect(quote.offerTotalBani).toBeNull()
    expect(computeQuote([], 5000).offerTotalBani).toBeNull()
  })

  it('transportul intră doar la livrare (nu la „ridică de la depozit”, chiar dacă a rămas o sumă)', () => {
    expect(chargedTransportBani('pickup', 15_000)).toBe(0)
    expect(chargedTransportBani('county', 15_000)).toBe(15_000)
    expect(chargedTransportBani('city', null)).toBe(0)
  })

  it('o valoare care nu încape în bază e semnalată', () => {
    expect(computeQuote([product({ quantity: 10_000, unitPriceBani: 100_000_000 })], 0).tooLarge).toBe(true)
  })

  it('prețul din catalog, ca sugestie: la cherestea după unitatea produsului', () => {
    expect(catalogPriceSuggestion('lumber', 'm3', 150_000)).toEqual({ suggestedBasis: 'm3', suggestedPriceBani: 150_000 })
    expect(catalogPriceSuggestion('lumber', null, 150_000)).toEqual({ suggestedBasis: 'm3', suggestedPriceBani: 150_000 })
    expect(catalogPriceSuggestion('lumber', 'buc', 2500)).toEqual({ suggestedBasis: 'piece', suggestedPriceBani: 2500 })
    // Pe metru nu se poate calcula: fără sugestie.
    expect(catalogPriceSuggestion('lumber', 'm', 900)).toEqual({ suggestedBasis: 'm3', suggestedPriceBani: null })
    expect(catalogPriceSuggestion('product', 'kg', 1200)).toEqual({ suggestedBasis: 'm3', suggestedPriceBani: 1200 })
    expect(catalogPriceSuggestion('product', 'kg', null)).toEqual({ suggestedBasis: 'm3', suggestedPriceBani: null })
  })

  it('jumătatea de ban se rotunjește în sus, cu numere întregi (fără 0,49999…)', () => {
    // 0,0225 m³ × 10,00 lei = 22,5 bani → 23
    expect(lineTotalBani(lumber({ thicknessCm: 15, widthCm: 15, lengthM: 1, quantity: 1, unitPriceBani: 1000 }))).toBe(23)
    // 1,005 × 1,00 leu = 100,5 bani → 101 (cu virgulă mobilă ar ieși 100)
    expect(lineTotalBani(product({ quantity: 1.005, unitPriceBani: 100 }))).toBe(101)
    expect(lineTotalBani(product({ quantity: 0.335, unitPriceBani: 3 }))).toBe(1)
  })

  it('volumul scris în ofertă reface valoarea: 3 zecimale, sau 4 când are a patra', () => {
    expect(formatLineVolume(0.6)).toBe('0,600 m³')
    expect(formatLineVolume(0.0225)).toBe('0,0225 m³')
    expect(lineVolumeM3(lumber({ thicknessCm: 15, widthCm: 15, lengthM: 1, quantity: 1 }))).toBe(0.0225)
  })

  it('un volum care nu încape în bază e semnalat', () => {
    const huge = Array.from({ length: 200 }, () => lumber({ thicknessCm: 500, widthCm: 500, lengthM: 30, quantity: 10_000 }))
    expect(computeQuote(huge, 0).tooLarge).toBe(true)
  })

  it('etichetele și volumul la fel ca în forms/products (acolo sunt cu zod)', async () => {
    const products = await import('../src/forms/products')
    expect(LUMBER_LABELS).toEqual(products.LUMBER_TYPE_LABELS)
    expect(lineVolumeM3(lumber({ quantity: 1 }))).toBe(roundVolume(products.pieceVolumeM3(5, 15, 4)))
  })
})

describe('ce mai lipsește ca oferta să plece', () => {
  it('rânduri fără preț, transportul și adresa la livrare', () => {
    const quote = computeQuote([lumber({ unitPriceBani: 145_000 }), product()], 0)
    const items = quote.items.map((item, index) => ({ ...item, label: index === 0 ? 'Dulap' : 'Cuie' }))
    expect(offerProblems({ items, delivery: 'city', address: null, deliveryCostBani: null })).toEqual([
      'Rândul 2 (Cuie) nu are preț.',
      'Completează transportul (pune 0 dacă e gratuit).',
      'Scrie adresa de livrare.',
    ])
    expect(offerProblems({ items: [], delivery: 'pickup', address: null, deliveryCostBani: null })).toEqual([
      'Cererea nu are niciun rând. Adaugă rândurile (din poză sau de la telefon) și pune prețurile.',
    ])
  })
})

describe('ce scrie omul', () => {
  it('cantități și prețuri în felul nostru', () => {
    expect(parseQuantity('2,5')).toBe(2.5)
    // „1.000” poate fi 1000 sau 1: nu se ghicește (mesajul spune cum să se scrie); „1.000.000” e clar.
    expect(parseQuantity('1.000')).toBeNull()
    expect(parseQuantity('1.000.000')).toBe(1_000_000)
    expect(parseQuantity('40,25')).toBe(40.25)
    expect(parseQuantity(20)).toBe(20)
    expect(parseQuantity('0')).toBeNull()
    expect(parseQuantity(0.0004)).toBeNull()
    expect(parseQuantity('1.500')).toBeNull()
    expect(quantityProblem('1.250')).toBe('Nu e clar cât e „1.250”: scrie 1250 sau 1,25.')
    expect(quantityProblem('1.000')).toBe('Nu e clar cât e „1.000”: scrie 1000 sau 1.')
    expect(parseQuantity('0.125')).toBe(0.125)
    expect(quantityProblem('0.125')).toBeNull()
    expect(parseQuantity('2.5')).toBe(2.5)
    expect(parseQuantity('1500')).toBe(1500)
    expect(quantityProblem('abc')).toBe('Scrie cantitatea, de exemplu 20 sau 2,5.')
    expect(parseQuantity('1,450.50')).toBeNull()
    expect(parseQuantity('abc')).toBeNull()
    expect(parsePriceBani('1.450,50')).toBe(145_050)
    expect(parsePriceBani(1450.5)).toBe(145_050)
    expect(parsePriceBani('')).toBeNull()
    expect(parsePriceBani(null)).toBeNull()
    expect(parsePriceBani('doi lei')).toBeUndefined()
    expect(parsePriceBani('1.500')).toBe(150_000)
    expect(parsePriceBani('1,450.50')).toBeUndefined()
    expect(parsePriceBani(1.005)).toBeUndefined()
    expect(parsePriceBani(0.29)).toBe(29)
  })

  it('rândul nou: produs ales sau scris de mână, cu mesaje în română', () => {
    expect(requestLineSchema.parse({ source: 'product', productId: '12', quantity: '20', lengthM: '4' })).toEqual({
      source: 'product',
      productId: 12,
      quantity: 20,
      lengthM: 4,
    })
    expect(requestLineSchema.parse({ source: 'manual', kind: 'product', label: ' Cuie  100 mm ', quantity: '2', unit: 'kg', unitPrice: '12' })).toMatchObject({
      label: 'Cuie 100 mm',
      quantity: 2,
      unit: 'kg',
      unitPrice: 1200,
    })
    const bad = requestLineSchema.safeParse({ source: 'product', productId: 12, quantity: 'multe' })
    expect(bad.success).toBe(false)
    if (!bad.success) expect(bad.error.issues[0]!.message).toBe('Scrie cantitatea, de exemplu 20 sau 2,5.')
  })

  it('oferta: zilele între 1 și 365, transportul gol = necompletat', () => {
    expect(offerFieldsSchema.parse({ deliveryCost: '', validDays: '7', note: '  ' })).toEqual({ deliveryCost: null, validDays: 7, note: null })
    expect(offerFieldsSchema.safeParse({ validDays: 0 }).success).toBe(false)
  })

  it('cererea primită la telefon pornește implicit de la „Am vorbit, trimit oferta”', () => {
    const parsed = phoneRequestSchema.parse({
      name: 'Test local',
      phone: '',
      email: '',
      delivery: 'pickup',
      address: '',
      message: '',
      projectNote: '',
      needsHelp: false,
    })
    expect(parsed).toMatchObject({ stage: 'oferta', lines: [], phone: '', email: null, address: null })
    expect(stageChangeSchema.safeParse({ stage: 'pierduta', lostReason: 'pret' }).success).toBe(true)
    expect(stageChangeSchema.safeParse({ stage: 'pierduta', lostReason: 'nu-stiu' }).success).toBe(false)
  })

  it('textul de căutare are forma copierii din Payload: nume, telefon scris și normalizat, email, rândurile', () => {
    expect(
      requestSearchText({
        name: 'Ștefan Țepeș',
        phone: '0700 000 001',
        phoneNormalized: '40700000001',
        email: 'test@example.com',
        itemLabels: ['Scândură 2,5 × 15 cm · 3 m'],
      }),
    ).toBe('stefan tepes 0700 000 001 40700000001 test example.com scandura 2.5x15 cm 3 m')
  })
})

describe('emailul', () => {
  it('o singură adresă, fără spații, virgule, „?” sau mai multe „@”', () => {
    expect(isValidEmail('test.local+cereri@example.com')).toBe(true)
    for (const bad of ['a@b', 'a b@example.com', 'a@example.com,b@example.com', 'a?@example.com', 'a@b@example.com', 'a@example', '@example.com', 'a..b@example.com']) {
      expect(isValidEmail(bad), bad).toBe(false)
    }
  })
})

describe('textele', () => {
  it('rezumatul: dimensiuni, bucăți, volum, produse', () => {
    expect(
      quoteSummaryParts({ items: [{ kind: 'lumber' }, { kind: 'lumber' }, { kind: 'product' }], totalPieces: 40, totalVolumeM3: 0.3 }),
    ).toEqual(['2 dimensiuni de cherestea (40 de bucăți, 0,300 m³)', 'un produs'])
  })

  it('oferta: rândurile dau totalul, transportul apare doar la livrare, WhatsApp cu bold', () => {
    const messages = offerMessages({
      name: 'Test local',
      content: {
        items: [
          {
            kind: 'lumber',
            label: 'Dulap 5 × 15 cm · 4 m',
            quantity: 20,
            unit: null,
            lengthM: 4,
            volumeM3: 0.6,
            priceBasis: 'm3',
            unitPriceBani: 145_000,
            lineTotalBani: 87_000,
          },
        ],
        delivery: 'city',
        address: 'Str. Test 2',
        deliveryCostBani: 0,
        note: 'Livrăm joi.',
        validDays: 7,
      },
      totalBani: 87_000,
      settings: { address: 'Str. Test 1', phones: [{ number: '0700 000 001' }], email: null, openingHours: [], responseTime: null },
      siteUrl: 'https://exemplu.ro',
      now: new Date('2026-11-29T10:00:00Z'),
    })
    expect(messages.subject).toBe('Oferta ta de la Mateka Pro Distribution · 870,00 lei')
    expect(messages.text).toContain('• Dulap 5 × 15 cm · 4 m: 20 buc. (0,600 m³) × 1.450,00 lei/m³ = 870,00 lei')
    expect(messages.text).toContain('Transport: gratuit')
    expect(messages.text).toContain('Livrare în Tulcea: Str. Test 2.')
    expect(messages.text).toContain('Oferta e valabilă până pe 6 decembrie 2026.')
    expect(messages.whatsappText).toContain('*Total: 870,00 lei (cu TVA)*')
    expect(messages.validUntil).toEqual(new Date('2026-12-06T10:00:00Z'))
  })

  it('linkul wa.me: numărul normalizat; textul prea lung nu intră în link', () => {
    expect(whatsappLinks('0700 000 001', 'Bună')).toEqual({
      chatUrl: 'https://wa.me/40700000001',
      url: 'https://wa.me/40700000001?text=Bun%C4%83',
    })
    expect(whatsappLinks('0700 000 001', 'x'.repeat(WHATSAPP_URL_LIMIT))?.url).toBeNull()
    expect(whatsappLinks('int. 12', 'Bună')).toBeNull()
  })
})

describe('textul scris de om în ofertă', () => {
  it('numele, adresa și mesajul apar escapate în HTML', () => {
    const messages = offerMessages({
      name: 'Test <script>alert(1)</script>',
      content: {
        items: [{ kind: 'product', label: 'Cuie <b>100</b>', quantity: 2, unit: 'kg', lengthM: null, volumeM3: null, priceBasis: 'm3', unitPriceBani: 1200, lineTotalBani: 2400 }],
        delivery: 'city',
        address: 'Str. "><img src=x onerror=alert(1)>',
        deliveryCostBani: 0,
        note: 'Livrăm <iframe src=x></iframe>',
        validDays: 7,
      },
      totalBani: 2400,
      settings: { address: null, phones: [], email: null, openingHours: [], responseTime: null },
      siteUrl: 'https://exemplu.ro',
      now: new Date('2026-11-29T10:00:00Z'),
    })
    for (const raw of ['<script>', '<img src=x', '<iframe', '<b>100']) expect(messages.html).not.toContain(raw)
    expect(messages.html).toContain('Test &lt;script&gt;')
    expect(messages.html).toContain('&lt;iframe src=x&gt;')
    // Fără volum la un rând fără volum (nu „(0,000 m³)”).
    expect(messages.text).toContain('• Cuie <b>100</b>: 2 × 12,00 lei/kg = 24,00 lei')
    expect(messages.text).not.toContain('m³')
  })
})

describe('reducerea: prețul standard pe rânduri', () => {
  it('valoarea la prețul standard se face cu aceeași funcție ca valoarea rândului (m³, bucată, produs)', () => {
    const m3 = lumber({ unitPriceBani: 145_000, listUnitPriceBani: 160_000 })
    expect(listLineTotalBani(m3)).toBe(lineTotalBani({ ...m3, unitPriceBani: 160_000 }))
    expect(listLineTotalBani(m3)).toBe(96_000)
    const piece = lumber({ priceBasis: 'piece', unitPriceBani: 4_000, listUnitPriceBani: 4_550 })
    expect(listLineTotalBani(piece)).toBe(91_000)
    const bag = product({ quantity: 2.5, unitPriceBani: 4_500, listUnitPriceBani: 5_001 })
    expect(listLineTotalBani(bag)).toBe(lineTotalBani({ ...bag, unitPriceBani: 5_001 }))
  })

  it('o reducere se arată doar când prețul standard e mai mare decât prețul', () => {
    expect(hasDiscount({ unitPriceBani: 100, listUnitPriceBani: 120 })).toBe(true)
    expect(hasDiscount({ unitPriceBani: 100, listUnitPriceBani: 100 })).toBe(false)
    expect(hasDiscount({ unitPriceBani: 100, listUnitPriceBani: 90 })).toBe(false)
    expect(hasDiscount({ unitPriceBani: null, listUnitPriceBani: 120 })).toBe(false)
    expect(hasDiscount({ unitPriceBani: 100, listUnitPriceBani: null })).toBe(false)
    expect(hasDiscount({ unitPriceBani: 100 })).toBe(false)
    expect(listLineTotalBani(lumber({ unitPriceBani: 145_000, listUnitPriceBani: 145_000 }))).toBeNull()
  })

  it('totalurile: la prețul standard, reducerea, de plată; transportul nu are reducere', () => {
    const quote = computeQuote(
      [lumber({ unitPriceBani: 145_000, listUnitPriceBani: 160_000 }), product({ unitPriceBani: 4_500 })],
      chargedTransportBani('city', 15_000),
    )
    expect(quote.items.map((item) => item.listLineTotalBani)).toEqual([96_000, null])
    expect(quote.linesTotalBani).toBe(96_000)
    expect(quote.offerTotalBani).toBe(111_000)
    expect(quote.discount).toEqual({ standardTotalBani: 105_000, discountBani: 9_000 })
    // Fără reducere: standardul e chiar totalul rândurilor.
    expect(computeQuote([product({ unitPriceBani: 4_500 })], 0).discount).toEqual({ standardTotalBani: 9_000, discountBani: 0 })
    // Cât lipsește un preț, nici totalul, nici reducerea.
    expect(computeQuote([lumber({ listUnitPriceBani: 160_000 })], 0).discount).toBeNull()
    // Trimiterile vechi, fără câmpurile de reducere.
    expect(discountTotals([{ lineTotalBani: 87_000 }, { lineTotalBani: 9_000, listLineTotalBani: null }])).toEqual({
      standardTotalBani: 96_000,
      discountBani: 0,
    })
  })

  it('un preț standard care nu e mai mare oprește oferta', () => {
    const quote = computeQuote(
      [lumber({ unitPriceBani: 145_000, listUnitPriceBani: 145_000 }), product({ unitPriceBani: 4_500, listUnitPriceBani: 5_000 })],
      0,
    )
    const items = quote.items.map((item, index) => ({ ...item, label: index === 0 ? 'Dulap' : 'Cuie' }))
    expect(offerProblems({ items, delivery: 'pickup', address: null, deliveryCostBani: null })).toEqual([
      'Rândul 1 (Dulap): prețul standard trebuie să fie mai mare decât prețul din ofertă.',
    ])
    expect(LIST_PRICE_NOT_HIGHER).toBe('Prețul standard trebuie să fie mai mare decât prețul din ofertă.')
  })

  it('reducerea în procente, din prețul standard, rotunjită la ban; procentele scrise de om', () => {
    expect(priceAfterPercent(145_000, 10)).toBe(130_500)
    expect(priceAfterPercent(133_300, 7)).toBe(123_969)
    expect(priceAfterPercent(999, 12.5)).toBe(874)
    expect(parseDiscountPercent('10')).toBe(10)
    expect(parseDiscountPercent('7,5 %')).toBe(7.5)
    expect(parseDiscountPercent(12.25)).toBe(12.25)
    for (const bad of ['0', '100', '-5', 'zece', '', '7,555']) expect(parseDiscountPercent(bad)).toBeNull()
    expect(offerFieldsSchema.safeParse({ discountPercent: '150' }).success).toBe(false)
    expect(offerFieldsSchema.parse({ discountPercent: '10', prices: [{ itemId: 1, listUnitPrice: '1.600' }] })).toEqual({
      discountPercent: 10,
      prices: [{ itemId: 1, listUnitPrice: 160_000 }],
    })
  })

  it('textele ofertei: standardul tăiat în HTML (<s>) și pe WhatsApp (~), „în loc de” în textul simplu, plus economia', () => {
    const messages = offerMessages({
      name: 'Test local',
      content: {
        items: [
          {
            kind: 'lumber',
            label: 'Dulap 5 × 15 cm · 4 m',
            quantity: 20,
            unit: null,
            lengthM: 4,
            volumeM3: 0.6,
            priceBasis: 'm3',
            unitPriceBani: 145_000,
            lineTotalBani: 87_000,
            listUnitPriceBani: 160_000,
            listLineTotalBani: 96_000,
          },
          {
            kind: 'product',
            label: 'Cuie',
            quantity: 2,
            unit: 'kg',
            lengthM: null,
            volumeM3: null,
            priceBasis: 'm3',
            unitPriceBani: 1200,
            lineTotalBani: 2400,
            listUnitPriceBani: null,
            listLineTotalBani: null,
          },
        ],
        delivery: 'city',
        address: 'Str. Test 2',
        deliveryCostBani: 15_000,
        note: null,
        validDays: 7,
        company: { name: null, cif: null, regCom: null, registeredAddress: null, depotAddress: null, phones: [], email: null },
      },
      totalBani: 104_400,
      settings: { address: 'Str. Test 1', phones: [{ number: '0700 000 001' }], email: 'depozit@example.com', openingHours: [], responseTime: null },
      siteUrl: 'https://exemplu.ro',
      now: new Date('2026-11-29T10:00:00Z'),
    })
    expect(messages.html).toContain('<s style="color:#6B645B">1.600,00 lei/m³</s> 1.450,00 lei/m³')
    expect(messages.html).toContain('<s style="color:#6B645B">960,00 lei</s> 870,00 lei')
    expect(messages.html).toContain('Economisești 90,00 lei.')
    expect(messages.whatsappText).toContain(
      '• Dulap 5 × 15 cm · 4 m: 20 buc. (0,600 m³) × ~1.600,00 lei/m³~ 1.450,00 lei/m³ = ~960,00 lei~ 870,00 lei',
    )
    expect(messages.whatsappText).toContain('• Cuie: 2 × 12,00 lei/kg = 24,00 lei')
    expect(messages.whatsappText).toContain('*Total: 1.044,00 lei (cu TVA)*\nEconomisești 90,00 lei.')
    expect(messages.text).toContain(
      '• Dulap 5 × 15 cm · 4 m: 20 buc. (0,600 m³) × 1.450,00 lei/m³ (în loc de 1.600,00 lei/m³) = 870,00 lei (în loc de 960,00 lei)',
    )
    expect(messages.text).toContain('Economisești 90,00 lei.')
    expect(messages.text).not.toContain('~')
  })
})
