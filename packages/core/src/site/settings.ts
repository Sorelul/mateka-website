/**
 * „Date de pe site” pentru site-ul public: doar ce apare în pagini (contact, program, texte, datele
 * firmei din subsol și din paginile legale). Fără câmpurile interne: cine primește cererile
 * (`quoteNotificationEmails`), confirmarea pentru client (`sendClientConfirmation`), cine a schimbat și
 * versiunea. Câmpurile goale devin null, iar fără rândul 1 (bază nouă, încă necompletată) totul e gol.
 * Doar pe server.
 */
import type { DbOrTx } from '@mateka/db'
import { siteSettings } from '@mateka/db/schema'
import type { SitePhone } from '@mateka/db/values'
import { eq } from 'drizzle-orm'

export type PublicSiteSettings = {
  address: string | null
  phones: SitePhone[]
  whatsapp: string | null
  email: string | null
  /** Câte un rând: „Luni–Vineri 08–17”. Primul apare în antet. */
  openingHours: string[]
  mapsUrl: string | null
  wazeUrl: string | null
  facebookUrl: string | null
  instagramUrl: string | null
  responseTime: string | null
  onOrderLeadTime: string | null
  deliveryInfo: string | null
  /** Numele din registru: „MATEKA PRO DISTRIBUTION SRL”. */
  companyName: string | null
  /** Codul fiscal: „RO33266263”. */
  companyCif: string | null
  /** Registrul Comerțului: „J2014000218361”. */
  companyRegCom: string | null
  /** Sediul social; poate fi altul decât `address` (depozitul). */
  companyRegisteredAddress: string | null
  /** Capitalul social: „200 lei”. */
  companyShareCapital: string | null
}

export const EMPTY_PUBLIC_SETTINGS: PublicSiteSettings = {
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

const blank = (value: string | null | undefined): string | null => (value && value.trim() ? value : null)

export const getPublicSiteSettings = async (db: DbOrTx): Promise<PublicSiteSettings> => {
  // Doar coloanele publice: cele interne nu se citesc deloc.
  const [row] = await db
    .select({
      address: siteSettings.address,
      phones: siteSettings.phones,
      whatsapp: siteSettings.whatsapp,
      email: siteSettings.email,
      openingHours: siteSettings.openingHours,
      mapsUrl: siteSettings.mapsUrl,
      wazeUrl: siteSettings.wazeUrl,
      facebookUrl: siteSettings.facebookUrl,
      instagramUrl: siteSettings.instagramUrl,
      responseTime: siteSettings.responseTime,
      onOrderLeadTime: siteSettings.onOrderLeadTime,
      deliveryInfo: siteSettings.deliveryInfo,
      companyName: siteSettings.companyName,
      companyCif: siteSettings.companyCif,
      companyRegCom: siteSettings.companyRegCom,
      companyRegisteredAddress: siteSettings.companyRegisteredAddress,
      companyShareCapital: siteSettings.companyShareCapital,
    })
    .from(siteSettings)
    .where(eq(siteSettings.id, 1))
  if (!row) return EMPTY_PUBLIC_SETTINGS
  return {
    address: blank(row.address),
    phones: (row.phones ?? [])
      .filter((phone) => phone && typeof phone.number === 'string' && phone.number.trim())
      .map((phone) => (blank(phone.label) ? { number: phone.number, label: phone.label } : { number: phone.number })),
    whatsapp: blank(row.whatsapp),
    email: blank(row.email),
    openingHours: (row.openingHours ?? []).filter((line) => typeof line === 'string' && line.trim()),
    mapsUrl: blank(row.mapsUrl),
    wazeUrl: blank(row.wazeUrl),
    facebookUrl: blank(row.facebookUrl),
    instagramUrl: blank(row.instagramUrl),
    responseTime: blank(row.responseTime),
    onOrderLeadTime: blank(row.onOrderLeadTime),
    deliveryInfo: blank(row.deliveryInfo),
    companyName: blank(row.companyName),
    companyCif: blank(row.companyCif),
    companyRegCom: blank(row.companyRegCom),
    companyRegisteredAddress: blank(row.companyRegisteredAddress),
    companyShareCapital: blank(row.companyShareCapital),
  }
}
