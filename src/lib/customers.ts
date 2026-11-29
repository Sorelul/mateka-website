/**
 * Clienții: cum recunoaștem că o cerere nouă vine de la cineva care a mai cerut.
 *
 * - Telefonul e cheia principală: același număr (0722…, +40 722…, 0040722…) = același client.
 * - Doar emailul identic leagă tot, dar cererea se marchează „de verificat”: oamenii își împart
 *   adrese (familie, birou), iar o legătură greșită pune notele și fișierele cuiva la altcineva.
 * - Nu folosim IP-ul (pe rețelele mobile mulți oameni au același IP) și nici numele (greșeli, omonime).
 * - Fără nicio potrivire, clientul se creează din cerere.
 *
 * Modul fără `server-only`: îl folosesc hook-urile colecțiilor și scripturile.
 */
import type { PayloadRequest } from 'payload'

import type { Customer } from '@/payload-types'

import { toE164 } from './contact'

/** „0722 523 308” → „+40722523308”; null pentru ce nu arată a număr de telefon. */
export const phoneKey = (phone: string | null | undefined): string | null => {
  const digits = (phone ?? '').replace(/\D/g, '')
  return digits.length >= 9 && digits.length <= 15 ? toE164(phone ?? '') : null
}

export const emailKey = (email: string | null | undefined): string | null => {
  const value = (email ?? '').trim().toLowerCase()
  return value.includes('@') ? value : null
}

export type CustomerLink = {
  customerId: number
  /** De ce trebuie verificată legătura de un om; null = sigură (același telefon). */
  review: string | null
}

type Contact = { name: string; phone: string; email?: string | null; address?: string | null }

/** În interogările de aici nu calculăm statisticile clientului (vezi hook-ul afterRead din colecție). */
const context = { skipCustomerStats: true }

const findBy = async (req: PayloadRequest, path: 'phones.normalized' | 'emails.normalized', key: string) =>
  (
    await req.payload.find({
      collection: 'customers',
      where: { [path]: { equals: key } },
      depth: 0,
      limit: 2,
      req,
      context,
      overrideAccess: true,
    })
  ).docs

const withPhone = (customer: Customer, phone: string) => [
  ...(customer.phones ?? []).map(({ id, number }) => ({ id, number })),
  { number: phone },
]

const withEmail = (customer: Customer, email: string) => [
  ...(customer.emails ?? []).map(({ id, email: existing }) => ({ id, email: existing })),
  { email },
]

/**
 * Găsește clientul unei cereri sau îl creează. Completează la client telefonul sau emailul nou
 * (ex.: același telefon, email nou), doar dacă nu aparțin deja altcuiva.
 */
export const linkCustomer = async (req: PayloadRequest, contact: Contact): Promise<CustomerLink | null> => {
  const phone = phoneKey(contact.phone)
  const email = emailKey(contact.email)
  if (!phone && !email) return null

  const [byPhone, byEmail] = await Promise.all([
    phone ? findBy(req, 'phones.normalized', phone) : Promise.resolve([]),
    email ? findBy(req, 'emails.normalized', email) : Promise.resolve([]),
  ])
  const phoneMatch = byPhone[0]
  const emailMatch = byEmail[0]

  if (phoneMatch) {
    let review: string | null = null
    if (byPhone.length > 1) review = 'Telefonul apare la mai mulți clienți: verifică la care aparține cererea.'
    else if (emailMatch && emailMatch.id !== phoneMatch.id) {
      review = `Telefonul e al lui ${phoneMatch.name}, dar emailul e al lui ${emailMatch.name}: verifică dacă e același client.`
    }
    if (email && !emailMatch) {
      await req.payload.update({
        collection: 'customers',
        id: phoneMatch.id,
        data: { emails: withEmail(phoneMatch, contact.email!.trim()) },
        req,
        context,
        overrideAccess: true,
      })
    }
    return { customerId: phoneMatch.id, review }
  }

  if (emailMatch) {
    if (phone) {
      await req.payload.update({
        collection: 'customers',
        id: emailMatch.id,
        data: { phones: withPhone(emailMatch, contact.phone.trim()) },
        req,
        context,
        overrideAccess: true,
      })
    }
    return {
      customerId: emailMatch.id,
      review:
        byEmail.length > 1
          ? 'Emailul apare la mai mulți clienți: verifică la care aparține cererea.'
          : 'Legată doar după email (telefon nou): verifică dacă e același client.',
    }
  }

  const created = await req.payload.create({
    collection: 'customers',
    data: {
      name: contact.name.trim() || 'Client fără nume',
      kind: 'person',
      phones: phone ? [{ number: contact.phone.trim() }] : [],
      emails: email ? [{ email: contact.email!.trim() }] : [],
      address: contact.address?.trim() || undefined,
      source: 'site',
    },
    req,
    context,
    overrideAccess: true,
  })
  return { customerId: created.id, review: null }
}

/** „prima cerere”, „a 2-a cerere”, „a 14-a cerere”. */
export const requestOrdinal = (position: number): string =>
  position <= 1 ? 'prima cerere' : `a ${position}-a cerere`
