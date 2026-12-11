'use client'

import { createLocalListStore } from './local-list-store'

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

const isItem = (value: unknown): value is QuoteListItem => {
  const item = value as QuoteListItem
  return Boolean(item) && Number.isInteger(item.productId) && Number.isInteger(item.quantity) && item.quantity > 0
}

const store = createLocalListStore<QuoteListItem>('mateka:cerere-oferta', isItem)

export const useQuoteList = store.useItems

export const addToQuoteList = (item: QuoteListItem) => {
  const items = store.getSnapshot()
  const existing = items.find((current) => current.productId === item.productId)
  store.write(
    existing
      ? items.map((current) =>
          current.productId === item.productId ? { ...current, ...item, quantity: current.quantity + item.quantity } : current,
        )
      : [...items, item],
  )
}

export const setQuoteListQuantity = (productId: number, quantity: number) =>
  store.write(store.getSnapshot().map((item) => (item.productId === productId ? { ...item, quantity: Math.max(1, quantity) } : item)))

export const removeFromQuoteList = (productId: number) =>
  store.write(store.getSnapshot().filter((item) => item.productId !== productId))

export const clearQuoteList = () => store.write([])
