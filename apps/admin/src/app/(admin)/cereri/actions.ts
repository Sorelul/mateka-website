'use server'

/**
 * Învelișuri subțiri peste serviciile cererilor din @mateka/core: colegul recitit acum din bază intră în
 * context, iar serviciul verifică drepturile și răspunde cu { ok, data } sau { ok: false, error }.
 * După o schimbare se reface tot adminul (`revalidatePath('/', 'layout')`), ca și numărul din meniu
 * („De sunat”) să fie la zi. Încărcarea fișierelor nu e aici, ci în ruta `cereri/[id]/fisiere`.
 */
import { searchCustomers } from '@mateka/core/services/customers-link'
import { searchProductsForPicker } from '@mateka/core/services/products-picker'
import {
  addRequestNote,
  changeRequestStage,
  confirmRequestCustomer,
  createPhoneRequest,
  deleteRequest,
  deleteRequestNote,
  setRequestCustomer,
  updateRequestContact,
} from '@mateka/core/services/requests'
import { removeRequestFile } from '@mateka/core/services/requests-files'
import { addRequestLine, removeRequestLine, updateOffer, updateRequestLine } from '@mateka/core/services/requests-lines'
import { previewOffer, recordWhatsappOffer, sendOfferEmail } from '@mateka/core/services/requests-offer'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

/** Rezultatul, după ce adminul s-a refăcut (doar dacă s-a schimbat ceva). */
const refreshed = <T extends { ok: boolean }>(result: T): T => {
  if (result.ok) revalidatePath('/', 'layout')
  return result
}

export async function createPhoneRequestAction(input: unknown) {
  return refreshed(await createPhoneRequest(await serviceContext(), input))
}

export async function updateContactAction(input: unknown) {
  return refreshed(await updateRequestContact(await serviceContext(), input))
}

export async function changeStageAction(input: unknown) {
  return refreshed(await changeRequestStage(await serviceContext(), input))
}

export async function setCustomerAction(input: unknown) {
  return refreshed(await setRequestCustomer(await serviceContext(), input))
}

export async function confirmCustomerAction(input: unknown) {
  return refreshed(await confirmRequestCustomer(await serviceContext(), input))
}

export async function addNoteAction(input: { requestId: unknown; text: unknown }) {
  return refreshed(await addRequestNote(await serviceContext(), input))
}

export async function deleteNoteAction(input: { requestId: unknown; noteId: unknown }) {
  return refreshed(await deleteRequestNote(await serviceContext(), input))
}

/** După ștergere ecranul pleacă singur la listă; adminul se reface ca după orice schimbare (meniul, listele). */
export async function deleteRequestAction(input: unknown) {
  return refreshed(await deleteRequest(await serviceContext(), input))
}

export async function addLineAction(input: unknown) {
  return refreshed(await addRequestLine(await serviceContext(), input))
}

export async function updateLineAction(input: unknown) {
  return refreshed(await updateRequestLine(await serviceContext(), input))
}

export async function removeLineAction(input: unknown) {
  return refreshed(await removeRequestLine(await serviceContext(), input))
}

export async function updateOfferAction(input: unknown) {
  return refreshed(await updateOffer(await serviceContext(), input))
}

export async function removeFileAction(input: { requestId: unknown; fileId: unknown }) {
  return refreshed(await removeRequestFile(await serviceContext(), input))
}

/** Oferta cum o primește clientul, cu versiunea cererii din care s-a făcut. Nu schimbă nimic. */
export async function previewOfferAction(id: unknown) {
  return previewOffer(await serviceContext(), id)
}

/** Trimite oferta pe email (direct, prin Resend), doar pe versiunea din previzualizare. */
export async function sendOfferEmailAction(input: unknown) {
  return refreshed(await sendOfferEmail(await serviceContext(), input))
}

/** „Am trimis” pe WhatsApp. */
export async function recordWhatsappAction(input: unknown) {
  return refreshed(await recordWhatsappOffer(await serviceContext(), input))
}

/** Căutarea de produse pentru un rând nou. Nu schimbă nimic. */
export async function searchProductsAction(query: unknown) {
  return searchProductsForPicker(await serviceContext(), typeof query === 'string' ? query.slice(0, 200) : '', { limit: 12 })
}

/** Căutarea de clienți pentru „Alege alt client”. Nu schimbă nimic. */
export async function searchCustomersAction(query: unknown) {
  return searchCustomers(await serviceContext(), typeof query === 'string' ? query.slice(0, 200) : '')
}
