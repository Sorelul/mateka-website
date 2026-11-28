import 'server-only'

import { createHmac } from 'node:crypto'
import { BlockList, isIP } from 'node:net'

import { headers } from 'next/headers'
import type { Payload } from 'payload'

/**
 * Limitele formularului de cerere de ofertă, ca să nu poată fi folosit pentru spam:
 * - de pe același IP, cel mult `perIpPerHour` cereri pe oră și `perIpPerDay` pe zi; peste, formularul
 *   arată o eroare (și nu pleacă nici emailul către depozit, care consumă tot din cota Resend);
 * - confirmarea pe email către client pleacă de cel mult `confirmationsPerAddressPerDay` ori pe zi
 *   la aceeași adresă și, în total, de cel mult `confirmationsPerHour` ori pe oră și
 *   `confirmationsPerDay` ori pe zi. Peste ele, cererea se salvează și depozitul e anunțat; doar
 *   confirmarea nu mai pleacă. Planul gratuit Resend are 100 de emailuri pe zi (fiecare destinatar
 *   se numără separat), iar restul rămâne pentru notificările către depozit.
 */
export const QUOTE_LIMITS = {
  perIpPerHour: 10,
  perIpPerDay: 20,
  confirmationsPerAddressPerDay: 2,
  confirmationsPerHour: 10,
  confirmationsPerDay: 30,
} as const

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

const since = (milliseconds: number): string => new Date(Date.now() - milliseconds).toISOString()

/** Adrese din rețeaua locală: dacă le vedem în producție, proxy-ul nu ne dă IP-ul real al clientului. */
const internalAddresses = new BlockList()
internalAddresses.addSubnet('127.0.0.0', 8)
internalAddresses.addSubnet('10.0.0.0', 8)
internalAddresses.addSubnet('172.16.0.0', 12)
internalAddresses.addSubnet('192.168.0.0', 16)
internalAddresses.addAddress('::1', 'ipv6')
internalAddresses.addSubnet('fc00::', 7, 'ipv6')

let warnedAboutIp = false

/**
 * IP-ul clientului, din header-ul ales în `CLIENT_IP_HEADER` (implicit `x-forwarded-for`).
 * `X-Forwarded-For` e o listă la care fiecare proxy adaugă, la final, adresa de la care a primit
 * cererea. Pe Plesk, nginx-ul din față adaugă IP-ul real al clientului, deci luăm ultima valoare,
 * nu prima, pe care o poate scrie oricine. Fără proxy, Next completează singur header-ul cu adresa
 * conexiunii. Alt header, de exemplu `cf-connecting-ip` în spatele Cloudflare, se citește întreg.
 */
const clientIp = async (): Promise<string | null> => {
  const headerName = (process.env.CLIENT_IP_HEADER || 'x-forwarded-for').trim().toLowerCase()
  const value = (await headers()).get(headerName) || ''
  const candidate = headerName === 'x-forwarded-for' ? value.split(',').at(-1) : value
  const ip = candidate?.trim().replace(/^::ffff:(?=\d+\.)/, '')
  return ip && isIP(ip) ? ip : null
}

/**
 * Amprenta IP-ului care trimite cererea (HMAC cu PAYLOAD_SECRET, nu IP-ul în clar). Se salvează pe
 * cerere ca să putem număra cererile recente. Întoarce null, deci fără limită pe IP, când nu știm
 * IP-ul real. Asta include producția cu o adresă internă: dacă toți clienții ar părea că vin de la
 * 127.0.0.1, limita i-ar bloca pe toți. În cazul ăsta scrie un avertisment în log.
 */
export const requestIpHash = async (payload: Payload): Promise<string | null> => {
  const ip = await clientIp()
  const isProduction = process.env.NODE_ENV === 'production'
  const isInternal = ip !== null && internalAddresses.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')

  if (!ip || (isProduction && isInternal)) {
    if (isProduction && !warnedAboutIp) {
      warnedAboutIp = true
      payload.logger.warn(
        `Cererile de ofertă nu au limită pe IP: IP-ul clientului apare ca „${ip ?? 'necunoscut'}”. Verifică ce header trimite proxy-ul și setează CLIENT_IP_HEADER.`,
      )
    }
    return null
  }

  return createHmac('sha256', process.env.PAYLOAD_SECRET || 'mateka').update(ip).digest('hex').slice(0, 16)
}

/** True dacă de pe acest IP au venit deja `perIpPerHour` cereri în ultima oră sau `perIpPerDay` în ultima zi. */
export const tooManyRequestsFromIp = async (payload: Payload, ipHash: string): Promise<boolean> => {
  const fromIpSince = (milliseconds: number) =>
    payload.count({
      collection: 'quote-requests',
      where: { and: [{ 'source.ipHash': { equals: ipHash } }, { createdAt: { greater_than: since(milliseconds) } }] },
    })
  const [lastHour, lastDay] = await Promise.all([fromIpSince(HOUR_MS), fromIpSince(DAY_MS)])
  return lastHour.totalDocs >= QUOTE_LIMITS.perIpPerHour || lastDay.totalDocs >= QUOTE_LIMITS.perIpPerDay
}

/** Verifică limitele de confirmări. Cererea curentă e deja salvată, deci intră și ea în numărătoare. */
export const clientConfirmationAllowed = async (payload: Payload, email: string): Promise<boolean> => {
  const withEmailSince = (milliseconds: number) =>
    payload.count({
      collection: 'quote-requests',
      where: { and: [{ email: { exists: true } }, { createdAt: { greater_than: since(milliseconds) } }] },
    })
  const [toThisAddress, lastHour, lastDay] = await Promise.all([
    payload.count({
      collection: 'quote-requests',
      where: { and: [{ email: { equals: email } }, { createdAt: { greater_than: since(DAY_MS) } }] },
    }),
    withEmailSince(HOUR_MS),
    withEmailSince(DAY_MS),
  ])
  return (
    toThisAddress.totalDocs <= QUOTE_LIMITS.confirmationsPerAddressPerDay &&
    lastHour.totalDocs <= QUOTE_LIMITS.confirmationsPerHour &&
    lastDay.totalDocs <= QUOTE_LIMITS.confirmationsPerDay
  )
}
