/** Date de probă pentru testele de catalog: formulare, categorii, poze făcute cu sharp, un folder de stocare. */
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import type { Db } from '@mateka/db'
import { auditLog, categories, quoteRequestItems, quoteRequests } from '@mateka/db/schema'
import type { AuditEntity } from '@mateka/db/values'
import { and, eq } from 'drizzle-orm'
import sharp from 'sharp'

import { emptyProductForm, type ProductFormValues } from '../src/forms/products'
import { slugify } from '../src/search'
import { unique } from './helpers'

export const productForm = (overrides: Partial<ProductFormValues> = {}): ProductFormValues => ({
  ...emptyProductForm,
  title: unique('Produs test'),
  ...overrides,
})

export const lumberForm = (overrides: Partial<ProductFormValues> = {}): ProductFormValues =>
  productForm({
    kind: 'lumber',
    lumberType: 'dulap',
    thicknessCm: '5',
    widthCm: '15',
    lengthsM: [3, 4, 5],
    ...overrides,
  })

/** O categorie scrisă direct în bază (testele de produse nu au nevoie de serviciul categoriilor). */
export const insertCategory = async (db: Db, title = unique('Categorie'), parentId: number | null = null) => {
  const [row] = await db
    .insert(categories)
    .values({ title, slug: `${slugify(title)}-${Math.random().toString(36).slice(2, 8)}`, parentId })
    .returning({ id: categories.id, title: categories.title })
  return row!
}

/** O cerere cu un rând care folosește produsul (atunci produsul nu se mai poate șterge). */
export const insertRequestWith = async (db: Db, productId: number) => {
  const [request] = await db
    .insert(quoteRequests)
    .values({ name: 'Test local', phone: '0700000000', origin: 'telefon' })
    .returning({ id: quoteRequests.id })
  await db.insert(quoteRequestItems).values({ requestId: request!.id, kind: 'product', productId, label: 'Rând test', quantity: 2 })
  return request!.id
}

export const auditRows = (db: Db, entity: AuditEntity, entityId: number) =>
  db
    .select()
    .from(auditLog)
    .where(and(eq(auditLog.entity, entity), eq(auditLog.entityId, String(entityId))))
    .orderBy(auditLog.id)

/** O poză PNG de mărimea dată. */
export const pngImage = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 194, g: 65, b: 12 } } })
    .png()
    .toBuffer()

/** Un JPG cu orientarea EXIF dată (6 = telefonul ținut vertical). */
export const jpegWithOrientation = (width: number, height: number, orientation: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 30, g: 30, b: 30 } } })
    .jpeg()
    .withMetadata({ orientation })
    .toBuffer()

/** Un folder de stocare doar pentru testul ăsta. */
export const tempStorage = async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'mateka-catalog-test-'))
  /** Toate fișierele de sub `public/`, ca chei („public/ab/abcd….webp”). */
  const files = async (): Promise<string[]> => {
    const found: string[] = []
    const walk = async (dir: string, prefix: string) => {
      let entries
      try {
        entries = await readdir(dir, { withFileTypes: true })
      } catch {
        return
      }
      for (const entry of entries) {
        const key = prefix ? `${prefix}/${entry.name}` : entry.name
        if (entry.isDirectory()) await walk(path.join(dir, entry.name), key)
        else found.push(key)
      }
    }
    await walk(root, '')
    return found.sort()
  }
  return { root, files, remove: () => rm(root, { recursive: true, force: true }) }
}
