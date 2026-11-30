/**
 * „De făcut azi” pe Acasă, partea de stoc: ce a scăzut sub stocul minim (de comandat). O leagă
 * coordonatorul în pagina Acasă (ARHITECTURA.md, „Etapa 4, valul 4”).
 *
 * Întoarce `null` când colegul nu are „Vede” la Stoc (pagina nu arată partea asta). Altfel câte locuri
 * (produs, lungime) sunt sub minim și primele câteva, cu link la produs.
 *
 * Aceeași regulă ca în listă („Doar ce trebuie comandat”): un minim contează doar la un produs în vânzare,
 * pe o lungime nescoasă de la produs, cu felul potrivit (cherestea = pe lungime) și cu mișcări (un loc fără
 * nicio mișcare e „nenumărat”, nu „sub minim”).
 */
import { productLengths, products, stockMinimums } from '@mateka/db/schema'
import type { PriceUnit } from '@mateka/db/values'
import { and, asc, eq, isNull, or, sql } from 'drizzle-orm'

import { formatLength } from '../forms/products'
import { formatStockQuantity, roundStock, stockUnit } from '../forms/stock'
import { can, isActive } from '../permissions'
import type { ServiceContext } from './context'

export type StockTodoItem = {
  productId: number
  /** „Dulap 5x15 · 4 m” sau numele produsului. */
  label: string
  quantity: number
  minimum: number
  unit: PriceUnit
  /** „3 buc. din minim 20 buc.” */
  text: string
  href: string
}

export type StockTodo = {
  /** Câte locuri (produs, lungime) sunt sub minim. */
  count: number
  /** Primele câteva, în ordinea numelui. */
  items: StockTodoItem[]
  /** Lista completă: stocul, filtrat pe „Doar ce trebuie comandat”. */
  href: string
}

export const STOCK_TODO_ITEMS = 5

export const stockTodo = async (ctx: ServiceContext): Promise<StockTodo | null> => {
  if (!ctx.actor || !isActive(ctx.actor) || !can(ctx.actor, 'stoc', 'read')) return null

  const stockSum = sql<string | null>`(select sum(sm.quantity) from stock_movements sm
    where sm.product_id = ${stockMinimums.productId}
      and sm.product_length_id is not distinct from ${stockMinimums.productLengthId})`
  const rows = await ctx.db
    .select({
      productId: products.id,
      title: products.title,
      kind: products.kind,
      priceUnit: products.priceUnit,
      lengthM: productLengths.lengthM,
      minimum: stockMinimums.minQuantity,
      quantity: stockSum,
    })
    .from(stockMinimums)
    .innerJoin(products, eq(products.id, stockMinimums.productId))
    .leftJoin(productLengths, eq(productLengths.id, stockMinimums.productLengthId))
    .where(
      and(
        isNull(products.archivedAt),
        sql`(${products.kind} = 'lumber') = (${stockMinimums.productLengthId} is not null)`,
        or(isNull(stockMinimums.productLengthId), isNull(productLengths.archivedAt)),
        sql`${stockSum} < ${stockMinimums.minQuantity}`,
      ),
    )
    .orderBy(asc(sql`lower(${products.title})`), asc(products.id), asc(productLengths.lengthM))

  return {
    count: rows.length,
    items: rows.slice(0, STOCK_TODO_ITEMS).map((row) => {
      const unit = stockUnit(row)
      const quantity = roundStock(Number(row.quantity ?? 0))
      return {
        productId: row.productId,
        label: row.lengthM === null ? row.title : `${row.title} · ${formatLength(row.lengthM)}`,
        quantity,
        minimum: row.minimum,
        unit,
        text: `${formatStockQuantity(quantity, unit)} din minim ${formatStockQuantity(row.minimum, unit)}`,
        href: `/stoc/${row.productId}`,
      }
    }),
    href: '/stoc?arata=comandat',
  }
}
