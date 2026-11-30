/**
 * Ce folosesc la comun subsolul, pagina de contact și paginile legale: adresele paginilor legale,
 * linkurile ANPC și datele firmei din „Date de pe site”. Câmpurile goale nu se arată.
 *
 * Datele vin dintr-un cache care poate fi mai vechi decât câmpurile noi (până la 5 minute după un
 * deploy), deci se verifică doar dacă sunt completate, nu dacă sunt `null`.
 */
import type { PublicSiteSettings } from '@/lib/site'

export const LEGAL_UPDATED_AT = '30 noiembrie 2026'

export const TERMS_PATH = '/termeni-si-conditii'
export const PRIVACY_PATH = '/politica-de-confidentialitate'
/** Secțiunea despre cookie-uri, din pagina de confidențialitate. */
export const COOKIES_ANCHOR = 'cookie-uri'

/** Linkurile din subsol. ANPC și SAL, nu platforma SOL a UE: aceea s-a închis în iulie 2025. */
export const LEGAL_LINKS = [
  { href: TERMS_PATH, label: 'Termeni și condiții' },
  { href: PRIVACY_PATH, label: 'Confidențialitate și cookie-uri' },
] as const

export const ANPC_URL = 'https://anpc.ro/'
export const ANPC_SAL_URL = 'https://anpc.ro/ce-este-sal/'
export const ANSPDCP_URL = 'https://www.dataprotection.ro/'

export const ANPC_LINKS = [
  { href: ANPC_URL, label: 'ANPC' },
  { href: ANPC_SAL_URL, label: 'ANPC – SAL' },
] as const

/** Ce statistici are site-ul: la fel ca în layout, pornesc doar cu ID în .env și doar după acord. */
export type TrackingTools = { googleAnalytics: boolean; clarity: boolean }

export const configuredTrackingTools = (): TrackingTools => ({
  googleAnalytics: Boolean(process.env.NEXT_PUBLIC_GA_ID?.trim()),
  clarity: Boolean(process.env.NEXT_PUBLIC_CLARITY_ID?.trim()),
})

/** Numele firmei pentru texte: cel din registru, dacă e completat. */
export const companyDisplayName = (settings: PublicSiteSettings): string =>
  settings.companyName?.trim() || 'Mateka Pro Distribution SRL'

export type CompanyFact = { label: string; value: string }

/** Datele firmei care sunt completate, cu eticheta lor („CIF”, „Reg. Com.”). */
export const companyFacts = (settings: PublicSiteSettings): CompanyFact[] =>
  [
    { label: 'Firma', value: settings.companyName },
    { label: 'CIF', value: settings.companyCif },
    { label: 'Reg. Com.', value: settings.companyRegCom },
    { label: 'Sediul social', value: settings.companyRegisteredAddress },
    { label: 'Capital social', value: settings.companyShareCapital },
  ].flatMap(({ label, value }) => (value?.trim() ? [{ label, value: value.trim() }] : []))

/**
 * Cine e operatorul, într-o frază: „MATEKA PRO DISTRIBUTION SRL, cu sediul social în …, cod fiscal …,
 * nr. de ordine în Registrul Comerțului …”. Doar ce e completat.
 */
export const companyIdentitySentence = (settings: PublicSiteSettings): string =>
  [
    companyDisplayName(settings),
    settings.companyRegisteredAddress?.trim() && `cu sediul social în ${settings.companyRegisteredAddress.trim()}`,
    settings.companyCif?.trim() && `cod fiscal ${settings.companyCif.trim()}`,
    settings.companyRegCom?.trim() && `nr. de ordine în Registrul Comerțului ${settings.companyRegCom.trim()}`,
    settings.companyShareCapital?.trim() && `capital social ${settings.companyShareCapital.trim()}`,
  ]
    .filter(Boolean)
    .join(', ')

/** Adresa la care se poate trimite o scrisoare: sediul social, altfel depozitul. */
export const postalAddress = (settings: PublicSiteSettings): string | null =>
  settings.companyRegisteredAddress?.trim() || settings.address?.trim() || null
