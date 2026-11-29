/**
 * Mărcile de pe site: lista, adăugare, schimbare, sigla, ștergere. Drepturile sunt cele de la
 * „Categorii și mărci” (`categorii`). Ca la Furnizori: versiunea văzută la schimbare și ștergere,
 * istoricul în aceeași tranzacție, anunțul către site după salvare.
 * O marcă nu se șterge cât timp o folosește vreun produs (chiar ascuns sau scos din vânzare).
 */
import type { DbOrTx } from '@mateka/db'
import { brands, files, products } from '@mateka/db/schema'
import type { AuditChanges } from '@mateka/db/values'
import { and, asc, count, eq, like, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { countRo } from '../format'
import { BRAND_FIELD_WORDS, brandFormSchema, emptyBrandForm, normalizeWebsite } from '../forms/brands'
import { joinRo } from '../forms/products'
import { slugify } from '../search'
import {
  conflict,
  fail,
  idSchema,
  invalid,
  invalidInput,
  notFound,
  ok,
  parseId,
  requirePermission,
  uniqueViolation,
  type Failure,
  type Result,
  type ServiceContext,
} from './context'
import { deleteUnusedFiles, removeFromDisk, storePublicImage, webpName, withStoredFile } from './images'
import { refreshProductSearchText, revalidateCatalog } from './products-shared'

export type BrandListItem = {
  id: number
  name: string
  slug: string
  website: string | null
  showOnHome: boolean
  sortOrder: number
  logoFileId: number | null
  productCount: number
}

export type BrandList = { items: BrandListItem[]; total: number; limit: number }

export type Brand = BrandListItem & {
  description: string | null
  version: number
  createdAt: Date
  updatedAt: Date
}

export const BRAND_LIST_LIMIT = 1000
export const BRAND_CONFLICT = 'Altcineva a schimbat marca între timp. Reîncarcă pagina.'
const NOT_FOUND = 'Marca nu mai există. Poate a șters-o cineva între timp.'
const BAD_REFERENCE = 'Nu știm ce marcă vrei să schimbi. Reîncarcă pagina și încearcă din nou.'
const CHECK_FIELDS = 'Verifică ce e marcat cu roșu și încearcă din nou.'

const refSchema = z.object({ id: idSchema, version: idSchema })

type BrandFields = {
  name: string
  website: string | null
  description: string | null
  showOnHome: boolean
  sortOrder: number
}

const formInput = (input: unknown, fillMissing: boolean): Record<string, unknown> => {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return Object.fromEntries(
    Object.entries(emptyBrandForm).map(([key, empty]) => [key, source[key] ?? (fillMissing ? empty : undefined)]),
  )
}

const readFields = (input: unknown, fillMissing: boolean): Result<{ fields: BrandFields; requestedSlug: string }> => {
  const parsed = brandFormSchema.safeParse(formInput(input, fillMissing))
  if (!parsed.success) return invalidInput(parsed.error)
  const form = parsed.data
  const requestedSlug = form.slug ? slugify(form.slug) : ''
  if (form.slug && !requestedSlug) return invalid(CHECK_FIELDS, { slug: 'Adresa trebuie să aibă și litere sau cifre.' })
  return ok({
    requestedSlug,
    fields: {
      name: form.name,
      website: normalizeWebsite(form.website),
      description: form.description || null,
      showOnHome: form.showOnHome,
      sortOrder: form.sortOrder ? Number(form.sortOrder) : 0,
    },
  })
}

const productCount = (db: DbOrTx) => db.$count(products, eq(products.brandId, brands.id))

const listColumns = (db: DbOrTx) => ({
  id: brands.id,
  name: brands.name,
  slug: brands.slug,
  website: brands.website,
  showOnHome: brands.showOnHome,
  sortOrder: brands.sortOrder,
  logoFileId: brands.logoId,
  productCount: productCount(db),
})

export const listBrands = async (ctx: ServiceContext): Promise<Result<BrandList>> => {
  const allowed = requirePermission(ctx, 'categorii', 'read')
  if (!allowed.ok) return allowed
  const [items, totals] = await Promise.all([
    ctx.db
      .select(listColumns(ctx.db))
      .from(brands)
      .orderBy(asc(brands.sortOrder), asc(sql`lower(${brands.name})`), asc(brands.id))
      .limit(BRAND_LIST_LIMIT),
    ctx.db.select({ total: count() }).from(brands),
  ])
  return ok({ items, total: totals[0]?.total ?? 0, limit: BRAND_LIST_LIMIT })
}

export const getBrand = async (ctx: ServiceContext, id: unknown): Promise<Result<Brand>> => {
  const allowed = requirePermission(ctx, 'categorii', 'read')
  if (!allowed.ok) return allowed
  const brandId = parseId(id)
  if (brandId === null) return notFound(NOT_FOUND)
  const [row] = await ctx.db
    .select({
      ...listColumns(ctx.db),
      description: brands.description,
      version: brands.version,
      createdAt: brands.createdAt,
      updatedAt: brands.updatedAt,
    })
    .from(brands)
    .where(eq(brands.id, brandId))
  return row ? ok(row) : notFound(NOT_FOUND)
}

const slugTaken = (message: string): Failure => fail('conflict', 'Adresa pe site e deja folosită.', { slug: message })

const resolveSlug = async (db: DbOrTx, requested: string, name: string, exceptId: number | null): Promise<Result<string>> => {
  if (requested) {
    const [holder] = await db.select({ id: brands.id, name: brands.name }).from(brands).where(eq(brands.slug, requested))
    if (holder && holder.id !== exceptId) return slugTaken(`Adresa asta e deja a mărcii „${holder.name}”. Alege alta.`)
    return ok(requested)
  }
  const base = slugify(name) || 'marca'
  const pattern = or(eq(brands.slug, base), like(brands.slug, `${base}-%`))
  const taken = new Set(
    (await db.select({ slug: brands.slug }).from(brands).where(exceptId ? and(pattern, ne(brands.id, exceptId)) : pattern)).map(
      (row) => row.slug,
    ),
  )
  if (!taken.has(base)) return ok(base)
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return ok(`${base}-${suffix}`)
}

const translateUnique = (error: unknown): Failure | null =>
  uniqueViolation(error) === 'brands_slug_unique' ? slugTaken('Tocmai a luat cineva adresa asta. Alege alta.') : null

const SLUG_ATTEMPTS = 3

export const createBrand = async (ctx: ServiceContext, input: unknown): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'categorii', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const read = readFields(input, true)
  if (!read.ok) return read
  const { fields, requestedSlug } = read.data

  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
        const slug = await resolveSlug(tx, requestedSlug, fields.name, null)
        if (!slug.ok) return slug
        const [row] = await tx
          .insert(brands)
          .values({ ...fields, slug: slug.data, createdAt: ctx.now, updatedAt: ctx.now })
          .returning({ id: brands.id, version: brands.version })
        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'brand',
          entityId: row!.id,
          action: 'create',
          summary: `A adăugat marca „${fields.name}”.`,
          at: ctx.now,
        })
        return ok({ id: row!.id, version: row!.version })
      })
      if (result.ok) await revalidateCatalog(ctx.db)
      return result
    } catch (error) {
      if (!requestedSlug && uniqueViolation(error) === 'brands_slug_unique' && attempt < SLUG_ATTEMPTS) continue
      const translated = translateUnique(error)
      if (translated) return translated
      throw error
    }
  }
}

const summarize = (changes: AuditChanges, name: string): string => {
  const words = Object.keys(changes).map((key) => BRAND_FIELD_WORDS[key as keyof typeof BRAND_FIELD_WORDS] ?? key)
  return `A schimbat marca „${name}”: ${joinRo(words)}.`
}

export const updateBrand = async (ctx: ServiceContext, input: unknown): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'categorii', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const read = readFields(input, false)
  if (!read.ok) return read
  const { fields, requestedSlug } = read.data

  try {
    const result = await ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number; changed: boolean }>> => {
      const [current] = await tx.select().from(brands).where(eq(brands.id, id)).for('update')
      if (!current) return notFound(NOT_FOUND)
      if (current.version !== version) return conflict(BRAND_CONFLICT)

      const slug = requestedSlug === current.slug ? ok(current.slug) : await resolveSlug(tx, requestedSlug, fields.name, id)
      if (!slug.ok) return slug
      const changes = diffChanges(
        {
          name: current.name,
          slug: current.slug,
          website: current.website,
          description: current.description,
          showOnHome: current.showOnHome,
          sortOrder: current.sortOrder,
        },
        { ...fields, slug: slug.data },
      )
      if (!changes) return ok({ id, version, changed: false })

      const [saved] = await tx
        .update(brands)
        .set({ ...fields, slug: slug.data, version: sql`${brands.version} + 1`, updatedAt: ctx.now })
        .where(and(eq(brands.id, id), eq(brands.version, version)))
        .returning({ version: brands.version })
      if (!saved) throw new Error(BRAND_CONFLICT)
      // Numele mărcii e în textul de căutare al produselor ei.
      if (changes.name) await refreshProductSearchText(tx, { brandIds: [id] })
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'brand',
        entityId: id,
        action: 'update',
        summary: summarize(changes, fields.name),
        changes,
        at: ctx.now,
      })
      return ok({ id, version: saved.version, changed: true })
    })
    if (!result.ok) return result
    if (result.data.changed) await revalidateCatalog(ctx.db)
    return ok({ id, version: result.data.version })
  } catch (error) {
    const translated = translateUnique(error)
    if (translated) return translated
    throw error
  }
}

/** De ce nu se poate șterge marca (sau null). */
export const brandDeleteBlocker = (productCount: number): string | null =>
  productCount > 0
    ? `${productCount === 1 ? 'Un produs are' : `${countRo(productCount, '', 'produse')} au`} marca asta. Schimbă-le întâi marca, apoi o poți șterge.`
    : null

export const deleteBrand = async (
  ctx: ServiceContext,
  input: unknown,
  options: { root?: string } = {},
): Promise<Result<{ id: number; name: string }>> => {
  const allowed = requirePermission(ctx, 'categorii', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce marcă vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  const result = await ctx.db.transaction(async (tx): Promise<Result<{ id: number; name: string; removedKeys: string[] }>> => {
    const [current] = await tx.select().from(brands).where(eq(brands.id, id)).for('update')
    if (!current) return notFound(NOT_FOUND)
    if (current.version !== version) return conflict(BRAND_CONFLICT)

    // Cu marca blocată, niciun produs nu i se poate lega până la sfârșitul tranzacției.
    const [used] = await tx.select({ total: count() }).from(products).where(eq(products.brandId, id))
    const blocker = brandDeleteBlocker(used?.total ?? 0)
    if (blocker) return conflict(`Marca „${current.name}” nu se poate șterge. ${blocker}`)

    await tx.delete(brands).where(eq(brands.id, id))
    const removedKeys = current.logoId ? await deleteUnusedFiles(tx, [current.logoId]) : []
    const { version: _version, ...snapshot } = current
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'brand',
      entityId: id,
      action: 'delete',
      summary: `A șters marca „${current.name}”.`,
      changes: Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [key, { from: value, to: null }])),
      at: ctx.now,
    })
    return ok({ id, name: current.name, removedKeys })
  })
  if (!result.ok) return result
  await removeFromDisk(result.data.removedKeys, options.root)
  await revalidateCatalog(ctx.db)
  return ok({ id, name: result.data.name })
}

/** Pune (sau înlocuiește) sigla mărcii. Sigla veche se șterge dacă nu mai e folosită de nimic. */
export const setBrandLogo = async (
  ctx: ServiceContext,
  input: { id: unknown; version: unknown; bytes: Uint8Array; originalName: string },
  options: { root?: string } = {},
): Promise<Result<{ fileId: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'categorii', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const [existing] = await ctx.db.select({ version: brands.version }).from(brands).where(eq(brands.id, id))
  if (!existing) return notFound(NOT_FOUND)
  if (existing.version !== version) return conflict(BRAND_CONFLICT)

  const stored = await storePublicImage(input.bytes, options.root)
  if (!stored.ok) return stored
  const image = stored.data

  const result = await withStoredFile(
    image.storageKey,
    () =>
      ctx.db.transaction(async (tx): Promise<Result<{ fileId: number; version: number; removedKeys: string[] }>> => {
        const [current] = await tx.select().from(brands).where(eq(brands.id, id)).for('update')
        if (!current) return notFound(NOT_FOUND)
        if (current.version !== version) return conflict(BRAND_CONFLICT)

        const [file] = await tx
          .insert(files)
          .values({
            visibility: 'public',
            storageKey: image.storageKey,
            originalName: webpName(input.originalName),
            mimeType: 'image/webp',
            sizeBytes: image.sizeBytes,
            width: image.width,
            height: image.height,
            // Gol: site-ul folosește numele mărcii, și după o redenumire.
            alt: null,
            uploadedById: actor.id,
            createdAt: ctx.now,
          })
          .returning({ id: files.id })
        const [saved] = await tx
          .update(brands)
          .set({ logoId: file!.id, version: sql`${brands.version} + 1`, updatedAt: ctx.now })
          .where(and(eq(brands.id, id), eq(brands.version, version)))
          .returning({ version: brands.version })
        if (!saved) throw new Error(BRAND_CONFLICT)
        const removedKeys = current.logoId ? await deleteUnusedFiles(tx, [current.logoId]) : []
        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'brand',
          entityId: id,
          action: 'update',
          summary: current.logoId ? `A schimbat sigla mărcii „${current.name}”.` : `A pus sigla mărcii „${current.name}”.`,
          changes: { logoId: { from: current.logoId, to: file!.id } },
          at: ctx.now,
        })
        return ok({ fileId: file!.id, version: saved.version, removedKeys })
      }),
    options.root,
  )
  if (!result.ok) return result
  await removeFromDisk(result.data.removedKeys, options.root)
  await revalidateCatalog(ctx.db)
  return ok({ fileId: result.data.fileId, version: result.data.version })
}

export const removeBrandLogo = async (
  ctx: ServiceContext,
  input: unknown,
  options: { root?: string } = {},
): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'categorii', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const result = await ctx.db.transaction(async (tx): Promise<Result<{ version: number; removedKeys: string[] }>> => {
    const [current] = await tx.select().from(brands).where(eq(brands.id, id)).for('update')
    if (!current) return notFound(NOT_FOUND)
    if (current.version !== version) return conflict(BRAND_CONFLICT)
    if (current.logoId === null) return ok({ version, removedKeys: [] })

    const [saved] = await tx
      .update(brands)
      .set({ logoId: null, version: sql`${brands.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(brands.id, id), eq(brands.version, version)))
      .returning({ version: brands.version })
    if (!saved) throw new Error(BRAND_CONFLICT)
    const removedKeys = await deleteUnusedFiles(tx, [current.logoId])
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'brand',
      entityId: id,
      action: 'update',
      summary: `A scos sigla mărcii „${current.name}”.`,
      changes: { logoId: { from: current.logoId, to: null } },
      at: ctx.now,
    })
    return ok({ version: saved.version, removedKeys })
  })
  if (!result.ok) return result
  await removeFromDisk(result.data.removedKeys, options.root)
  if (result.data.version !== version) await revalidateCatalog(ctx.db)
  return ok({ version: result.data.version })
}
