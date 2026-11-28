'use client'

import { useSyncExternalStore } from 'react'

/**
 * Produsele (în afară de cherestea) adăugate în cererea de ofertă, ținute în browser.
 * Titlul și imaginea sunt doar pentru afișare: serverul caută produsele după id și
 * salvează în cerere datele lui, nu pe acestea.
 */
export type QuoteListItem = {
  productId: number
  quantity: number
  title: string
  slug: string
  imageUrl?: string | null
}

const STORAGE_KEY = 'mateka:cerere-oferta'
const CHANGE_EVENT = 'mateka:cerere-oferta-change'
const EMPTY: QuoteListItem[] = []

let cachedRaw: string | null = null
let cachedItems: QuoteListItem[] = EMPTY

const isItem = (value: unknown): value is QuoteListItem => {
  const item = value as QuoteListItem
  return Boolean(item) && Number.isInteger(item.productId) && Number.isInteger(item.quantity) && item.quantity > 0
}

const readRaw = (): string | null => {
  try {
    return window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return null // stocare blocată (mod privat, setări)
  }
}

const getSnapshot = (): QuoteListItem[] => {
  const raw = readRaw()
  if (raw === cachedRaw) return cachedItems
  cachedRaw = raw
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : []
    cachedItems = Array.isArray(parsed) ? parsed.filter(isItem) : EMPTY
  } catch {
    cachedItems = EMPTY
  }
  return cachedItems
}

const getServerSnapshot = (): QuoteListItem[] => EMPTY

const subscribe = (onChange: () => void) => {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(CHANGE_EVENT, onChange)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(CHANGE_EVENT, onChange)
  }
}

const write = (items: QuoteListItem[]) => {
  try {
    if (items.length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    else window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // fără stocare, lista nu se păstrează; cererea se poate trimite oricum din pagina de ofertă
  }
  window.dispatchEvent(new Event(CHANGE_EVENT))
}

export const useQuoteList = (): QuoteListItem[] => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

export const addToQuoteList = (item: QuoteListItem) => {
  const items = getSnapshot()
  const existing = items.find((current) => current.productId === item.productId)
  write(
    existing
      ? items.map((current) =>
          current.productId === item.productId ? { ...current, ...item, quantity: current.quantity + item.quantity } : current,
        )
      : [...items, item],
  )
}

export const setQuoteListQuantity = (productId: number, quantity: number) =>
  write(getSnapshot().map((item) => (item.productId === productId ? { ...item, quantity: Math.max(1, quantity) } : item)))

export const removeFromQuoteList = (productId: number) =>
  write(getSnapshot().filter((item) => item.productId !== productId))

export const clearQuoteList = () => write([])
