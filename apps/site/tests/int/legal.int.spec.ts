// @vitest-environment node
/**
 * Datele firmei și paginile legale: subsolul arată firma, CIF-ul, Registrul Comerțului, sediul,
 * linkurile spre termeni, confidențialitate, ANPC și SAL (nu și spre platforma SOL a UE, închisă);
 * câmpurile goale nu apar. Paginile legale folosesc datele firmei și spun ce face site-ul de fapt.
 * Sitemap-ul are cele două pagini noi.
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { PrivacyPolicy } from '@/app/(frontend)/politica-de-confidentialitate/PrivacyPolicy'
import { TermsAndConditions } from '@/app/(frontend)/termeni-si-conditii/TermsAndConditions'
import { CompanyDetails } from '@/app/(frontend)/contact/CompanyDetails'
import { companyFacts, companyIdentitySentence, postalAddress } from '@/app/(frontend)/_legal/legal'
import { SiteFooter } from '@/components/site/SiteFooter'
import type { PublicSiteSettings } from '@/lib/site'

// Formularul de cerere, fără trimitere (acțiunea de server cere baza).
vi.mock('@/app/(frontend)/oferta/actions', () => ({ submitQuoteRequest: async () => ({ ok: false }) }))

vi.mock('@/lib/catalog', () => ({
  getAllCategories: async () => [],
  getCatalogProducts: async () => [],
  productPath: () => '/produs/x',
}))

const EMPTY: PublicSiteSettings = {
  address: null,
  phones: [],
  whatsapp: null,
  email: null,
  openingHours: [],
  mapsUrl: null,
  wazeUrl: null,
  facebookUrl: null,
  instagramUrl: null,
  responseTime: null,
  onOrderLeadTime: null,
  deliveryInfo: null,
  companyName: null,
  companyCif: null,
  companyRegCom: null,
  companyRegisteredAddress: null,
  companyShareCapital: null,
}

const FULL: PublicSiteSettings = {
  ...EMPTY,
  address: 'Str. Taberei 47, Tulcea 820237',
  phones: [{ number: '0722 523 308' }],
  email: 'contact@exemplu.ro',
  companyName: 'MATEKA PRO DISTRIBUTION SRL',
  companyCif: 'RO33266263',
  companyRegCom: 'J2014000218361',
  companyRegisteredAddress: 'Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237',
}

const NO_TRACKING = { googleAnalytics: false, clarity: false }
const ALL_TRACKING = { googleAnalytics: true, clarity: true }

const html = (element: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(element)
/** Textul vizibil, fără etichete, cu spațiile strânse. */
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ')

const footer = (settings: PublicSiteSettings) =>
  html(createElement(SiteFooter, { settings, phones: settings.phones.map((p) => p.number), categories: [] }))

describe('datele firmei', () => {
  it('doar ce e completat, cu eticheta lui; câmpurile lipsă (cache vechi) nu strică nimic', () => {
    expect(companyFacts(FULL)).toEqual([
      { label: 'Firma', value: 'MATEKA PRO DISTRIBUTION SRL' },
      { label: 'CIF', value: 'RO33266263' },
      { label: 'Reg. Com.', value: 'J2014000218361' },
      { label: 'Sediul social', value: 'Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237' },
    ])
    expect(companyFacts({ ...FULL, companyRegCom: null, companyRegisteredAddress: '  ' }).map((fact) => fact.label)).toEqual([
      'Firma',
      'CIF',
    ])
    // Un rând din cache de dinainte de câmpurile noi.
    const stale = { ...EMPTY, address: 'Str. Taberei 47' } as Partial<PublicSiteSettings>
    delete stale.companyName
    expect(companyFacts(stale as PublicSiteSettings)).toEqual([])
    expect(postalAddress(stale as PublicSiteSettings)).toBe('Str. Taberei 47')
  })

  it('fraza cu operatorul are doar ce e completat', () => {
    expect(companyIdentitySentence(FULL)).toBe(
      'MATEKA PRO DISTRIBUTION SRL, cu sediul social în Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237, cod fiscal RO33266263, nr. de ordine în Registrul Comerțului J2014000218361',
    )
    expect(companyIdentitySentence(EMPTY)).toBe('Mateka Pro Distribution SRL')
  })
})

describe('subsolul', () => {
  it('firma, CIF, Reg. Com., sediul, paginile legale, ANPC și SAL; fără platforma SOL', () => {
    const markup = footer(FULL)
    const visible = text(markup)
    expect(visible).toContain('MATEKA PRO DISTRIBUTION SRL')
    expect(visible).toContain('CIF RO33266263')
    expect(visible).toContain('Reg. Com. J2014000218361')
    expect(visible).toContain('Sediul social: Str. Taberei nr. 47, C2, Mun. Tulcea, jud. Tulcea, 820237')
    expect(markup).toContain('href="/termeni-si-conditii"')
    expect(markup).toContain('href="/politica-de-confidentialitate"')
    expect(markup).toContain('href="https://anpc.ro/"')
    expect(markup).toContain('href="https://anpc.ro/ce-este-sal/"')
    expect(markup).not.toMatch(/ec\.europa\.eu\/consumers\/odr|\/odr\b/i)
  })

  it('capitalul social apare doar când e completat', () => {
    expect(text(footer({ ...FULL, companyShareCapital: '200 lei' }))).toContain('Capital social: 200 lei')
    expect(text(footer(FULL))).not.toContain('Capital social')
    expect(companyIdentitySentence({ ...FULL, companyShareCapital: '200 lei' })).toMatch(/, capital social 200 lei$/)
  })

  it('fără datele firmei: nimic gol pe ecran, doar numele de rezervă', () => {
    const visible = text(footer(EMPTY))
    expect(visible).toContain('Mateka Pro Distribution SRL')
    expect(visible).not.toContain('CIF')
    expect(visible).not.toContain('Reg. Com.')
    expect(visible).not.toContain('Sediul social')
    expect(visible).not.toContain('null')
  })
})

describe('pagina de contact', () => {
  it('blocul „Date firmă” arată ce e completat și lipsește când nu e nimic', () => {
    const visible = text(html(createElement(CompanyDetails, { settings: { ...FULL, companyRegCom: null } })))
    expect(visible).toContain('Date firmă')
    expect(visible).toContain('RO33266263')
    expect(visible).not.toContain('Reg. Com.')
    expect(html(createElement(CompanyDetails, { settings: EMPTY }))).toBe('')
  })
})

describe('politica de confidențialitate', () => {
  it('operatorul, păstrarea (3 ani, 30 de zile), destinatarii, drepturile și ANSPDCP', () => {
    const markup = html(createElement(PrivacyPolicy, { settings: FULL, phones: ['0722 523 308'], tracking: ALL_TRACKING }))
    const visible = text(markup)
    expect(visible).toContain('Operatorul datelor este MATEKA PRO DISTRIBUTION SRL')
    expect(visible).toContain('cod fiscal RO33266263')
    expect(visible).toContain('3 ani după ultima activitate')
    // Temeiurile: pașii dinaintea unui contract, interesul legitim pentru istoric, acordul doar la statistici.
    expect(visible).toContain('art. 6 alin. (1) lit. b din GDPR')
    expect(visible).toContain('interesul nostru legitim de a ține evidența clienților (lit. f)')
    expect(visible).not.toContain('acordul pe care îl bifezi')
    expect(visible).toContain('jurnalele lui tehnice')
    expect(visible).toContain('Coada de trimitere a emailurilor automate')
    expect(visible).toContain('Contractele și facturile păstrate la client: cât cere legea')
    expect(visible).toContain('statisticile nu se mai încarcă')
    expect(visible).not.toContain('ștergem cookie-urile')
    expect(visible).toContain('Amprenta adresei IP: 30 de zile')
    for (const recipient of ['Resend', 'Google Analytics', 'Microsoft Clarity', 'WhatsApp']) expect(visible).toContain(recipient)
    for (const right of ['acces', 'rectificare', 'ștergere', 'restricționare', 'opoziție', 'portabilitate', 'retragi acordul'])
      expect(visible).toContain(right)
    expect(markup).toContain('href="https://www.dataprotection.ro/"')
    expect(markup).toContain('href="mailto:contact@exemplu.ro"')
    expect(markup).toContain('href="tel:+40722523308"')
    expect(markup).toContain('id="cookie-uri"')
    expect(visible).toContain('_ga')
    expect(visible).toContain('_clck')
  })

  it('fără statistici configurate: fără Google, Microsoft și tabelul de cookie-uri', () => {
    const visible = text(html(createElement(PrivacyPolicy, { settings: EMPTY, phones: [], tracking: NO_TRACKING })))
    expect(visible).toContain('Operatorul datelor este Mateka Pro Distribution SRL.')
    expect(visible).toContain('nu pune niciun cookie')
    expect(visible).not.toContain('Google')
    expect(visible).not.toContain('Clarity')
    expect(visible).not.toContain('_ga')
    expect(visible).toContain('Resend e o firmă din SUA')
    // Fără statistici, nu e nimic pe bază de acord de retras.
    expect(visible).not.toContain('retragi acordul')
  })
})

describe('termeni și condiții', () => {
  it('cine suntem, fără vânzare online, prețuri cu TVA informative, oferta scrisă, ANPC și SAL', () => {
    const markup = html(createElement(TermsAndConditions, { settings: FULL, phones: ['0722 523 308'] }))
    const visible = text(markup)
    expect(visible).toContain('MATEKA PRO DISTRIBUTION SRL')
    expect(visible).toContain('Nu vindem online')
    expect(visible).toContain('includ TVA')
    expect(visible).toContain('Sunt informative')
    expect(visible).toContain('valabilă cât scrie pe ea')
    expect(markup).toContain('href="https://anpc.ro/"')
    expect(markup).toContain('href="https://anpc.ro/ce-este-sal/"')
    expect(markup).not.toMatch(/odr/i)
  })
})

describe('acordul din formularul de cerere', () => {
  it('textul nou; linkul spre confidențialitate e lângă bifă, nu în etichetă, și spune că se deschide în filă nouă', async () => {
    const { QuoteForm } = await import('@/app/(frontend)/oferta/QuoteForm')
    const markup = html(createElement(QuoteForm, { catalog: [], phones: [], responseTime: null, initialProductId: null }))
    const label = /<label[^>]*>(?:(?!<\/label>)[\s\S])*name="consent"[\s\S]*?<\/label>/.exec(markup)?.[0] ?? ''
    expect(text(label)).toContain(
      'Sunt de acord ca Mateka să folosească aceste date ca să-mi răspundă la cerere și să păstreze istoricul cererilor mele.',
    )
    expect(label).not.toContain('<a')
    const link = /<a[^>]*href="\/politica-de-confidentialitate"[^>]*>[\s\S]*?<\/a>/.exec(markup)?.[0] ?? ''
    expect(link).toContain('target="_blank"')
    expect(text(link)).toContain('Cum folosim datele (se deschide în filă nouă)')
    expect(markup.indexOf(link)).toBeGreaterThan(markup.indexOf(label) + label.length - 1)
  })
})

describe('sitemap', () => {
  it('are paginile legale', async () => {
    const { default: sitemap } = await import('@/app/sitemap')
    const urls = (await sitemap()).map((entry) => entry.url)
    expect(urls).toContain('http://localhost:3000/termeni-si-conditii')
    expect(urls).toContain('http://localhost:3000/politica-de-confidentialitate')
  })
})
