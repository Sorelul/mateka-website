import 'server-only'

import { createHmac, randomBytes } from 'node:crypto'
import { BlockList, isIP } from 'node:net'

import { headers } from 'next/headers'

/**
 * Amprenta IP-ului care trimite cererea de ofertă, pentru limita de cereri pe IP (o aplică serviciul
 * cererilor, `submitSiteQuote` din @mateka/core). Aceeași regulă pentru IP ca înainte (când stătea în
 * src/lib/quote-limits.ts, cu Payload), dar cheia e QUOTE_IP_SECRET, nu PAYLOAD_SECRET.
 * IP-ul în clar nu se salvează.
 */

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
 * Fără QUOTE_IP_SECRET, o cheie aleatoare, aceeași cât trăiește procesul: limita pe IP merge mai departe
 * (ferestrele sunt de o oră și o zi), dar amprentele nu se mai potrivesc după o repornire.
 */
const processSecret = randomBytes(32).toString('hex')

const ipSecret = (): string => {
  const secret = process.env.QUOTE_IP_SECRET
  if (secret) return secret
  // În producție la fiecare cerere, ca lipsa să nu treacă neobservată; local, nu deranjează.
  if (process.env.NODE_ENV === 'production') {
    console.error('[cerere-oferta] Lipsește QUOTE_IP_SECRET: amprenta IP-ului folosește o cheie a procesului, pierdută la repornire.')
  }
  return processSecret
}

/**
 * IP-ul clientului, din header-ul ales în `CLIENT_IP_HEADER` (implicit `x-forwarded-for`).
 * `X-Forwarded-For` e o listă la care fiecare proxy adaugă, la final, adresa de la care a primit
 * cererea. Pe Plesk, nginx-ul din față adaugă IP-ul real al clientului, deci luăm ultima valoare,
 * nu prima, pe care o poate scrie oricine. Fără proxy, Next completează singur header-ul cu adresa
 * conexiunii. Alt header, de exemplu `cf-connecting-ip` în spatele Cloudflare, se citește întreg.
 */
export const clientIp = async (): Promise<string | null> => {
  const headerName = (process.env.CLIENT_IP_HEADER || 'x-forwarded-for').trim().toLowerCase()
  const value = (await headers()).get(headerName) || ''
  const candidate = headerName === 'x-forwarded-for' ? value.split(',').at(-1) : value
  const ip = candidate?.trim().replace(/^::ffff:(?=\d+\.)/, '')
  return ip && isIP(ip) ? ip : null
}

/** HMAC-SHA256 al IP-ului cu cheia dată, primele 16 caractere hex (ca până acum). */
export const ipFingerprint = (ip: string, secret: string): string =>
  createHmac('sha256', secret).update(ip).digest('hex').slice(0, 16)

/**
 * Amprenta IP-ului cererii (HMAC cu QUOTE_IP_SECRET). Null, deci fără limită pe IP, doar când nu știm
 * IP-ul real (inclusiv o adresă internă în producție: altfel limita i-ar bloca pe toți clienții deodată);
 * atunci scrie o dată un avertisment în log.
 */
export const requestIpHash = async (): Promise<string | null> => {
  const secret = ipSecret()
  const ip = await clientIp()
  const isProduction = process.env.NODE_ENV === 'production'
  const isInternal = ip !== null && internalAddresses.check(ip, isIP(ip) === 6 ? 'ipv6' : 'ipv4')
  if (!ip || (isProduction && isInternal)) {
    if (isProduction && !warnedAboutIp) {
      warnedAboutIp = true
      console.warn(
        `[cerere-oferta] Cererile de ofertă nu au limită pe IP: IP-ul clientului apare ca „${ip ?? 'necunoscut'}”. Verifică ce header trimite proxy-ul și setează CLIENT_IP_HEADER.`,
      )
    }
    return null
  }
  return ipFingerprint(ip, secret)
}
