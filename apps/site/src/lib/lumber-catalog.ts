import 'server-only'

import { cache } from 'react'

import { LUMBER_TYPES, formatSection, type LumberType } from './lumber'
import { getPayloadClient } from './payload'

export type LumberSection = {
  productId: number
  slug: string
  label: string
  thicknessCm: number
  widthCm: number
  lengthsM: number[]
}

export type LumberCatalogType = {
  type: LumberType
  label: string
  sections: LumberSection[]
}

/** Cheresteaua publicată, grupată pe tip → secțiuni → lungimi. Doar combinațiile care există. */
export const getLumberCatalog = cache(async (): Promise<LumberCatalogType[]> => {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'products',
    where: { kind: { equals: 'lumber' } },
    depth: 0,
    limit: 500,
    pagination: false,
    overrideAccess: false,
  })

  const byType = new Map<LumberType, LumberSection[]>()
  for (const product of docs) {
    const lumber = product.lumber
    const type = lumber?.lumberType
    const lengthsM = (lumber?.lengthsM ?? []).filter((length): length is number => typeof length === 'number')
    if (!type || !lumber?.thicknessCm || !lumber.widthCm || lengthsM.length === 0) continue
    const sections = byType.get(type) ?? []
    sections.push({
      productId: product.id,
      slug: product.slug ?? '',
      label: formatSection(lumber.thicknessCm, lumber.widthCm),
      thicknessCm: lumber.thicknessCm,
      widthCm: lumber.widthCm,
      lengthsM: [...lengthsM].sort((a, b) => a - b),
    })
    byType.set(type, sections)
  }

  return LUMBER_TYPES.filter(({ value }) => byType.has(value)).map(({ value, label }) => ({
    type: value,
    label,
    sections: (byType.get(value) ?? []).sort((a, b) => a.thicknessCm - b.thicknessCm || a.widthCm - b.widthCm),
  }))
})
