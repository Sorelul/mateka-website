'use server'

/**
 * Învelișuri subțiri peste serviciile de produse și poze din @mateka/core: colegul recitit acum din
 * bază intră în context, iar serviciul verifică drepturile și răspunde cu { ok, data } sau { ok: false, error }.
 * Încărcarea pozelor nu e aici (ar trece prin limita de mărime a server actions): e ruta /poze.
 */
import { moveProductImage, removeProductImage, updateImageAlt } from '@mateka/core/services/images'
import {
  archiveProduct,
  createProduct,
  deleteProduct,
  removeSlugRedirect,
  restoreProduct,
  updateProduct,
} from '@mateka/core/services/products'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

const refresh = <T extends { ok: boolean }>(result: T): T => {
  if (result.ok) revalidatePath('/produse', 'layout')
  return result
}

export async function createProductAction(input: unknown) {
  return refresh(await createProduct(await serviceContext(), input))
}

export async function updateProductAction(input: unknown) {
  return refresh(await updateProduct(await serviceContext(), input))
}

export async function archiveProductAction(input: unknown) {
  return refresh(await archiveProduct(await serviceContext(), input))
}

export async function restoreProductAction(input: unknown) {
  return refresh(await restoreProduct(await serviceContext(), input))
}

export async function deleteProductAction(input: unknown) {
  return refresh(await deleteProduct(await serviceContext(), input))
}

export async function removeSlugRedirectAction(input: unknown) {
  return refresh(await removeSlugRedirect(await serviceContext(), input))
}

export async function moveImageAction(input: unknown) {
  return refresh(await moveProductImage(await serviceContext(), input))
}

export async function removeImageAction(input: unknown) {
  return refresh(await removeProductImage(await serviceContext(), input))
}

export async function updateImageAltAction(input: unknown) {
  return refresh(await updateImageAlt(await serviceContext(), input))
}
