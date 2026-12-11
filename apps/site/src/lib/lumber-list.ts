'use client'

import { createLocalListStore } from './local-list-store'

/**
 * Lista de cherestea a clientului (dimensiune, lungime, bucăți), ținută în browser: o face pe pagina
 * Cherestea, o vede în antet și o găsește completată în cererea de ofertă. Serverul nu primește nimic de
 * aici până la trimiterea cererii, când caută din nou produsele și lungimile după id.
 */
export type LumberListLine = {
  productId: number
  lengthM: number
  quantity: number
}

/** Ca în formularul de ofertă: mai mult de atât e aproape sigur o greșeală de tastare. */
export const MAX_LUMBER_PIECES = 10_000

const isLine = (value: unknown): value is LumberListLine => {
  const line = value as LumberListLine
  return (
    Boolean(line) &&
    Number.isInteger(line.productId) &&
    typeof line.lengthM === 'number' &&
    line.lengthM > 0 &&
    Number.isInteger(line.quantity) &&
    line.quantity > 0
  )
}

const store = createLocalListStore<LumberListLine>('mateka:lista-cherestea', isLine)

const sameLine = (line: LumberListLine, productId: number, lengthM: number) =>
  line.productId === productId && line.lengthM === lengthM

const clamp = (quantity: number) => Math.min(MAX_LUMBER_PIECES, Math.max(0, Math.trunc(quantity)))

export const useLumberList = store.useItems

/** Câte bucăți are rândul; 0 îl scoate din listă. Un rând nou se adaugă la sfârșit. */
export const setLumberQuantity = (productId: number, lengthM: number, quantity: number) => {
  const lines = store.getSnapshot()
  const next = clamp(quantity)
  if (next === 0) return store.write(lines.filter((line) => !sameLine(line, productId, lengthM)))
  const exists = lines.some((line) => sameLine(line, productId, lengthM))
  store.write(
    exists
      ? lines.map((line) => (sameLine(line, productId, lengthM) ? { ...line, quantity: next } : line))
      : [...lines, { productId, lengthM, quantity: next }],
  )
}

/** Înlocuiește toată lista (din formularul de ofertă); aceeași dimensiune și lungime pe două rânduri se adună. */
export const replaceLumberList = (lines: LumberListLine[]) => {
  const merged: LumberListLine[] = []
  for (const line of lines) {
    const quantity = clamp(line.quantity)
    if (quantity === 0) continue
    const existing = merged.find((current) => sameLine(current, line.productId, line.lengthM))
    if (existing) existing.quantity = clamp(existing.quantity + quantity)
    else merged.push({ productId: line.productId, lengthM: line.lengthM, quantity })
  }
  store.write(merged)
}

export const clearLumberList = () => store.write([])
