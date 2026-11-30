'use server'

/**
 * Învelișuri subțiri peste serviciile stocului din @mateka/core: colegul recitit acum din bază intră în
 * context, iar serviciul verifică drepturile și răspunde cu { ok, data } sau { ok: false, error }.
 * După o scriere se reface tot adminul (`revalidatePath('/', 'layout')`), ca și „De făcut azi” de pe
 * Acasă să fie la zi.
 */
import { searchStockProducts } from '@mateka/core/services/stock'
import { requestLinesForStock, searchRequestsForStock } from '@mateka/core/services/stock-requests'
import {
  countStock,
  issueStock,
  receiveStock,
  reverseStockMovement,
  setStockMinimum,
} from '@mateka/core/services/stock-write'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

const refreshed = <T extends { ok: boolean }>(result: T): T => {
  if (result.ok) revalidatePath('/', 'layout')
  return result
}

export async function receiveStockAction(input: unknown) {
  return refreshed(await receiveStock(await serviceContext(), input))
}

export async function issueStockAction(input: unknown) {
  return refreshed(await issueStock(await serviceContext(), input))
}

export async function countStockAction(input: unknown) {
  return refreshed(await countStock(await serviceContext(), input))
}

export async function reverseMovementAction(input: unknown) {
  return refreshed(await reverseStockMovement(await serviceContext(), input))
}

export async function setMinimumAction(input: unknown) {
  return refreshed(await setStockMinimum(await serviceContext(), input))
}

export async function searchStockProductsAction(query: string) {
  return searchStockProducts(await serviceContext(), typeof query === 'string' ? query.slice(0, 200) : '')
}

export async function searchRequestsAction(query: string) {
  return searchRequestsForStock(await serviceContext(), typeof query === 'string' ? query.slice(0, 200) : '')
}

export async function requestLinesAction(requestId: unknown) {
  return requestLinesForStock(await serviceContext(), requestId)
}
