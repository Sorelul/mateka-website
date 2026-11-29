'use server'

/**
 * Învelișuri subțiri peste serviciile de categorii și mărci din @mateka/core. Poza categoriei și sigla
 * mărcii se încarcă prin ruta /poze; aici doar se scot.
 */
import {
  createBrand,
  deleteBrand,
  removeBrandLogo,
  updateBrand,
} from '@mateka/core/services/brands'
import {
  createCategory,
  deleteCategory,
  removeCategoryImage,
  updateCategory,
} from '@mateka/core/services/categories'
import { revalidatePath } from 'next/cache'

import { serviceContext } from '@/lib/session'

const refresh = <T extends { ok: boolean }>(result: T): T => {
  if (result.ok) {
    revalidatePath('/categorii', 'layout')
    // Numele categoriilor și mărcilor apar și la produse.
    revalidatePath('/produse', 'layout')
  }
  return result
}

export async function createCategoryAction(input: unknown) {
  return refresh(await createCategory(await serviceContext(), input))
}

export async function updateCategoryAction(input: unknown) {
  return refresh(await updateCategory(await serviceContext(), input))
}

export async function deleteCategoryAction(input: unknown) {
  return refresh(await deleteCategory(await serviceContext(), input))
}

export async function removeCategoryImageAction(input: unknown) {
  return refresh(await removeCategoryImage(await serviceContext(), input))
}

export async function createBrandAction(input: unknown) {
  return refresh(await createBrand(await serviceContext(), input))
}

export async function updateBrandAction(input: unknown) {
  return refresh(await updateBrand(await serviceContext(), input))
}

export async function deleteBrandAction(input: unknown) {
  return refresh(await deleteBrand(await serviceContext(), input))
}

export async function removeBrandLogoAction(input: unknown) {
  return refresh(await removeBrandLogo(await serviceContext(), input))
}
