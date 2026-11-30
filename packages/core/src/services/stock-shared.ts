/**
 * Piese comune pentru serviciile de stoc: blocarea produselor, stocul de acum pe (produs, lungime),
 * verificarea rândurilor și eticheta unui rând („Dulap 5x15 · 4 m”). Fără verificări de drepturi:
 * le face serviciul care le cheamă.
 *
 * Regula de scriere (ca nimeni să nu citească un stoc pe care altcineva tocmai îl schimbă):
 * 1. se blochează rândurile produselor (`FOR UPDATE`), crescător după id, ca două scrieri cu aceleași
 *    produse în altă ordine să nu se aștepte una pe alta la nesfârșit;
 * 2. abia apoi, în altă instrucțiune, se citesc sumele (o instrucțiune care a așteptat lacătul vede
 *    rândurile de dinainte de așteptare; una nouă le vede pe toate).
 * Orice scriere în `stock_movements` trece pe aici, deci lacătul pe produs ține toată regula.
 */
import type { DbOrTx } from '@mateka/db'
import { productLengths, products, stockMovements } from '@mateka/db/schema'
import type { PriceUnit, ProductKind } from '@mateka/db/values'
import { asc, count, eq, inArray, sql } from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'

import { formatLength } from '../forms/products'
import { roundStock, stockUnit, wholeQuantityProblem } from '../forms/stock'
import { fail, type Failure } from './context'

export const STOCK_CHECK_LINES = 'Verifică rândurile marcate cu roșu și încearcă din nou.'
export const STOCK_PRODUCT_GONE = 'Produsul nu mai există. Scoate rândul.'

/** Ce trebuie știut despre un produs ca să-i scrii stocul. */
export type StockProduct = {
  id: number
  title: string
  kind: ProductKind
  priceUnit: PriceUnit | null
  archivedAt: Date | null
  thicknessCm: number | null
  widthCm: number | null
}

export type StockLength = { id: number; productId: number; lengthM: number; archivedAt: Date | null }

const productColumns = {
  id: products.id,
  title: products.title,
  kind: products.kind,
  priceUnit: products.priceUnit,
  archivedAt: products.archivedAt,
  thicknessCm: products.thicknessCm,
  widthCm: products.widthCm,
}

/**
 * Blochează produsele (crescător după id) până la sfârșitul tranzacției și le întoarce. Lipsesc din
 * rezultat cele care nu există. Un singur `SELECT … ORDER BY id FOR UPDATE`: rândurile se blochează în
 * ordinea în care ies.
 */
export const lockProducts = async (tx: DbOrTx, ids: number[]): Promise<Map<number, StockProduct>> => {
  const unique = [...new Set(ids)].sort((a, b) => a - b)
  if (unique.length === 0) return new Map()
  const rows = await tx
    .select(productColumns)
    .from(products)
    .where(inArray(products.id, unique))
    .orderBy(asc(products.id))
    .for('update')
  return new Map(rows.map((row) => [row.id, row]))
}

/** Toate lungimile produselor date, și cele scoase de la produs (pentru mișcările vechi). */
export const lengthsOfProducts = async (db: DbOrTx, productIds: number[]): Promise<Map<number, StockLength>> => {
  if (productIds.length === 0) return new Map()
  const rows = await db
    .select({
      id: productLengths.id,
      productId: productLengths.productId,
      lengthM: productLengths.lengthM,
      archivedAt: productLengths.archivedAt,
    })
    .from(productLengths)
    .where(inArray(productLengths.productId, [...new Set(productIds)]))
    .orderBy(asc(productLengths.lengthM))
  return new Map(rows.map((row) => [row.id, row]))
}

/** Cheia unui loc din stoc: (produs, lungime); fără lungime, 0. */
export const stockKey = (productId: number, lengthId: number | null): string => `${productId}:${lengthId ?? 0}`

export type StockLevel = {
  quantity: number
  /** Câte mișcări are (0 = stocul nu e știut deloc). */
  moves: number
  /** A fost numărat (un inventar care n-a fost anulat). */
  counted: boolean
}

const reversal = alias(stockMovements, 'reversal')

/** Stocul de acum pe (produs, lungime), pentru produsele date. Locurile fără mișcări lipsesc. */
export const stockLevels = async (db: DbOrTx, productIds: number[]): Promise<Map<string, StockLevel>> => {
  const result = new Map<string, StockLevel>()
  if (productIds.length === 0) return result
  const rows = await db
    .select({
      productId: stockMovements.productId,
      lengthId: stockMovements.productLengthId,
      // Suma unui `numeric` vine ca text.
      quantity: sql<string>`coalesce(sum(${stockMovements.quantity}), 0)`,
      moves: count(),
      counted: sql<boolean>`coalesce(bool_or(${stockMovements.kind} = 'inventar' and ${reversal.id} is null), false)`,
    })
    .from(stockMovements)
    // O mișcare are cel mult o anulare (index unic), deci legătura nu dublează nimic din sumă.
    .leftJoin(reversal, eq(reversal.reversesId, stockMovements.id))
    .where(inArray(stockMovements.productId, [...new Set(productIds)]))
    .groupBy(stockMovements.productId, stockMovements.productLengthId)
  for (const row of rows) {
    result.set(stockKey(row.productId, row.lengthId), {
      quantity: roundStock(Number(row.quantity)),
      moves: Number(row.moves),
      counted: Boolean(row.counted),
    })
  }
  return result
}

/** „Dulap 5x15 · 4 m” sau doar numele produsului. */
export const targetLabel = (product: { title: string }, length: { lengthM: number } | null | undefined): string =>
  length ? `${product.title} · ${formatLength(length.lengthM)}` : product.title

/** Un rând verificat: produsul, lungimea (la cherestea) și unitatea. */
export type CheckedTarget = {
  product: StockProduct
  length: StockLength | null
  unit: PriceUnit
  label: string
}

/**
 * Verifică rândurile (după ce produsele sunt blocate): produsul există; la cherestea lungimea e a lui;
 * la celelalte produse nu se alege lungime; în unitățile întregi (bucăți, saci, seturi, paleți) cantitatea
 * n-are zecimale. O lungime scoasă de la produs primește doar ce golește stocul rămas pe ea (ieșire,
 * inventar, anulare: `allowArchivedLength`), nu marfă nouă.
 * Întoarce mesajele pe câmp (`lines.<n>.<câmp>`) sau rândurile verificate.
 */
export const checkTargets = (
  lines: { productId: number; lengthId: number | null; quantity: number }[],
  locked: Map<number, StockProduct>,
  lengths: Map<number, StockLength>,
  options: { quantityField: string; allowArchivedLength?: boolean },
): { ok: true; targets: CheckedTarget[] } | { ok: false; failure: Failure } => {
  const problems: Record<string, string> = {}
  const targets: CheckedTarget[] = []
  lines.forEach((line, index) => {
    const at = (field: string) => `lines.${index}.${field}`
    const product = locked.get(line.productId)
    if (!product) {
      problems[at('productId')] = STOCK_PRODUCT_GONE
      return
    }
    let length: StockLength | null = null
    if (product.kind === 'lumber') {
      if (line.lengthId === null) {
        problems[at('lengthId')] = 'Alege lungimea.'
        return
      }
      length = lengths.get(line.lengthId) ?? null
      if (!length || length.productId !== product.id) {
        problems[at('lengthId')] = 'Lungimea aleasă nu mai e la produs. Alege din nou.'
        return
      }
      if (length.archivedAt && !options.allowArchivedLength) {
        problems[at('lengthId')] =
          `Lungimea de ${formatLength(length.lengthM)} a fost scoasă de la produs. Pune-o înapoi la produs (Produse) ca să primești marfă pe ea.`
        return
      }
    } else if (line.lengthId !== null) {
      problems[at('lengthId')] = 'Produsul nu se ține pe lungimi. Scoate lungimea.'
      return
    }
    const unit = stockUnit(product)
    const whole = wholeQuantityProblem(line.quantity, unit, product.kind === 'lumber')
    if (whole) {
      problems[at(options.quantityField)] = whole
      return
    }
    targets.push({ product, length, unit, label: targetLabel(product, length) })
  })
  if (Object.keys(problems).length > 0) return { ok: false, failure: fail('invalid', STOCK_CHECK_LINES, problems) }
  return { ok: true, targets }
}

/** Volumul unor bucăți de cherestea, în m³ (null fără dimensiuni). */
export const piecesVolumeM3 = (
  product: { thicknessCm: number | null; widthCm: number | null },
  lengthM: number,
  pieces: number,
): number | null =>
  product.thicknessCm && product.widthCm
    ? Math.round((product.thicknessCm / 100) * (product.widthCm / 100) * lengthM * pieces * 1_000_000) / 1_000_000
    : null
