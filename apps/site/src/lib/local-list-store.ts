'use client'

import { useSyncExternalStore } from 'react'

/**
 * O listă ținută în browser (localStorage), citită cu useSyncExternalStore: pe server și la hidratare e
 * goală, apoi apare conținutul salvat. Fiecare listă are cache-ul ei (textul citit, lista parsată, lista
 * goală), ca `getSnapshot` să întoarcă aceeași referință cât timp nu s-a schimbat nimic.
 */
export const createLocalListStore = <T>(storageKey: string, isItem: (value: unknown) => value is T) => {
  const changeEvent = `${storageKey}-change`
  const empty: T[] = []
  let cachedRaw: string | null = null
  let cachedItems: T[] = empty

  const readRaw = (): string | null => {
    try {
      return window.localStorage.getItem(storageKey)
    } catch {
      return null // stocare blocată (mod privat, setări)
    }
  }

  const getSnapshot = (): T[] => {
    const raw = readRaw()
    if (raw === cachedRaw) return cachedItems
    cachedRaw = raw
    try {
      const parsed: unknown = raw ? JSON.parse(raw) : []
      cachedItems = Array.isArray(parsed) ? parsed.filter(isItem) : empty
    } catch {
      cachedItems = empty
    }
    return cachedItems
  }

  const getServerSnapshot = (): T[] => empty

  const subscribe = (onChange: () => void) => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey) onChange()
    }
    window.addEventListener('storage', onStorage)
    window.addEventListener(changeEvent, onChange)
    return () => {
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(changeEvent, onChange)
    }
  }

  const write = (items: T[]) => {
    try {
      if (items.length) window.localStorage.setItem(storageKey, JSON.stringify(items))
      else window.localStorage.removeItem(storageKey)
    } catch {
      // fără stocare, lista nu se păstrează; cererea se poate trimite oricum din pagina de ofertă
    }
    window.dispatchEvent(new Event(changeEvent))
  }

  const useItems = (): T[] => useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  return { useItems, getSnapshot, write }
}
