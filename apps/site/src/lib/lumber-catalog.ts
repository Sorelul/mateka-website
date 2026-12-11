import 'server-only'

import { cache } from 'react'

import { getCatalogProducts } from './catalog'
import { groupLumber } from './catalog-mapping'

export type { LumberCatalogType, LumberSection } from './catalog-mapping'

/** Cheresteaua care se vede pe site, grupată pe tip → secțiuni → lungimi. Doar combinațiile care există. */
export const getLumberCatalog = cache(async () => groupLumber(await getCatalogProducts()))

/**
 * Măcar o cherestea vizibilă are „Preț afișat”: atunci textele nu mai spun că prețul la cherestea nu
 * apare pe site. Prețurile afișate ajung în pagină pe rândul lor (`LumberSection.priceText`); cele de la
 * „Cere ofertă” nu sunt citite deloc din bază.
 */
export const getLumberPricesShown = cache(async (): Promise<boolean> =>
  (await getCatalogProducts()).some((product) => product.kind === 'lumber' && product.price !== null),
)
