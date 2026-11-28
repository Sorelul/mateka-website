import 'server-only'

import { cache } from 'react'

import type { Brand, Category, SiteSetting } from '@/payload-types'

import { getPayloadClient } from './payload'

export const getSiteSettings = cache(async (): Promise<SiteSetting> => {
  const payload = await getPayloadClient()
  return payload.findGlobal({ slug: 'site-settings', depth: 0 })
})

export const getPhones = (settings: SiteSetting): string[] =>
  (settings.phones ?? []).map((phone) => phone.number).filter(Boolean)

export const getTopCategories = cache(async (): Promise<Category[]> => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'categories',
    where: { parent: { exists: false } },
    sort: 'order',
    depth: 1,
    limit: 20,
  })
  return result.docs
})

export const getHomeBrands = cache(async (): Promise<Brand[]> => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'brands',
    where: { showOnHome: { equals: true } },
    sort: 'order',
    depth: 1,
    limit: 50,
  })
  return result.docs
})
