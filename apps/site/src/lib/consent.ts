'use client'

import { useSyncExternalStore } from 'react'

/**
 * Acordul vizitatorului pentru statistici (GA4, Clarity), ținut în browser. Fără acord, scripturile
 * de statistici nu se încarcă deloc. Dacă schimbăm ce colectăm, creștem VERSION și întrebăm din nou.
 */
export type ConsentChoice = 'granted' | 'denied'

const STORAGE_KEY = 'mateka:consimtamant'
const VERSION = 1
const CHANGE_EVENT = 'mateka:consimtamant-schimbat'
const OPEN_EVENT = 'mateka:consimtamant-deschide'

/** Cookie-urile puse de GA4 și Clarity: le ștergem când cineva își retrage acordul. */
const TRACKING_COOKIES = /^(_ga|_gid|_gat|_clck|_clsk|CLID|ANONCHK|MR|MUID|SM)/

export const readConsent = (): ConsentChoice | null => {
  try {
    const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as {
      analytics?: unknown
      version?: unknown
    } | null
    if (stored?.version !== VERSION) return null
    return stored.analytics === 'granted' || stored.analytics === 'denied' ? stored.analytics : null
  } catch {
    return null
  }
}

const clearTrackingCookies = () => {
  const hosts = [window.location.hostname, `.${window.location.hostname.replace(/^www\./, '')}`]
  for (const cookie of document.cookie.split(';')) {
    const name = cookie.split('=')[0]?.trim()
    if (!name || !TRACKING_COOKIES.test(name)) continue
    for (const domain of hosts) document.cookie = `${name}=; Max-Age=0; path=/; domain=${domain}`
    document.cookie = `${name}=; Max-Age=0; path=/`
  }
}

export const saveConsent = (choice: ConsentChoice): void => {
  const previous = readConsent()
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ analytics: choice, version: VERSION, at: new Date().toISOString() }))
  } catch {
    // Fără localStorage, alegerea ține doar până la reîncărcare.
  }
  if (previous === 'granted' && choice === 'denied') {
    // Scripturile deja încărcate nu se pot descărca: ștergem cookie-urile și reîncărcăm pagina fără ele.
    clearTrackingCookies()
    window.location.reload()
    return
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

/** Redeschide bannerul (din linkul „Setări cookie-uri” din subsol). */
export const openConsentSettings = (): void => {
  window.dispatchEvent(new Event(OPEN_EVENT))
}

export const onConsentSettingsOpen = (listener: () => void): (() => void) => {
  window.addEventListener(OPEN_EVENT, listener)
  return () => window.removeEventListener(OPEN_EVENT, listener)
}

const subscribe = (onChange: () => void) => {
  window.addEventListener(CHANGE_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** „unknown” pe server: nu știm încă alegerea, deci nu randăm nici bannerul, nici scripturile. */
export const useConsent = (): ConsentChoice | null | 'unknown' =>
  useSyncExternalStore(subscribe, readConsent, () => 'unknown' as const)
