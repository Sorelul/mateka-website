'use server'

/**
 * Învelișuri subțiri peste serviciile din @mateka/core: colegul recitit acum din bază intră în
 * context, iar serviciul verifică drepturile și răspunde cu { ok, data } sau { ok: false, error }.
 * Încărcarea fișierelor nu e aici, ci în ruta `clienti/[id]/fisiere` (limita de mărime înainte de citire).
 */
import {
  addCustomerNote,
  createCustomer,
  customerMergeCandidates,
  customersWithPhones,
  deleteCustomer,
  mergeCustomers,
  updateCustomer,
} from '@mateka/core/services/customers'
import { removeCustomerFile } from '@mateka/core/services/customers-files'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

export async function createCustomerAction(input: unknown) {
  const result = await createCustomer(await serviceContext(), input)
  if (result.ok) revalidatePath('/clienti')
  return result
}

export async function updateCustomerAction(input: unknown) {
  const result = await updateCustomer(await serviceContext(), input)
  if (result.ok) revalidatePath('/clienti', 'layout')
  return result
}

export async function deleteCustomerAction(input: unknown) {
  const result = await deleteCustomer(await serviceContext(), input)
  if (result.ok) revalidatePath('/clienti', 'layout')
  return result
}

export async function addCustomerNoteAction(input: { customerId: unknown; text: unknown }) {
  const result = await addCustomerNote(await serviceContext(), input)
  if (result.ok) revalidatePath('/clienti', 'layout')
  return result
}

export async function removeCustomerFileAction(input: { customerId: unknown; fileId: unknown }) {
  const result = await removeCustomerFile(await serviceContext(), input)
  if (result.ok) revalidatePath('/clienti', 'layout')
  return result
}

/** Pentru semnul din formular: cine mai are telefoanele scrise. Nu schimbă nimic. */
export async function phoneOwnersAction(input: { phones: unknown; exceptId?: unknown }) {
  return customersWithPhones(await serviceContext(), input)
}

export async function mergeCandidatesAction(input: { customerId: unknown; search?: string | null }) {
  return customerMergeCandidates(await serviceContext(), input)
}

export async function mergeCustomersAction(input: unknown) {
  const result = await mergeCustomers(await serviceContext(), input)
  if (result.ok) revalidatePath('/clienti', 'layout')
  return result
}
