/**
 * Pozele din catalog: încărcarea (verificată, întoarsă după EXIF, micșorată la cel mult 2000 px și
 * făcută WebP), ordinea pozelor unui produs, textul lor și ștergerea fișierelor rămase nefolosite.
 *
 * Reguli (ARHITECTURA.md, „Fișiere”):
 * - fișierul se scrie pe disc înainte de tranzacție; dacă tranzacția cade sau refuză, se șterge;
 * - un fișier din `files` poate fi folosit de mai multe produse; se șterge (rândul și fișierul de pe
 *   disc) doar când nu mai e legat de nimic, iar de pe disc doar după ce tranzacția s-a salvat;
 * - fiecare schimbare la pozele unui produs crește versiunea produsului și scrie în istoric.
 * Doar pe server (sharp, node:fs).
 */
import type { DbOrTx } from '@mateka/db'
import {
  brands,
  categories,
  customerFiles,
  files,
  productImages,
  products,
  quoteRequestFiles,
} from '@mateka/db/schema'
import type { ProductImagePlacement } from '@mateka/db/values'
import { and, asc, eq, inArray, max } from 'drizzle-orm'
import sharp from 'sharp'
import { z } from 'zod'

import { writeAudit } from '../audit'
import { altSchema, PRODUCT_IMAGE_PLACEMENTS } from '../forms/products'
import { isActive } from '../permissions'
import {
  deleteStoredFile,
  isImageMimeType,
  MAX_FILE_BYTES,
  saveFile,
  sniffMimeType,
  type AllowedMimeType,
} from '../storage'
import {
  conflict,
  fieldErrors,
  forbidden,
  idSchema,
  invalid,
  notFound,
  ok,
  parseId,
  requirePermission,
  type Result,
  type ServiceContext,
} from './context'
import {
  bumpProductVersion,
  lockProduct,
  PRODUCT_CONFLICT,
  PRODUCT_NOT_FOUND,
  revalidateCatalog,
} from './products-shared'

/** Latura cea mai lungă a unei poze salvate. */
export const IMAGE_MAX_SIDE = 2000
const WEBP_QUALITY = 82

export const IMAGE_TOO_BIG = 'Poza e prea mare: cel mult 10 MB. Alege una mai mică.'
export const NOT_AN_IMAGE = 'Se pot încărca doar poze: JPG, PNG, WEBP, GIF sau AVIF.'
const UNREADABLE = 'N-am putut citi poza. Încearcă altă poză sau salveaz-o întâi ca JPG.'
const HEIC_UNREADABLE =
  'Poza e în format HEIC. Trimite-o ca JPEG (pe iPhone: Setări › Cameră › Formate › „Cel mai compatibil”).'

const IMAGE_NOT_LINKED = 'Poza nu mai e la produs. Poate a scos-o cineva între timp. Reîncarcă pagina.'

export type ConvertedImage = { bytes: Buffer; width: number; height: number }

const imageError = (message: string) => invalid(message, { file: message })

/**
 * Verifică poza după primii octeți (nu după ce spune browserul): JPG, PNG, WEBP, GIF, AVIF și HEIC/HEIF
 * (HEIC doar dacă sharp de pe server îl poate citi). PDF-urile, documentele și restul sunt refuzate.
 */
export const checkImage = (bytes: Uint8Array): Result<AllowedMimeType> => {
  if (bytes.byteLength === 0) return imageError('Fișierul e gol. Alege altă poză.')
  if (bytes.byteLength > MAX_FILE_BYTES) return imageError(IMAGE_TOO_BIG)
  const sniffed = sniffMimeType(bytes)
  if (!sniffed || !isImageMimeType(sniffed)) return imageError(NOT_AN_IMAGE)
  return ok(sniffed)
}

/** Poza întoarsă după EXIF, micșorată la cel mult 2000 px pe latura mare (niciodată mărită) și făcută WebP. */
export const convertImage = async (bytes: Uint8Array): Promise<Result<ConvertedImage>> => {
  const checked = checkImage(bytes)
  if (!checked.ok) return checked
  try {
    const { data, info } = await sharp(bytes, { limitInputPixels: 120_000_000 })
      .autoOrient()
      .resize({ width: IMAGE_MAX_SIDE, height: IMAGE_MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer({ resolveWithObject: true })
    return ok({ bytes: data, width: info.width, height: info.height })
  } catch {
    return imageError(checked.data.startsWith('image/hei') ? HEIC_UNREADABLE : UNREADABLE)
  }
}

export type StoredImage = { storageKey: string; sizeBytes: number; width: number; height: number }

/** Convertește și scrie poza în `public/` (fără rând în `files`: îl scrie serviciul, în tranzacția lui). */
export const storePublicImage = async (bytes: Uint8Array, root?: string): Promise<Result<StoredImage>> => {
  const converted = await convertImage(bytes)
  if (!converted.ok) return converted
  const saved = await saveFile({ visibility: 'public', bytes: converted.data.bytes, mimeType: 'image/webp' }, root)
  if (!saved.ok) return saved
  return ok({
    storageKey: saved.data.storageKey,
    sizeBytes: saved.data.sizeBytes,
    width: converted.data.width,
    height: converted.data.height,
  })
}

/** Numele cu care a venit poza, cu extensia nouă („poza.jpg” → „poza.webp”). */
export const webpName = (originalName: string): string => {
  // Doar numele, fără folder și fără extensia veche.
  const base = (originalName.split(/[\\/]/).pop() ?? '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .replace(/[\u0000-\u001f]/g, '')
    .trim()
    .slice(0, 150)
  return `${base || 'poza'}.webp`
}

/**
 * Scoate din `files` fișierele care nu mai sunt legate de nimic (poze de produs, categorii, mărci,
 * fișiere de clienți și de cereri) și întoarce cheile lor, ca fișierele să fie șterse de pe disc după
 * ce tranzacția s-a salvat (`removeFromDisk`).
 */
export const deleteUnusedFiles = async (tx: DbOrTx, fileIds: number[]): Promise<string[]> => {
  const ids = [...new Set(fileIds)]
  if (ids.length === 0) return []
  // Blocate: nimeni nu le poate lega de altceva până la sfârșitul tranzacției.
  const rows = await tx
    .select({ id: files.id, storageKey: files.storageKey })
    .from(files)
    .where(inArray(files.id, ids))
    .for('update')
  // Pe rând, nu în paralel: o tranzacție are o singură conexiune.
  const usages = [
    () => tx.selectDistinct({ id: productImages.fileId }).from(productImages).where(inArray(productImages.fileId, ids)),
    () => tx.selectDistinct({ id: categories.imageId }).from(categories).where(inArray(categories.imageId, ids)),
    () => tx.selectDistinct({ id: brands.logoId }).from(brands).where(inArray(brands.logoId, ids)),
    () => tx.selectDistinct({ id: customerFiles.fileId }).from(customerFiles).where(inArray(customerFiles.fileId, ids)),
    () => tx.selectDistinct({ id: quoteRequestFiles.fileId }).from(quoteRequestFiles).where(inArray(quoteRequestFiles.fileId, ids)),
  ]
  const used = new Set<number | null>()
  for (const usage of usages) for (const row of await usage()) used.add(row.id)
  const unused = rows.filter((row) => !used.has(row.id))
  if (unused.length === 0) return []
  await tx.delete(files).where(
    inArray(
      files.id,
      unused.map((row) => row.id),
    ),
  )
  return unused.map((row) => row.storageKey)
}

/** Șterge fișierele de pe disc după ce tranzacția s-a salvat. Nu aruncă: un fișier rămas nu strică nimic. */
export const removeFromDisk = async (storageKeys: string[], root?: string): Promise<void> => {
  for (const key of storageKeys) {
    try {
      await deleteStoredFile(key, root)
    } catch (error) {
      console.error(`[poze] N-am putut șterge ${key} de pe disc:`, error instanceof Error ? error.message : error)
    }
  }
}

/**
 * Rulează `work` (tranzacția care leagă fișierul) și șterge fișierul de pe disc dacă tranzacția
 * refuză sau cade, ca pe disc să nu rămână fișiere fără rând în `files`.
 */
export const withStoredFile = async <T>(
  storageKey: string,
  work: () => Promise<Result<T>>,
  root?: string,
): Promise<Result<T>> => {
  let result: Result<T>
  try {
    result = await work()
  } catch (error) {
    await removeFromDisk([storageKey], root)
    throw error
  }
  if (!result.ok) await removeFromDisk([storageKey], root)
  return result
}

// ——— Servirea în admin ———

export type PublicImage = { id: number; storageKey: string; mimeType: string; sizeBytes: number; originalName: string }

/** O poză publică, pentru `/poze/[id]` din admin: o vede orice coleg activ. */
export const getPublicImage = async (ctx: ServiceContext, id: unknown): Promise<Result<PublicImage>> => {
  if (!ctx.actor || !isActive(ctx.actor)) return forbidden('Nu mai ești în cont. Intră din nou.')
  const fileId = parseId(id)
  if (fileId === null) return notFound('Poza nu există.')
  const [row] = await ctx.db
    .select({
      id: files.id,
      storageKey: files.storageKey,
      mimeType: files.mimeType,
      sizeBytes: files.sizeBytes,
      originalName: files.originalName,
    })
    .from(files)
    .where(and(eq(files.id, fileId), eq(files.visibility, 'public')))
  return row ? ok(row) : notFound('Poza nu există.')
}

// ——— Pozele unui produs ———

const placementSchema = z.enum(PRODUCT_IMAGE_PLACEMENTS)

const imageRefSchema = z.object({
  productId: idSchema,
  version: idSchema,
  placement: placementSchema,
  fileId: idSchema,
})

const BAD_IMAGE_REFERENCE = 'Nu știm la ce poză te referi. Reîncarcă pagina și încearcă din nou.'

const linksOf = (tx: DbOrTx, productId: number, placement: ProductImagePlacement) =>
  tx
    .select({ fileId: productImages.fileId, position: productImages.position })
    .from(productImages)
    .where(and(eq(productImages.productId, productId), eq(productImages.placement, placement)))
    .orderBy(asc(productImages.position), asc(productImages.fileId))

/** Pune pozițiile 0, 1, 2… în ordinea dată. */
const renumber = async (tx: DbOrTx, productId: number, placement: ProductImagePlacement, order: number[]) => {
  for (const [position, fileId] of order.entries()) {
    await tx
      .update(productImages)
      .set({ position })
      .where(
        and(
          eq(productImages.productId, productId),
          eq(productImages.placement, placement),
          eq(productImages.fileId, fileId),
        ),
      )
  }
}

const where = (placement: ProductImagePlacement) => (placement === 'gallery' ? '' : ' sub descriere')

export type AddProductImageInput = {
  productId: unknown
  version: unknown
  placement: unknown
  bytes: Uint8Array
  originalName: string
}

/** Adaugă o poză la sfârșitul galeriei (sau al grilei de sub descriere). Întoarce versiunea nouă a produsului. */
export const addProductImage = async (
  ctx: ServiceContext,
  input: AddProductImageInput,
  options: { root?: string } = {},
): Promise<Result<{ fileId: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'produse', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = z.object({ productId: idSchema, version: idSchema, placement: placementSchema }).safeParse(input)
  if (!ref.success) return invalid('Nu știm la ce produs să punem poza. Reîncarcă pagina și încearcă din nou.')
  const { productId, version, placement } = ref.data

  // Înainte de lucrul greu (conversia): produsul există și nu s-a schimbat.
  const [existing] = await ctx.db.select({ version: products.version }).from(products).where(eq(products.id, productId))
  if (!existing) return notFound(PRODUCT_NOT_FOUND)
  if (existing.version !== version) return conflict(PRODUCT_CONFLICT)

  const stored = await storePublicImage(input.bytes, options.root)
  if (!stored.ok) return stored
  const image = stored.data

  const result = await withStoredFile(
    image.storageKey,
    () =>
      ctx.db.transaction(async (tx): Promise<Result<{ fileId: number; version: number; slug: string }>> => {
        const locked = await lockProduct(tx, productId, version)
        if (!locked.ok) return locked
        const product = locked.data

        const [last] = await tx
          .select({ position: max(productImages.position) })
          .from(productImages)
          .where(and(eq(productImages.productId, productId), eq(productImages.placement, placement)))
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
            // Gol: site-ul folosește numele produsului (și după o redenumire). Se poate scrie din „Text”.
            alt: null,
            uploadedById: actor.id,
            createdAt: ctx.now,
          })
          .returning({ id: files.id })
        await tx.insert(productImages).values({
          productId,
          fileId: file!.id,
          placement,
          position: last?.position === null || last?.position === undefined ? 0 : last.position + 1,
        })
        const newVersion = await bumpProductVersion(tx, productId, version, ctx.now)
        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'product',
          entityId: productId,
          action: 'update',
          summary: `A adăugat o poză${where(placement)}.`,
          changes: { images: { from: null, to: { added: file!.id, placement } } },
          at: ctx.now,
        })
        return ok({ fileId: file!.id, version: newVersion, slug: product.slug })
      }),
    options.root,
  )
  if (!result.ok) return result
  await revalidateCatalog(ctx.db, [result.data.slug])
  return ok({ fileId: result.data.fileId, version: result.data.version })
}

export type MoveDirection = 'up' | 'down' | 'first'

/** Mută o poză cu un loc mai sus, mai jos sau pe primul loc (în galerie, prima apare în catalog). */
export const moveProductImage = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'produse', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = imageRefSchema.extend({ to: z.enum(['up', 'down', 'first']) }).safeParse(input)
  if (!parsed.success) return invalid(BAD_IMAGE_REFERENCE)
  const { productId, version, placement, fileId, to } = parsed.data

  const result = await ctx.db.transaction(async (tx): Promise<Result<{ version: number; slug: string }>> => {
    const locked = await lockProduct(tx, productId, version)
    if (!locked.ok) return locked

    const order = (await linksOf(tx, productId, placement)).map((link) => link.fileId)
    const index = order.indexOf(fileId)
    if (index === -1) return notFound(IMAGE_NOT_LINKED)
    const target = to === 'first' ? 0 : to === 'up' ? Math.max(0, index - 1) : Math.min(order.length - 1, index + 1)
    if (target === index) return ok({ version, slug: locked.data.slug })

    order.splice(index, 1)
    order.splice(target, 0, fileId)
    await renumber(tx, productId, placement, order)
    const newVersion = await bumpProductVersion(tx, productId, version, ctx.now)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'product',
      entityId: productId,
      action: 'update',
      summary:
        placement === 'gallery' && target === 0 ? 'A ales altă poză principală.' : `A schimbat ordinea pozelor${where(placement)}.`,
      changes: { images: { from: { fileId, position: index, placement }, to: { fileId, position: target, placement } } },
      at: ctx.now,
    })
    return ok({ version: newVersion, slug: locked.data.slug })
  })
  if (!result.ok) return result
  if (result.data.version !== version) await revalidateCatalog(ctx.db, [result.data.slug])
  return ok({ version: result.data.version })
}

/**
 * Scoate o poză de la produs. Fișierul se șterge (din `files` și de pe disc) doar dacă nu mai e folosit
 * de nimic altceva (aceeași poză poate fi la mai multe produse).
 */
export const removeProductImage = async (
  ctx: ServiceContext,
  input: unknown,
  options: { root?: string } = {},
): Promise<Result<{ version: number; fileDeleted: boolean }>> => {
  const allowed = requirePermission(ctx, 'produse', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = imageRefSchema.safeParse(input)
  if (!parsed.success) return invalid(BAD_IMAGE_REFERENCE)
  const { productId, version, placement, fileId } = parsed.data

  const result = await ctx.db.transaction(
    async (tx): Promise<Result<{ version: number; slug: string; removedKeys: string[] }>> => {
      const locked = await lockProduct(tx, productId, version)
      if (!locked.ok) return locked

      const order = (await linksOf(tx, productId, placement)).map((link) => link.fileId)
      if (!order.includes(fileId)) return notFound(IMAGE_NOT_LINKED)

      await tx
        .delete(productImages)
        .where(
          and(
            eq(productImages.productId, productId),
            eq(productImages.placement, placement),
            eq(productImages.fileId, fileId),
          ),
        )
      await renumber(
        tx,
        productId,
        placement,
        order.filter((id) => id !== fileId),
      )
      const removedKeys = await deleteUnusedFiles(tx, [fileId])
      const newVersion = await bumpProductVersion(tx, productId, version, ctx.now)
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'product',
        entityId: productId,
        action: 'update',
        summary: `A scos o poză${where(placement)}.`,
        changes: { images: { from: { removed: fileId, placement }, to: null } },
        at: ctx.now,
      })
      return ok({ version: newVersion, slug: locked.data.slug, removedKeys })
    },
  )
  if (!result.ok) return result
  await removeFromDisk(result.data.removedKeys, options.root)
  await revalidateCatalog(ctx.db, [result.data.slug])
  return ok({ version: result.data.version, fileDeleted: result.data.removedKeys.length > 0 })
}

/**
 * Textul alternativ al unei poze (ce se vede în ea, pentru Google și cititoare de ecran). Textul e al
 * fișierului, deci se schimbă la toate produsele care folosesc aceeași poză.
 */
export const updateImageAlt = async (ctx: ServiceContext, input: unknown): Promise<Result<{ version: number }>> => {
  const allowed = requirePermission(ctx, 'produse', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const parsed = z
    .object({ productId: idSchema, version: idSchema, fileId: idSchema, alt: altSchema })
    .safeParse(input)
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error)
    if (fields.alt) return invalid(fields.alt, { alt: fields.alt })
    return invalid(BAD_IMAGE_REFERENCE)
  }
  const { productId, version, fileId } = parsed.data
  const alt = parsed.data.alt || null

  const result = await ctx.db.transaction(async (tx): Promise<Result<{ version: number; slug: string }>> => {
    const locked = await lockProduct(tx, productId, version)
    if (!locked.ok) return locked

    const [link] = await tx
      .select({ alt: files.alt })
      .from(productImages)
      .innerJoin(files, eq(files.id, productImages.fileId))
      .where(and(eq(productImages.productId, productId), eq(productImages.fileId, fileId)))
      .limit(1)
    if (!link) return notFound(IMAGE_NOT_LINKED)
    if ((link.alt ?? null) === alt) return ok({ version, slug: locked.data.slug })

    await tx.update(files).set({ alt }).where(eq(files.id, fileId))
    const newVersion = await bumpProductVersion(tx, productId, version, ctx.now)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'product',
      entityId: productId,
      action: 'update',
      summary: 'A schimbat textul unei poze (ce se vede în ea).',
      changes: { alt: { from: link.alt, to: alt } },
      at: ctx.now,
    })
    return ok({ version: newVersion, slug: locked.data.slug })
  })
  if (!result.ok) return result
  if (result.data.version !== version) await revalidateCatalog(ctx.db, [result.data.slug])
  return ok({ version: result.data.version })
}
