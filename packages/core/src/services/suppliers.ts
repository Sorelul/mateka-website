/**
 * Furnizorii: lista cu căutare, un furnizor, adăugare, schimbare, ștergere.
 * E modulul-model pentru celelalte:
 * - drepturile se verifică primele (`requirePermission`), intrarea trece prin zod, id-urile prin `parseId`;
 * - schimbarea și ștergerea cer versiunea văzută (`WHERE id = ? AND version = ?`, altfel `conflict`);
 * - istoricul se scrie în aceeași tranzacție; în tranzacție, un eșec se întoarce doar înainte de prima
 *   scriere (după ea se aruncă eroare, ca totul să se anuleze);
 * - unicitatea o ține baza (index unic pe `name_key`); serviciul doar o traduce în mesaj.
 * Furnizorii nu apar pe site, deci aici nu se anunță site-ul (revalidateSite).
 */
import type { DbOrTx } from '@mateka/db'
import { products, suppliers } from '@mateka/db/schema'
import { and, asc, count, eq, like, ne, or, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { countRo } from '../format'
import {
  displayWebsite,
  emptySupplierForm,
  normalizeWebsite,
  supplierFormSchema,
  type SupplierImportSource,
} from '../forms/suppliers'
import { buildSearchText, likeContains, normalizeSearch, searchTerms, slugify } from '../search'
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

export type SupplierListItem = {
  id: number
  name: string
  website: string | null
  importSource: SupplierImportSource
  contact: string | null
  /** Câte produse sunt legate de el (inclusiv cele ascunse sau scoase din vânzare). */
  productCount: number
}

/** O pagină din listă: `total` spune câți sunt în tot, ca ecranul să nu taie lista pe tăcute. */
export type SupplierList = { items: SupplierListItem[]; total: number; limit: number }

export type Supplier = SupplierListItem & {
  notes: string | null
  version: number
  createdAt: Date
  updatedAt: Date
}

/** Câți furnizori întoarce lista deodată. Peste atât, ecranul spune „primii 500” și cere căutare. */
export const SUPPLIER_LIST_LIMIT = 500

export const SUPPLIER_CONFLICT = 'Altcineva a schimbat furnizorul între timp. Reîncarcă pagina.'
const NOT_FOUND = 'Furnizorul nu mai există. Poate l-a șters cineva între timp.'
const BAD_REFERENCE = 'Nu știm ce furnizor vrei să schimbi. Reîncarcă pagina și încearcă din nou.'

/** De câte ori se reîncearcă adăugarea când doi colegi iau aceeași adresă (slug) în aceeași clipă. */
const SLUG_ATTEMPTS = 3

/** Câmpurile pe care le schimbă omul, cu numele lor din istoric („A schimbat furnizorul X: numele, site-ul.”). */
const FIELD_LABELS = {
  name: 'numele',
  website: 'site-ul',
  importSource: 'de unde vin produsele',
  contact: 'contactul',
  notes: 'notele',
} as const

type SupplierFields = {
  name: string
  website: string | null
  importSource: SupplierImportSource
  contact: string | null
  notes: string | null
}

/**
 * Câte produse are furnizorul. Cu `$count`, nu cu `sql` scris de mână: într-un select pe un singur tabel
 * Drizzle scrie coloanele fără numele tabelului, iar în subinterogare „id” ar fi al produsului.
 */
const productCount = (db: DbOrTx) => db.$count(products, eq(products.supplierId, suppliers.id))

const listColumns = (db: DbOrTx) => ({
  id: suppliers.id,
  name: suppliers.name,
  website: suppliers.website,
  importSource: suppliers.importSource,
  contact: suppliers.contact,
  productCount: productCount(db),
})

const refSchema = z.object({ id: idSchema, version: idSchema })

/** Doar câmpurile formularului, cu valorile goale acolo unde lipsesc. */
const formInput = (input: unknown): Record<string, unknown> => {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return Object.fromEntries(
    Object.entries(emptySupplierForm).map(([key, empty]) => [key, source[key] ?? empty]),
  )
}

const readFields = (input: unknown): Result<SupplierFields> => {
  const parsed = supplierFormSchema.safeParse(formInput(input))
  if (!parsed.success) return invalidInput(parsed.error)
  const form = parsed.data
  if (!normalizeSearch(form.name)) {
    return invalid('Verifică ce e marcat cu roșu și încearcă din nou.', {
      name: 'Numele trebuie să aibă și litere sau cifre.',
    })
  }
  return ok({
    name: form.name,
    website: normalizeWebsite(form.website),
    importSource: form.importSource,
    contact: form.contact || null,
    notes: form.notes || null,
  })
}

/** Ce se scrie în bază pe lângă câmpurile omului: cheia numelui și textul de căutare. */
const derived = (fields: SupplierFields) => ({
  nameKey: normalizeSearch(fields.name),
  searchText: buildSearchText(fields.name, displayWebsite(fields.website), fields.contact),
})

/** Furnizorul care are deja numele ăsta (fără diacritice și litere mari), dacă e altul. */
const holderOfName = async (db: DbOrTx, nameKey: string, exceptId?: number): Promise<string | null> => {
  const condition = exceptId ? and(eq(suppliers.nameKey, nameKey), ne(suppliers.id, exceptId)) : eq(suppliers.nameKey, nameKey)
  const [row] = await db.select({ name: suppliers.name }).from(suppliers).where(condition).limit(1)
  return row?.name ?? null
}

/** Același nume: `conflict`, cu mesajul pe câmpul „nume” (formularul îl arată lângă câmp). */
const duplicateName = (existing: string | null): Failure =>
  fail('conflict', 'Există deja un furnizor cu numele ăsta.', {
    name: existing
      ? `Există deja „${existing}”. Schimbă numele sau deschide furnizorul existent.`
      : 'Tocmai a adăugat cineva un furnizor cu numele ăsta. Schimbă numele sau deschide furnizorul existent.',
  })

/** Partea din adresă (nu apare pe ecran): din nume, cu -2, -3 dacă e deja luată. */
const freeSlug = async (db: DbOrTx, name: string): Promise<string> => {
  const base = slugify(name) || 'furnizor'
  const taken = new Set(
    (
      await db
        .select({ slug: suppliers.slug })
        .from(suppliers)
        .where(or(eq(suppliers.slug, base), like(suppliers.slug, `${base}-%`)))
    ).map((row) => row.slug),
  )
  if (!taken.has(base)) return base
  let suffix = 2
  while (taken.has(`${base}-${suffix}`)) suffix += 1
  return `${base}-${suffix}`
}

const searchCondition = (search: string | null | undefined): SQL | undefined => {
  const terms = searchTerms(search)
  return terms.length > 0 ? and(...terms.map((term) => like(suppliers.searchText, likeContains(term)))) : undefined
}

export const listSuppliers = async (
  ctx: ServiceContext,
  input: { search?: string | null } = {},
): Promise<Result<SupplierList>> => {
  const allowed = requirePermission(ctx, 'furnizori', 'read')
  if (!allowed.ok) return allowed

  const where = searchCondition(input.search)
  const [items, totals] = await Promise.all([
    ctx.db
      .select(listColumns(ctx.db))
      .from(suppliers)
      .where(where)
      .orderBy(asc(sql`lower(${suppliers.name})`), asc(suppliers.id))
      .limit(SUPPLIER_LIST_LIMIT),
    ctx.db.select({ total: count() }).from(suppliers).where(where),
  ])
  return ok({ items, total: totals[0]?.total ?? 0, limit: SUPPLIER_LIST_LIMIT })
}

export const getSupplier = async (ctx: ServiceContext, id: unknown): Promise<Result<Supplier>> => {
  const allowed = requirePermission(ctx, 'furnizori', 'read')
  if (!allowed.ok) return allowed

  const supplierId = parseId(id)
  if (supplierId === null) return notFound(NOT_FOUND)

  const [row] = await ctx.db
    .select({
      ...listColumns(ctx.db),
      notes: suppliers.notes,
      version: suppliers.version,
      createdAt: suppliers.createdAt,
      updatedAt: suppliers.updatedAt,
    })
    .from(suppliers)
    .where(eq(suppliers.id, supplierId))
  return row ? ok(row) : notFound(NOT_FOUND)
}

export const createSupplier = async (ctx: ServiceContext, input: unknown): Promise<Result<{ id: number }>> => {
  const allowed = requirePermission(ctx, 'furnizori', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const fields = readFields(input)
  if (!fields.ok) return fields
  const extra = derived(fields.data)

  for (let attempt = 1; ; attempt += 1) {
    try {
      return await ctx.db.transaction(async (tx): Promise<Result<{ id: number }>> => {
        // Verificarea de dinainte dă mesajul cu numele existent; indexul unic prinde ce scapă (două
        // adăugări în aceeași clipă).
        const existing = await holderOfName(tx, extra.nameKey)
        if (existing) return duplicateName(existing)

        const [row] = await tx
          .insert(suppliers)
          .values({
            ...fields.data,
            ...extra,
            slug: await freeSlug(tx, fields.data.name),
            createdAt: ctx.now,
            updatedAt: ctx.now,
          })
          .returning({ id: suppliers.id })

        await writeAudit(tx, {
          actorId: actor.id,
          entity: 'supplier',
          entityId: row!.id,
          action: 'create',
          summary: `A adăugat furnizorul „${fields.data.name}”.`,
          at: ctx.now,
        })
        return ok({ id: row!.id })
      })
    } catch (error) {
      const constraint = uniqueViolation(error)
      if (constraint === 'suppliers_name_key_unique') return duplicateName(null)
      // Altcineva a luat aceeași adresă între timp: încă o dată, cu o adresă liberă.
      if (constraint === 'suppliers_slug_unique' && attempt < SLUG_ATTEMPTS) continue
      throw error
    }
  }
}

/** `input` = câmpurile formularului plus `id` și `version` (versiunea citită când s-a deschis pagina). */
export const updateSupplier = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'furnizori', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_REFERENCE)
  const { id, version } = ref.data

  const fields = readFields(input)
  if (!fields.ok) return fields
  const extra = derived(fields.data)

  try {
    return await ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
      // Rândul blocat până la sfârșitul tranzacției: două salvări simultane nu trec amândouă.
      const [current] = await tx.select().from(suppliers).where(eq(suppliers.id, id)).for('update')
      if (!current) return notFound(NOT_FOUND)
      if (current.version !== version) return conflict(SUPPLIER_CONFLICT)

      const changes = diffChanges(
        {
          name: current.name,
          website: current.website,
          importSource: current.importSource,
          contact: current.contact,
          notes: current.notes,
        },
        fields.data,
      )
      if (!changes) return ok({ id, version })

      if (extra.nameKey !== current.nameKey) {
        const existing = await holderOfName(tx, extra.nameKey, id)
        if (existing) return duplicateName(existing)
      }

      const [saved] = await tx
        .update(suppliers)
        .set({ ...fields.data, ...extra, version: sql`${suppliers.version} + 1`, updatedAt: ctx.now })
        .where(and(eq(suppliers.id, id), eq(suppliers.version, version)))
        .returning({ version: suppliers.version })
      // Cu rândul blocat nu se poate întâmpla; dacă totuși se întâmplă, nu s-a scris nimic.
      if (!saved) return conflict(SUPPLIER_CONFLICT)

      const labels = Object.keys(changes).map((key) => FIELD_LABELS[key as keyof typeof FIELD_LABELS])
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'supplier',
        entityId: id,
        action: 'update',
        summary: `A schimbat furnizorul „${fields.data.name}”: ${labels.join(', ')}.`,
        changes,
        at: ctx.now,
      })
      return ok({ id, version: saved.version })
    })
  } catch (error) {
    if (uniqueViolation(error) === 'suppliers_name_key_unique') return duplicateName(null)
    throw error
  }
}

/**
 * Șterge furnizorul. Produsele lui rămân în catalog, fără furnizor (cheia e `set null`); istoricul
 * păstrează ce date avea și ce produse erau legate de el.
 * Cere `version`: refuză dacă furnizorul s-a schimbat după ce omul a văzut confirmarea.
 */
export const deleteSupplier = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; name: string; unlinkedProducts: number }>> => {
  const allowed = requirePermission(ctx, 'furnizori', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce furnizor vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  return ctx.db.transaction(
    async (tx): Promise<Result<{ id: number; name: string; unlinkedProducts: number }>> => {
      const [current] = await tx
        .select({
          name: suppliers.name,
          website: suppliers.website,
          importSource: suppliers.importSource,
          contact: suppliers.contact,
          notes: suppliers.notes,
          version: suppliers.version,
        })
        .from(suppliers)
        .where(eq(suppliers.id, id))
        .for('update')
      if (!current) return notFound(NOT_FOUND)
      if (current.version !== version) return conflict(SUPPLIER_CONFLICT)

      // Cu furnizorul blocat, nimeni nu-i mai poate lega produse până la sfârșitul tranzacției.
      const productIds = (
        await tx.select({ id: products.id }).from(products).where(eq(products.supplierId, id)).orderBy(products.id)
      ).map((row) => row.id)

      await tx.delete(suppliers).where(eq(suppliers.id, id))

      const { version: _version, ...snapshot } = current
      const consequence =
        productIds.length === 0
          ? ''
          : productIds.length === 1
            ? ' Un produs a rămas fără furnizor.'
            : ` ${countRo(productIds.length, '', 'produse')} au rămas fără furnizor.`
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'supplier',
        entityId: id,
        action: 'delete',
        summary: `A șters furnizorul „${current.name}”.${consequence}`,
        changes: {
          ...Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [key, { from: value, to: null }])),
          productIds: { from: productIds, to: [] },
        },
        at: ctx.now,
      })
      return ok({ id, name: current.name, unlinkedProducts: productIds.length })
    },
  )
}
