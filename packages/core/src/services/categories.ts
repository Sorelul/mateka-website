/**
 * Categoriile catalogului: arborele (categorii principale și subcategorii), adăugare, schimbare,
 * poza, ștergere. Ca la Furnizori: drepturi întâi (`categorii`), versiunea văzută la schimbare și
 * ștergere, istoricul în aceeași tranzacție, anunțul către site după salvare.
 *
 * Site-ul are două niveluri (/catalog/<principală>/<sub>), deci:
 * - categoria de deasupra trebuie să fie o categorie principală;
 * - o categorie care are subcategorii nu poate fi pusă sub alta.
 * O categorie se șterge doar goală: fără produse (nici scoase din vânzare) și fără subcategorii.
 */
import type { DbOrTx } from '@mateka/db'
import { categories, files, products } from '@mateka/db/schema'
import type { AuditChanges } from '@mateka/db/values'
import { and, asc, count, eq, like, ne, or, sql } from 'drizzle-orm'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { countRo } from '../format'
import { CATEGORY_FIELD_WORDS, categoryFormSchema, emptyCategoryForm, lockedSlugReason } from '../forms/categories'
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
import {
  foreignKeyViolation,
  refreshProductSearchText,
  refuseIfLinked,
  revalidateCatalog,
  vanishedReference,
} from './products-shared'

export type CategoryListItem = {
  id: number
  title: string
  slug: string
  parentId: number | null
  sortOrder: number
  /** Produsele puse direct în categorie (cu cele ascunse și cele scoase din vânzare). */
  productCount: number
  childCount: number
  imageFileId: number | null
}

export type CategoryList = { items: CategoryListItem[]; total: number; limit: number }

export type Category = CategoryListItem & {
  description: string | null
  metaTitle: string | null
  metaDescription: string | null
  imageAlt: string | null
  parentTitle: string | null
  version: number
  createdAt: Date
  updatedAt: Date
}

export const CATEGORY_LIST_LIMIT = 1000
export const CATEGORY_CONFLICT = 'Altcineva a schimbat categoria între timp. Reîncarcă pagina.'
const NOT_FOUND = 'Categoria nu mai există. Poate a șters-o cineva între timp.'
const BAD_REFERENCE = 'Nu știm ce categorie vrei să schimbi. Reîncarcă pagina și încearcă din nou.'
const CHECK_FIELDS = 'Verifică ce e marcat cu roșu și încearcă din nou.'

const refSchema = z.object({ id: idSchema, version: idSchema })

type CategoryFields = {
  title: string
  parentId: number | null
  sortOrder: number
  description: string | null
  metaTitle: string | null
  metaDescription: string | null
}

const formInput = (input: unknown, fillMissing: boolean): Record<string, unknown> => {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return Object.fromEntries(
    Object.entries(emptyCategoryForm).map(([key, empty]) => [key, source[key] ?? (fillMissing ? empty : undefined)]),
  )
}

const readFields = (input: unknown, fillMissing: boolean): Result<{ fields: CategoryFields; requestedSlug: string }> => {
  const parsed = categoryFormSchema.safeParse(formInput(input, fillMissing))
  if (!parsed.success) return invalidInput(parsed.error)
  const form = parsed.data
  const requestedSlug = form.slug ? slugify(form.slug) : ''
  if (form.slug && !requestedSlug) return invalid(CHECK_FIELDS, { slug: 'Adresa trebuie să aibă și litere sau cifre.' })
  return ok({
    requestedSlug,
    fields: {
      title: form.title,
      parentId: form.parentId ? Number(form.parentId) : null,
      sortOrder: form.sortOrder ? Number(form.sortOrder) : 0,
      description: form.description || null,
      metaTitle: form.metaTitle || null,
      metaDescription: form.metaDescription || null,
    },
  })
}

const productCount = (db: DbOrTx) => db.$count(products, eq(products.categoryId, categories.id))
// Subcategoriile: scris de mână, cu alias, ca „id” să fie al categoriei din rândul de afară.
const childCount = sql<number>`(select count(*)::int from categories child where child.parent_id = "categories"."id")`

const listColumns = (db: DbOrTx) => ({
  id: categories.id,
  title: categories.title,
  slug: categories.slug,
  parentId: categories.parentId,
  sortOrder: categories.sortOrder,
  productCount: productCount(db),
  childCount,
  imageFileId: categories.imageId,
})

/** Toate categoriile, în ordinea de pe site: numerele mici întâi, apoi după nume. */
export const listCategories = async (ctx: ServiceContext): Promise<Result<CategoryList>> => {
  const allowed = requirePermission(ctx, 'categorii', 'read')
  if (!allowed.ok) return allowed
  const [items, totals] = await Promise.all([
    ctx.db
      .select(listColumns(ctx.db))
      .from(categories)
      .orderBy(asc(categories.sortOrder), asc(sql`lower(${categories.title})`), asc(categories.id))
      .limit(CATEGORY_LIST_LIMIT),
    ctx.db.select({ total: count() }).from(categories),
  ])
  return ok({ items, total: totals[0]?.total ?? 0, limit: CATEGORY_LIST_LIMIT })
}

export const getCategory = async (ctx: ServiceContext, id: unknown): Promise<Result<Category>> => {
  const allowed = requirePermission(ctx, 'categorii', 'read')
  if (!allowed.ok) return allowed
  const categoryId = parseId(id)
  if (categoryId === null) return notFound(NOT_FOUND)

  const [row] = await ctx.db
    .select({
      ...listColumns(ctx.db),
      description: categories.description,
      metaTitle: categories.metaTitle,
      metaDescription: categories.metaDescription,
      version: categories.version,
      createdAt: categories.createdAt,
      updatedAt: categories.updatedAt,
    })
    .from(categories)
    .where(eq(categories.id, categoryId))
  if (!row) return notFound(NOT_FOUND)
  const [parent] = row.parentId
    ? await ctx.db.select({ title: categories.title }).from(categories).where(eq(categories.id, row.parentId))
    : []
  const [image] = row.imageFileId
    ? await ctx.db.select({ alt: files.alt }).from(files).where(eq(files.id, row.imageFileId))
    : []
  return ok({ ...row, parentTitle: parent?.title ?? null, imageAlt: image?.alt ?? null })
}

// ——— Verificări ———

const slugTaken = (message: string): Failure => fail('conflict', 'Adresa pe site e deja folosită.', { slug: message })

const freeSlug = async (db: DbOrTx, title: string, exceptId: number | null): Promise<string> => {
  const base = slugify(title) || 'categorie'
  const pattern = or(eq(categories.slug, base), like(categories.slug, `${base}-%`))
  const taken = new Set(
    (
      await db
        .select({ slug: categories.slug })
        .from(categories)
        .where(exceptId ? and(pattern, ne(categories.id, exceptId)) : pattern)
    ).map((row) => row.slug),
  )
  if (!taken.has(base)) return base
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

const resolveSlug = async (
  db: DbOrTx,
  requested: string,
  title: string,
  exceptId: number | null,
): Promise<Result<string>> => {
  if (!requested) return ok(await freeSlug(db, title, exceptId))
  const [holder] = await db
    .select({ id: categories.id, title: categories.title })
    .from(categories)
    .where(eq(categories.slug, requested))
  if (holder && holder.id !== exceptId) return slugTaken(`Adresa asta e deja a categoriei „${holder.title}”. Alege alta.`)
  return ok(requested)
}

/**
 * Categoria de deasupra: există, e principală și nu e chiar categoria; o categorie cu subcategorii
 * rămâne principală. Rândul părintelui se blochează, ca să nu devină subcategorie în aceeași clipă.
 */
const checkParent = async (db: DbOrTx, parentId: number | null, selfId: number | null): Promise<Failure | null> => {
  if (parentId === null) return null
  const field = (message: string) => invalid(CHECK_FIELDS, { parentId: message })
  if (parentId === selfId) return field('O categorie nu poate fi sub ea însăși.')
  const [parent] = await db
    .select({ title: categories.title, parentId: categories.parentId })
    .from(categories)
    .where(eq(categories.id, parentId))
    .for('update')
  if (!parent) return field('Categoria de deasupra nu mai există. Alege alta.')
  if (parent.parentId !== null) {
    return field(`„${parent.title}” e deja o subcategorie. Site-ul are doar două niveluri: alege o categorie principală.`)
  }
  if (selfId !== null) {
    const [children] = await db.select({ total: count() }).from(categories).where(eq(categories.parentId, selfId))
    if ((children?.total ?? 0) > 0) {
      return field('Categoria are subcategorii, deci rămâne principală. Site-ul are doar două niveluri.')
    }
  }
  return null
}

const translateUnique = (error: unknown): Failure | null =>
  uniqueViolation(error) === 'categories_slug_unique'
    ? slugTaken('Tocmai a luat cineva adresa asta. Alege alta.')
    : // Categoria de deasupra a fost ștearsă între verificare și salvare.
      vanishedReference(foreignKeyViolation(error))

const SLUG_ATTEMPTS = 3

// ——— Scriere ———

export const createCategory = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'categorii', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const read = readFields(input, true)
  if (!read.ok) return read
  const { fields, requestedSlug } = read.data

  for (let attempt = 1; ; attempt += 1) {
    try {
      const result = await ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
        const problem = await checkParent(tx, fields.parentId, null)
        if (problem) return problem
        const slug = await resolveSlug(tx, requestedSlug, fields.title, null)
        if (!slug.ok) return slug

        const [row] = await tx
          .insert(categories)
          .values({ ...fields, slug: slug.data, createdAt: ctx.now, updatedAt: ctx.now })
          .returning({ id: categories.id, version: categories.version })
        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'category',
          entityId: row!.id,
          action: 'create',
          summary: `A adăugat categoria „${fields.title}”.`,
          at: ctx.now,
        })
        return ok({ id: row!.id, version: row!.version })
      })
      if (result.ok) await revalidateCatalog(ctx.db)
      return result
    } catch (error) {
      // O adresă făcută din nume, luată între timp de altcineva: încă o dată, cu una liberă.
      if (!requestedSlug && uniqueViolation(error) === 'categories_slug_unique' && attempt < SLUG_ATTEMPTS) continue
      const translated = translateUnique(error)
      if (translated) return translated
      throw error
    }
  }
}

const summarize = (changes: AuditChanges, title: string): string => {
  const words = Object.keys(changes).map((key) => CATEGORY_FIELD_WORDS[key as keyof typeof CATEGORY_FIELD_WORDS] ?? key)
  return `A schimbat categoria „${title}”: ${joinRo(words)}.`
}

export const updateCategory = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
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
      const [current] = await tx.select().from(categories).where(eq(categories.id, id)).for('update')
      if (!current) return notFound(NOT_FOUND)
      if (current.version !== version) return conflict(CATEGORY_CONFLICT)

      // Adresa pe care o caută site-ul (cherestea) nu se schimbă, nici golită (s-ar face din nume).
      const locked = lockedSlugReason(current.slug)
      if (locked && requestedSlug !== current.slug) {
        return fail('conflict', 'Adresa acestei categorii nu se poate schimba.', { slug: locked })
      }
      const slug = requestedSlug === current.slug ? ok(current.slug) : await resolveSlug(tx, requestedSlug, fields.title, id)
      if (!slug.ok) return slug
      const changes = diffChanges(
        {
          title: current.title,
          slug: current.slug,
          parentId: current.parentId,
          sortOrder: current.sortOrder,
          description: current.description,
          metaTitle: current.metaTitle,
          metaDescription: current.metaDescription,
        },
        { ...fields, slug: slug.data },
      )
      if (!changes) return ok({ id, version, changed: false })
      if (changes.parentId) {
        const problem = await checkParent(tx, fields.parentId, id)
        if (problem) return problem
      }

      const [saved] = await tx
        .update(categories)
        .set({ ...fields, slug: slug.data, version: sql`${categories.version} + 1`, updatedAt: ctx.now })
        .where(and(eq(categories.id, id), eq(categories.version, version)))
        .returning({ version: categories.version })
      if (!saved) throw new Error(CATEGORY_CONFLICT)
      // Numele categoriei (și al celei de deasupra) e în textul de căutare al produselor.
      if (changes.title || changes.parentId) await refreshProductSearchText(tx, { categoryIds: [id] })

      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'category',
        entityId: id,
        action: 'update',
        summary: summarize(changes, fields.title),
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

/** De ce nu se poate șterge (sau null dacă se poate): produse și subcategorii. */
export const categoryDeleteBlocker = (productCount: number, childCount: number): string | null => {
  const reasons: string[] = []
  if (productCount > 0) reasons.push(countRo(productCount, 'un produs', 'produse'))
  if (childCount > 0) reasons.push(countRo(childCount, 'o subcategorie', 'subcategorii'))
  if (reasons.length === 0) return null
  return `Are ${joinRo(reasons)}. Mută-le întâi în altă categorie, apoi o poți șterge.`
}

export const deleteCategory = async (
  ctx: ServiceContext,
  input: unknown,
  options: { root?: string } = {},
): Promise<Result<{ id: number; title: string }>> => {
  const allowed = requirePermission(ctx, 'categorii', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce categorie vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  const result = await refuseIfLinked(() => ctx.db.transaction(async (tx): Promise<Result<{ id: number; title: string; removedKeys: string[] }>> => {
    const [current] = await tx.select().from(categories).where(eq(categories.id, id)).for('update')
    if (!current) return notFound(NOT_FOUND)
    if (current.version !== version) return conflict(CATEGORY_CONFLICT)
    const locked = lockedSlugReason(current.slug)
    if (locked) return conflict(`Categoria „${current.title}” nu se poate șterge. ${locked}`)

    const [productsIn] = await tx.select({ total: count() }).from(products).where(eq(products.categoryId, id))
    const [children] = await tx.select({ total: count() }).from(categories).where(eq(categories.parentId, id))
    const blocker = categoryDeleteBlocker(productsIn?.total ?? 0, children?.total ?? 0)
    if (blocker) return conflict(`Categoria „${current.title}” nu se poate șterge. ${blocker}`)

    await tx.delete(categories).where(eq(categories.id, id))
    const removedKeys = current.imageId ? await deleteUnusedFiles(tx, [current.imageId]) : []
    const { version: _version, ...snapshot } = current
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'category',
      entityId: id,
      action: 'delete',
      summary: `A șters categoria „${current.title}”.`,
      changes: Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [key, { from: value, to: null }])),
      at: ctx.now,
    })
    return ok({ id, title: current.title, removedKeys })
  }), 'categories', 'Între timp s-a pus ceva în categorie (un produs sau o subcategorie), deci nu s-a șters. Reîncarcă pagina.')
  if (!result.ok) return result
  await removeFromDisk(result.data.removedKeys, options.root)
  await revalidateCatalog(ctx.db)
  return ok({ id, title: result.data.title })
}

// ——— Poza categoriei ———

/** Pune (sau înlocuiește) poza categoriei. Poza veche se șterge dacă nu mai e folosită de nimic. */
export const setCategoryImage = async (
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

  const [existing] = await ctx.db.select({ version: categories.version }).from(categories).where(eq(categories.id, id))
  if (!existing) return notFound(NOT_FOUND)
  if (existing.version !== version) return conflict(CATEGORY_CONFLICT)

  const stored = await storePublicImage(input.bytes, options.root)
  if (!stored.ok) return stored
  const image = stored.data

  const result = await withStoredFile(
    image.storageKey,
    () =>
      ctx.db.transaction(async (tx): Promise<Result<{ fileId: number; version: number; removedKeys: string[] }>> => {
        const [current] = await tx.select().from(categories).where(eq(categories.id, id)).for('update')
        if (!current) return notFound(NOT_FOUND)
        if (current.version !== version) return conflict(CATEGORY_CONFLICT)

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
            // Gol: site-ul folosește numele categoriei, și după o redenumire.
            alt: null,
            uploadedById: actor.id,
            createdAt: ctx.now,
          })
          .returning({ id: files.id })
        const [saved] = await tx
          .update(categories)
          .set({ imageId: file!.id, version: sql`${categories.version} + 1`, updatedAt: ctx.now })
          .where(and(eq(categories.id, id), eq(categories.version, version)))
          .returning({ version: categories.version })
        if (!saved) throw new Error(CATEGORY_CONFLICT)
        const removedKeys = current.imageId ? await deleteUnusedFiles(tx, [current.imageId]) : []
        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'category',
          entityId: id,
          action: 'update',
          summary: current.imageId ? `A schimbat poza categoriei „${current.title}”.` : `A pus poză la categoria „${current.title}”.`,
          changes: { imageId: { from: current.imageId, to: file!.id } },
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

export const removeCategoryImage = async (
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
    const [current] = await tx.select().from(categories).where(eq(categories.id, id)).for('update')
    if (!current) return notFound(NOT_FOUND)
    if (current.version !== version) return conflict(CATEGORY_CONFLICT)
    if (current.imageId === null) return ok({ version, removedKeys: [] })

    const [saved] = await tx
      .update(categories)
      .set({ imageId: null, version: sql`${categories.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(categories.id, id), eq(categories.version, version)))
      .returning({ version: categories.version })
    if (!saved) throw new Error(CATEGORY_CONFLICT)
    const removedKeys = await deleteUnusedFiles(tx, [current.imageId])
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'category',
      entityId: id,
      action: 'update',
      summary: `A scos poza categoriei „${current.title}”.`,
      changes: { imageId: { from: current.imageId, to: null } },
      at: ctx.now,
    })
    return ok({ version: saved.version, removedKeys })
  })
  if (!result.ok) return result
  await removeFromDisk(result.data.removedKeys, options.root)
  if (result.data.version !== version) await revalidateCatalog(ctx.db)
  return ok({ version: result.data.version })
}
