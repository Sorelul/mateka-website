/**
 * Scrierea în baza nouă: conturi, categorii, mărci, furnizori, produse (cu lungimi, poze și adrese
 * vechi) și datele de pe site. Fiecare rând trece prin `resolveRow` (rows.ts): ce a fost lucrat în
 * adminul nou nu se suprascrie, iar ce s-a șters acolo nu se adaugă la loc. Rândul, copiii lui și
 * registrul se scriu în aceeași tranzacție; scrierea merge doar dacă rândul e încă versiunea citită.
 */
import type { Tx } from '@mateka/db'
import {
  brands,
  categories,
  productImages,
  productLengths,
  products,
  productSlugRedirects,
  siteSettings,
  suppliers,
  users,
} from '@mateka/db/schema'
import { eq, inArray } from 'drizzle-orm'

import type { Brand, Category, Product, SiteSetting, Supplier, User } from '../../payload-types'
import { auditKey, type CopyContext } from './context'
import {
  categoryPath,
  mapBrand,
  mapCategory,
  mapProduct,
  mapSiteSettings,
  mapSupplier,
  mapUser,
  relId,
  type MappedProduct,
} from './mapping'
import { describeDbError } from './problems'
import { assertWritten, failedWrite, guardFor, ledgerWrite, loadExisting, resolveRow, skipRow } from './rows'

// ——— Conturi ———

/**
 * Conturile: `payload-<id>`, fără parolă. Un cont făcut deja în adminul nou cu același email
 * (de exemplu primul administrator) se păstrează, iar notele colegului se leagă de el.
 */
export const copyUsers = async (ctx: CopyContext, docs: User[], write: boolean): Promise<void> => {
  const existing = await loadExisting<string>(ctx, 'users', 'user')
  const emails = await ctx.db.select({ id: users.id, email: users.email }).from(users)
  const idByEmail = new Map(emails.map((row) => [row.email.toLowerCase(), row.id]))
  const seen = new Set<string>()
  const tally = ctx.tallies.users

  for (const doc of docs) {
    const row = mapUser(doc)
    const owner = idByEmail.get(row.email)
    if (!write) {
      // Copierea conturilor nu e cerută la rularea asta: doar legăturile spre ce există deja.
      if (existing.has(row.id)) ctx.userIds.set(doc.id, row.id)
      else if (owner) ctx.userIds.set(doc.id, owner)
      continue
    }
    tally.payload += 1
    if (seen.has(row.email)) {
      ctx.problems.error('users', doc.id, 'alt cont Payload are același email (doar literele mari diferă): sărit')
      tally.skipped += 1
      continue
    }
    seen.add(row.email)
    if (owner && owner !== row.id) {
      ctx.problems.warn('users', doc.id, 'există deja un cont cu acest email în baza nouă (făcut în admin): păstrat, notele se leagă de el')
      ctx.userIds.set(doc.id, owner)
      tally.skipped += 1
      continue
    }
    const current = existing.get(row.id)
    const decision = await resolveRow(ctx, { entity: 'users', legacyId: doc.id, targetId: row.id, existing: current, source: row })
    // Rândul există (sau, la probă, ar exista) sub id-ul ăsta, dacă nu a fost șters în admin.
    if (current || decision) ctx.userIds.set(doc.id, row.id)
    if (!decision || ctx.dryRun) continue
    const ledger = ledgerWrite(ctx, 'users', doc.id, row.id, row.updatedAt)
    try {
      await ctx.db.transaction(async (tx) => {
        const { id: _id, ...set } = row
        assertWritten(
          await tx
            .insert(users)
            .values(row)
            .onConflictDoUpdate({ target: users.id, set, setWhere: guardFor(users, current) })
            .returning({ id: users.id }),
        )
        await ledger.inTx(tx)
      })
      ledger.committed()
    } catch (error) {
      failedWrite(ctx, 'users', doc.id, decision, error, describeDbError)
    }
  }
}

// ——— Categorii ———

/** Părinții înaintea copiilor. O buclă (A în B, B în A) se raportează și se sare. */
const parentsFirst = (docs: Category[], ctx: CopyContext): Category[] => {
  const ids = new Set(docs.map((doc) => doc.id))
  const placed = new Set<number>()
  const ordered: Category[] = []
  let remaining = docs
  while (remaining.length > 0) {
    const ready = remaining.filter((doc) => {
      const parent = relId(doc.parent)
      return parent === null || placed.has(parent) || !ids.has(parent)
    })
    if (ready.length === 0) {
      for (const doc of remaining) ctx.problems.error('categories', doc.id, 'categoria e într-o buclă de părinți: sărită')
      ctx.tallies.categories.skipped += remaining.length
      ctx.tallies.categories.payload += remaining.length
      break
    }
    for (const doc of ready) {
      placed.add(doc.id)
      ordered.push(doc)
    }
    remaining = remaining.filter((doc) => !placed.has(doc.id))
  }
  return ordered
}

/** Fișierul (poza, logo-ul) unei categorii sau mărci: id-ul din `files`, null dacă nu e copiat. */
const mediaFileId = (ctx: CopyContext, entity: 'categories' | 'brands', id: number, mediaId: number | null, what: string) => {
  if (mediaId === null) return null
  const fileId = ctx.fileId('media', mediaId)
  if (fileId === null) ctx.problems.warn(entity, id, `${what} media:${mediaId} nu e copiat: rămâne fără`)
  return fileId !== null && fileId > 0 ? fileId : null
}

export const copyCategories = async (ctx: CopyContext, docs: Category[]): Promise<void> => {
  const existing = await loadExisting(ctx, 'categories', 'category')
  for (const doc of parentsFirst(docs, ctx)) {
    ctx.tallies.categories.payload += 1
    const { row, imageMediaId } = mapCategory(doc, ctx.problems.for('categories', doc.id))
    const current = existing.get(doc.id)
    const decision = await resolveRow(ctx, { entity: 'categories', legacyId: doc.id, targetId: doc.id, existing: current, source: row })
    if (!decision) continue
    if (row.parentId !== null && row.parentId !== undefined && !ctx.present.categories.has(row.parentId)) {
      ctx.problems.warn('categories', doc.id, `categoria părinte ${row.parentId} nu e în baza nouă: rămâne categorie principală`)
      row.parentId = null
    }
    row.imageId = mediaFileId(ctx, 'categories', doc.id, imageMediaId, 'poza')
    if (ctx.dryRun) {
      ctx.present.categories.add(doc.id)
      continue
    }
    const ledger = ledgerWrite(ctx, 'categories', doc.id, doc.id, row.updatedAt)
    try {
      await ctx.db.transaction(async (tx) => {
        const { id: _id, ...set } = row
        assertWritten(
          await tx
            .insert(categories)
            .overridingSystemValue()
            .values(row)
            .onConflictDoUpdate({ target: categories.id, set, setWhere: guardFor(categories, current) })
            .returning({ id: categories.id }),
        )
        await ledger.inTx(tx)
      })
      ledger.committed()
      ctx.present.categories.add(doc.id)
      ctx.written.categories.add(doc.id)
    } catch (error) {
      failedWrite(ctx, 'categories', doc.id, decision, error, describeDbError)
    }
  }
}

// ——— Mărci ———

export const copyBrands = async (ctx: CopyContext, docs: Brand[]): Promise<void> => {
  const existing = await loadExisting(ctx, 'brands', 'brand')
  for (const doc of docs) {
    ctx.tallies.brands.payload += 1
    const { row, logoMediaId } = mapBrand(doc, ctx.problems.for('brands', doc.id))
    const current = existing.get(doc.id)
    const decision = await resolveRow(ctx, { entity: 'brands', legacyId: doc.id, targetId: doc.id, existing: current, source: row })
    if (!decision) continue
    row.logoId = mediaFileId(ctx, 'brands', doc.id, logoMediaId, 'logo-ul')
    if (ctx.dryRun) {
      ctx.present.brands.add(doc.id)
      continue
    }
    const ledger = ledgerWrite(ctx, 'brands', doc.id, doc.id, row.updatedAt)
    try {
      await ctx.db.transaction(async (tx) => {
        const { id: _id, ...set } = row
        assertWritten(
          await tx
            .insert(brands)
            .overridingSystemValue()
            .values(row)
            .onConflictDoUpdate({ target: brands.id, set, setWhere: guardFor(brands, current) })
            .returning({ id: brands.id }),
        )
        await ledger.inTx(tx)
      })
      ledger.committed()
      ctx.present.brands.add(doc.id)
      ctx.written.brands.add(doc.id)
    } catch (error) {
      failedWrite(ctx, 'brands', doc.id, decision, error, describeDbError)
    }
  }
}

// ——— Furnizori ———

export const copySuppliers = async (ctx: CopyContext, docs: Supplier[]): Promise<void> => {
  const existing = await loadExisting(ctx, 'suppliers', 'supplier')
  const nameKeys = new Set<string>()
  for (const doc of docs) {
    ctx.tallies.suppliers.payload += 1
    const row = mapSupplier(doc, ctx.problems.for('suppliers', doc.id))
    if (nameKeys.has(row.nameKey)) {
      ctx.problems.error('suppliers', doc.id, 'alt furnizor are același nume (fără diacritice și litere mari): sărit')
      ctx.tallies.suppliers.skipped += 1
      continue
    }
    nameKeys.add(row.nameKey)
    const current = existing.get(doc.id)
    const decision = await resolveRow(ctx, { entity: 'suppliers', legacyId: doc.id, targetId: doc.id, existing: current, source: row })
    if (!decision) continue
    if (ctx.dryRun) {
      ctx.present.suppliers.add(doc.id)
      continue
    }
    const ledger = ledgerWrite(ctx, 'suppliers', doc.id, doc.id, row.updatedAt)
    try {
      await ctx.db.transaction(async (tx) => {
        const { id: _id, ...set } = row
        assertWritten(
          await tx
            .insert(suppliers)
            .overridingSystemValue()
            .values(row)
            .onConflictDoUpdate({ target: suppliers.id, set, setWhere: guardFor(suppliers, current) })
            .returning({ id: suppliers.id }),
        )
        await ledger.inTx(tx)
      })
      ledger.committed()
      ctx.present.suppliers.add(doc.id)
      ctx.written.suppliers.add(doc.id)
    } catch (error) {
      failedWrite(ctx, 'suppliers', doc.id, decision, error, describeDbError)
    }
  }
}

// ——— Produse ———

/** Adresele de pe site ale produselor și categoriilor, pentru linkurile interne din descrieri. */
export const internalPaths = (productDocs: Product[], categoryDocs: Category[]) => {
  const byId = new Map(categoryDocs.map((category) => [category.id, category]))
  return {
    products: new Map(productDocs.filter((product) => product.slug).map((product) => [product.id, `/produs/${product.slug}`])),
    categories: new Map(categoryDocs.map((category) => [category.id, categoryPath(category, byId)])),
  }
}

export const mapAllProducts = (ctx: CopyContext, productDocs: Product[], categoryDocs: Category[], brandDocs: Brand[]) => {
  const paths = internalPaths(productDocs, categoryDocs)
  const categoriesById = new Map(categoryDocs.map((category) => [category.id, category]))
  const brandNames = new Map(brandDocs.map((brand) => [brand.id, brand.name]))
  const categoryNames = (id: number) => {
    const category = categoriesById.get(id)
    const parentId = relId(category?.parent)
    return { category: category?.title ?? null, parentCategory: parentId === null ? null : (categoriesById.get(parentId)?.title ?? null) }
  }
  const mapped = new Map<number, MappedProduct>()
  for (const doc of productDocs) {
    mapped.set(
      doc.id,
      mapProduct(doc, { categoryNames, brandName: (id) => brandNames.get(id) ?? null, paths }, ctx.problems.for('products', doc.id)),
    )
  }
  return mapped
}

/** Lungimile: rândurile existente își păstrează id-ul (stocul de mai târziu se leagă de ele). */
const syncLengths = async (tx: Tx, productId: number, lengths: number[]) => {
  const current = await tx.select().from(productLengths).where(eq(productLengths.productId, productId))
  const byLength = new Map(current.map((row) => [Number(row.lengthM), row]))
  const gone = current.filter((row) => !lengths.includes(Number(row.lengthM))).map((row) => row.id)
  if (gone.length > 0) await tx.delete(productLengths).where(inArray(productLengths.id, gone))
  for (const [position, lengthM] of lengths.entries()) {
    const old = byLength.get(lengthM)
    if (!old) await tx.insert(productLengths).values({ productId, lengthM, position })
    else if (old.position !== position) await tx.update(productLengths).set({ position }).where(eq(productLengths.id, old.id))
  }
}

export const copyProducts = async (ctx: CopyContext, mapped: Map<number, MappedProduct>): Promise<void> => {
  const existing = await loadExisting(ctx, 'products', 'product')
  for (const [id, product] of mapped) {
    ctx.tallies.products.payload += 1
    const { row } = product
    const report = ctx.problems.for('products', id)
    const current = existing.get(id)
    const decision = await resolveRow(ctx, { entity: 'products', legacyId: id, targetId: id, existing: current, source: row })
    if (!decision) continue

    if (row.categoryId !== null && row.categoryId !== undefined && !ctx.present.categories.has(row.categoryId)) {
      if (row.published) {
        skipRow(ctx, 'products', id, decision, `categoria ${row.categoryId} nu e în baza nouă, iar un produs publicat are nevoie de ea: sărit`)
        continue
      }
      report('warning', `categoria ${row.categoryId} nu e în baza nouă: produsul (nepublicat) rămâne fără categorie`)
      row.categoryId = null
    }
    if (row.brandId && !ctx.present.brands.has(row.brandId)) {
      report('warning', `marca ${row.brandId} nu e în baza nouă: rămâne fără marcă`)
      row.brandId = null
    }
    if (row.supplierId && !ctx.present.suppliers.has(row.supplierId)) {
      report('warning', `furnizorul ${row.supplierId} nu e în baza nouă: rămâne fără furnizor`)
      row.supplierId = null
    }
    const images: { productId: number; fileId: number; placement: 'gallery' | 'description'; position: number }[] = []
    for (const image of product.images) {
      const fileId = ctx.fileId('media', image.mediaId)
      if (fileId === null) report('error', `poza media:${image.mediaId} nu e copiată: legătura se sare`)
      else images.push({ productId: id, fileId, placement: image.placement, position: image.position })
    }

    if (ctx.dryRun) {
      ctx.present.products.add(id)
      ctx.written.products.add(id)
      continue
    }
    const ledger = ledgerWrite(ctx, 'products', id, id, row.updatedAt)
    try {
      await ctx.db.transaction(async (tx) => {
        const { id: _id, ...set } = row
        assertWritten(
          await tx
            .insert(products)
            .overridingSystemValue()
            .values(row)
            .onConflictDoUpdate({ target: products.id, set, setWhere: guardFor(products, current) })
            .returning({ id: products.id }),
        )
        await syncLengths(tx, id, product.lengths)
        await tx.delete(productImages).where(eq(productImages.productId, id))
        if (images.length > 0) await tx.insert(productImages).values(images)
        await ledger.inTx(tx)
      })
      ledger.committed()
      ctx.present.products.add(id)
      ctx.written.products.add(id)
    } catch (error) {
      failedWrite(ctx, 'products', id, decision, error, describeDbError)
    }
  }
}

/**
 * Adresele vechi, după ce toate produsele sunt scrise: o adresă veche e unică în toată baza, deci
 * se verifică pe toate odată (nu e slug-ul de acum al niciunui produs, nu e la două produse, nu e
 * deja la un produs pe care copierea nu l-a atins). Fiecare adresă se scrie separat: una care cade
 * ajunge în listă, iar celelalte se scriu mai departe.
 */
export const copySlugRedirects = async (ctx: CopyContext, mapped: Map<number, MappedProduct>): Promise<number> => {
  const written = [...ctx.written.products]
  // Slug-urile de acum: ale produselor scrise acum (din Payload) și ale celorlalte din baza nouă.
  const slugs = new Map<string, number>()
  for (const row of await ctx.db.select({ id: products.id, slug: products.slug }).from(products)) {
    if (!ctx.written.products.has(row.id)) slugs.set(row.slug, row.id)
  }
  for (const [id, product] of mapped) if (ctx.written.products.has(id)) slugs.set(product.row.slug, id)
  const owners = new Map(
    (await ctx.db.select().from(productSlugRedirects)).map((row) => [row.oldSlug, row.productId] as const),
  )

  const rows: (typeof productSlugRedirects.$inferInsert)[] = []
  const claimed = new Set<string>()
  for (const id of written) {
    const product = mapped.get(id)!
    for (const oldSlug of product.legacySlugs) {
      const owner = owners.get(oldSlug)
      if (slugs.has(oldSlug)) ctx.problems.error('products', id, `adresa veche „${oldSlug}” e adresa de acum a produsului ${slugs.get(oldSlug)}: sărită`)
      else if (claimed.has(oldSlug)) ctx.problems.error('products', id, `adresa veche „${oldSlug}” e și la alt produs: sărită`)
      else if (owner !== undefined && owner !== id && !ctx.written.products.has(owner)) {
        ctx.problems.error('products', id, `adresa veche „${oldSlug}” e deja la produsul ${owner} în baza nouă: sărită`)
      } else {
        claimed.add(oldSlug)
        rows.push({ oldSlug, productId: id, createdAt: product.row.createdAt })
      }
    }
  }
  if (ctx.dryRun || written.length === 0) return rows.length
  try {
    await ctx.db.delete(productSlugRedirects).where(inArray(productSlugRedirects.productId, written))
  } catch (error) {
    ctx.problems.error('products', null, `adresele vechi nu s-au putut înlocui: ${describeDbError(error)}`)
    return 0
  }
  let saved = 0
  for (const row of rows) {
    try {
      await ctx.db.insert(productSlugRedirects).values(row)
      saved += 1
    } catch (error) {
      ctx.problems.error('products', row.productId, `adresa veche „${row.oldSlug}”: ${describeDbError(error)}`)
    }
  }
  return saved
}

// ——— Datele de pe site ———

export const copySiteSettings = async (ctx: CopyContext, settings: SiteSetting): Promise<void> => {
  ctx.tallies.settings.payload += 1
  const row = mapSiteSettings(settings)
  const [current] = await ctx.db
    .select({ updatedAt: siteSettings.updatedAt, version: siteSettings.version, updatedById: siteSettings.updatedById })
    .from(siteSettings)
    .where(eq(siteSettings.id, 1))
  // Un singur rând, fără dată de creare: aceeași pentru amândouă, ca să nu pară „alt lucru”.
  const noCreatedAt = new Date(0)
  const snapshot = current && {
    createdAt: noCreatedAt,
    updatedAt: current.updatedAt,
    version: current.version,
    adminChangedAt: ctx.adminChanges.get(auditKey('site_settings', 1)) ?? null,
    editedInAdmin: current.updatedById !== null,
  }
  const decision = await resolveRow(ctx, {
    entity: 'settings',
    legacyId: 1,
    targetId: 1,
    existing: snapshot,
    source: { createdAt: noCreatedAt, updatedAt: row.updatedAt },
  })
  if (!decision || ctx.dryRun) return
  const ledger = ledgerWrite(ctx, 'settings', 1, 1, row.updatedAt)
  try {
    await ctx.db.transaction(async (tx) => {
      const { id: _id, ...set } = row
      assertWritten(
        await tx
          .insert(siteSettings)
          .values(row)
          .onConflictDoUpdate({ target: siteSettings.id, set, setWhere: guardFor(siteSettings, snapshot) })
          .returning({ id: siteSettings.id }),
      )
      await ledger.inTx(tx)
    })
    ledger.committed()
  } catch (error) {
    failedWrite(ctx, 'settings', 1, decision, error, describeDbError)
  }
}
