'use server'

/**
 * Învelișuri subțiri peste serviciile mașinilor din @mateka/core: colegul recitit acum din bază intră în
 * context, iar serviciul verifică drepturile și răspunde cu { ok, data } sau { ok: false, error }.
 * După o schimbare se reface și Acasă, unde apar actele care expiră.
 */
import {
  addVehicleDocument,
  createVehicle,
  deleteVehicle,
  deleteVehicleDocument,
  setVehicleArchived,
  setVehicleDocumentClosed,
  updateVehicle,
  updateVehicleDocument,
  updateVehicleKm,
} from '@mateka/core/services/fleet'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

const refresh = <T extends { ok: boolean }>(result: T): T => {
  if (result.ok) {
    revalidatePath('/masini', 'layout')
    revalidatePath('/')
  }
  return result
}

export async function createVehicleAction(input: unknown) {
  return refresh(await createVehicle(await serviceContext(), input))
}

export async function updateVehicleAction(input: unknown) {
  return refresh(await updateVehicle(await serviceContext(), input))
}

export async function updateVehicleKmAction(input: unknown) {
  return refresh(await updateVehicleKm(await serviceContext(), input))
}

export async function setVehicleArchivedAction(input: unknown) {
  return refresh(await setVehicleArchived(await serviceContext(), input))
}

export async function deleteVehicleAction(input: unknown) {
  return refresh(await deleteVehicle(await serviceContext(), input))
}

export async function addVehicleDocumentAction(input: unknown) {
  return refresh(await addVehicleDocument(await serviceContext(), input))
}

export async function updateVehicleDocumentAction(input: unknown) {
  return refresh(await updateVehicleDocument(await serviceContext(), input))
}

export async function setVehicleDocumentClosedAction(input: unknown) {
  return refresh(await setVehicleDocumentClosed(await serviceContext(), input))
}

export async function deleteVehicleDocumentAction(input: unknown) {
  return refresh(await deleteVehicleDocument(await serviceContext(), input))
}
