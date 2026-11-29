'use server'

/**
 * Învelișuri subțiri peste serviciile din @mateka/core: colegul recitit acum din bază intră în
 * context, iar serviciul verifică drepturile și răspunde cu { ok, data } sau { ok: false, error }.
 */
import { createSupplier, deleteSupplier, updateSupplier } from '@mateka/core/services/suppliers'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

export async function createSupplierAction(input: unknown) {
  const result = await createSupplier(await serviceContext(), input)
  if (result.ok) revalidatePath('/furnizori')
  return result
}

export async function updateSupplierAction(input: unknown) {
  const result = await updateSupplier(await serviceContext(), input)
  if (result.ok) revalidatePath('/furnizori', 'layout')
  return result
}

export async function deleteSupplierAction(input: unknown) {
  const result = await deleteSupplier(await serviceContext(), input)
  if (result.ok) revalidatePath('/furnizori', 'layout')
  return result
}
