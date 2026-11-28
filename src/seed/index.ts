/**
 * Populează baza de date cu categoriile, brandurile, cheresteaua și datele de contact
 * de pe site-ul vechi. Se poate rula de mai multe ori: actualizează după slug, nu dublează.
 *
 *   npm run seed
 */
import { getPayload } from 'payload'

import config from '../payload.config'
import { formatSection, lumberTypeLabel, type LumberType } from '../lib/lumber'
import { slugify } from '../lib/slugify'
import { BRANDS, CATEGORIES, LUMBER, SITE_SETTINGS } from './data'

const payload = await getPayload({ config })

const findIdBySlug = async (collection: 'categories' | 'brands' | 'products', slug: string) => {
  const result = await payload.find({
    collection,
    where: { slug: { equals: slug } },
    limit: 1,
    depth: 0,
    draft: true,
  })
  return result.docs[0]?.id
}

const upsertCategory = async (title: string, order: number, parent?: number) => {
  const slug = slugify(title)
  const data = { title, slug, order, parent }
  const id = await findIdBySlug('categories', slug)
  const doc = id
    ? await payload.update({ collection: 'categories', id, data })
    : await payload.create({ collection: 'categories', data })
  return doc.id
}

let lumberCategoryId: number | undefined
for (const category of CATEGORIES) {
  const parentId = await upsertCategory(category.title, category.order)
  if (category.title === 'Cherestea') lumberCategoryId = parentId
  for (const [index, child] of (category.children ?? []).entries()) {
    await upsertCategory(child, index + 1, parentId)
  }
}
payload.logger.info(`Categorii: ${CATEGORIES.length} principale`)

for (const [index, name] of BRANDS.entries()) {
  const slug = slugify(name)
  const data = { name, slug, order: index + 1, showOnHome: true }
  const id = await findIdBySlug('brands', slug)
  if (id) await payload.update({ collection: 'brands', id, data })
  else await payload.create({ collection: 'brands', data })
}
payload.logger.info(`Branduri: ${BRANDS.length}`)

if (!lumberCategoryId) throw new Error('Categoria Cherestea lipsește')

let lumberCount = 0
for (const [lumberType, sections] of Object.entries(LUMBER) as [LumberType, typeof LUMBER.rigla][]) {
  for (const [thicknessCm, widthCm, lengthsM] of sections) {
    const title = `${lumberTypeLabel(lumberType)} ${formatSection(thicknessCm, widthCm)}`
    const slug = slugify(title)
    const data = {
      title,
      slug,
      kind: 'lumber' as const,
      category: lumberCategoryId,
      lumber: { lumberType, thicknessCm, widthCm, lengthsM },
      saleMode: 'quote' as const,
      availability: 'in_stock' as const,
      _status: 'published' as const,
    }
    const id = await findIdBySlug('products', slug)
    if (id) await payload.update({ collection: 'products', id, data })
    else await payload.create({ collection: 'products', data })
    lumberCount += 1
  }
}
payload.logger.info(`Cherestea: ${lumberCount} produse`)

await payload.updateGlobal({ slug: 'site-settings', data: SITE_SETTINGS })
payload.logger.info('Setări site: adresă și telefoane')

payload.logger.info('Gata.')
process.exit(0)
