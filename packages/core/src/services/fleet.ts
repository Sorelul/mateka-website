/**
 * Mașinile firmei și actele lor (ITP, RCA, CASCO, rovinietă, ISCIR, altele), ca Furnizori:
 * - drepturile la `flota` se verifică primele: „Vede” lista, „Adaugă” o mașină sau un act nou,
 *   „Modifică” datele, kilometrii, reînnoirea, „Nu se mai reînnoiește” și scoaterea din folosință,
 *   „Șterge” o mașină sau un act;
 * - schimbarea și ștergerea cer versiunea văzută (a mașinii sau a actului), altfel `conflict`;
 * - istoricul (`vehicle`, entityId = mașina) se scrie în aceeași tranzacție, și pentru acte;
 * - numărul de înmatriculare e unic printre mașinile în folosință (index unic pe `plate_key`).
 *
 * Fiecare reînnoire e un act nou; actul de acum al unei serii (mașină, fel, `labelKey`) e cel cu ultima
 * zi cea mai târzie. Orice scriere pe acte blochează întâi mașina (`FOR UPDATE`), ca două reînnoiri sau
 * o reînnoire și „Nu se mai reînnoiește” să nu se calce. Termenele se socotesc pe ziua din București.
 * Mașinile nu apar pe site, deci aici nu se anunță site-ul.
 */
import type { DbOrTx } from '@mateka/db'
import { users, vehicleDocuments, vehicles } from '@mateka/db/schema'
import type { AuditChanges } from '@mateka/db/values'
import { and, asc, count, desc, eq, inArray, isNotNull, isNull, like, ne, sql, type SQL } from 'drizzle-orm'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import { countRo, formatLei } from '../format'
import {
  displayPlate,
  documentFormSchema,
  documentTitle,
  emptyDocumentForm,
  emptyVehicleForm,
  formatKm,
  groupPapers,
  kmFormSchema,
  missingPapers,
  newVehicleFormSchema,
  normalizePlate,
  paperChips,
  parseCost,
  parseKm,
  parseYear,
  urgencyOf,
  compareUrgency,
  VEHICLE_KIND_LABELS,
  vehicleFormSchema,
  vehicleLabel,
  type PaperChip,
  type PaperLike,
  type PaperSeries,
  type Urgency,
  type VehicleDocumentKind,
  type VehicleKind,
} from '../forms/fleet'
import { bucharestDay, farFutureMessage, formatDay, isFarFuture, parseDayInput, type Day } from '../forms/fleet-dates'
import { buildSearchText, likeContains, normalizeSearch, searchTerms } from '../search'
import {
  conflict,
  fail,
  forbidden,
  idSchema,
  invalid,
  invalidInput,
  notFound,
  ok,
  parseId,
  requirePermission,
  uniqueViolation,
  type Actor,
  type Failure,
  type Result,
  type ServiceContext,
} from './context'

// ——— Ce întorc serviciile ———

export type VehicleListItem = {
  id: number
  plate: string | null
  name: string | null
  /** „TL 12 ABC · Duba mare”. */
  label: string
  kind: VehicleKind
  brand: string | null
  model: string | null
  archived: boolean
  /** Bulinele actelor: „ITP până la 12.03.2027”, „RCA lipsește”. Goale la o mașină scoasă din folosință. */
  chips: PaperChip[]
  urgency: Urgency
}

export type VehicleList = {
  items: VehicleListItem[]
  total: number
  limit: number
  /** Ziua din București după care s-au socotit termenele. */
  today: Day
  /** Câte acte au expirat, expiră curând sau lipsesc, la mașinile din listă aflate în folosință. */
  counts: { expired: number; soon: number; missing: number }
}

export type VehicleDocument = PaperLike & {
  vehicleId: number
  validFrom: Day | null
  reference: string | null
  provider: string | null
  costBani: number | null
  note: string | null
  /** Cine l-a scris în admin. */
  createdByName: string | null
  version: number
  createdAt: Date
  updatedAt: Date
}

export type VehicleDetails = {
  id: number
  plate: string | null
  name: string | null
  label: string
  kind: VehicleKind
  brand: string | null
  model: string | null
  year: number | null
  vin: string | null
  km: number | null
  kmUpdatedAt: Date | null
  note: string | null
  archivedAt: Date | null
  version: number
  createdAt: Date
  updatedAt: Date
  /** Actele pe serii, cu actul de acum primul. */
  series: PaperSeries<VehicleDocument>[]
  /** Actele așteptate care lipsesc (goale la o mașină scoasă din folosință). */
  missing: VehicleDocumentKind[]
  chips: PaperChip[]
  today: Day
}

/** Câte mașini întoarce lista deodată; peste atât, ecranul spune „se văd primele 500”. */
export const VEHICLE_LIST_LIMIT = 500

/**
 * Câte mașini se citesc ca să se afle cele mai urgente, înainte de tăierea la VEHICLE_LIST_LIMIT. O firmă
 * are zeci de mașini; plafonul doar oprește o listă scăpată de sub control.
 */
const VEHICLE_SCAN_LIMIT = 5000

export const VEHICLE_CONFLICT = 'Altcineva a schimbat mașina între timp. Reîncarcă pagina.'
export const DOCUMENT_CONFLICT = 'Altcineva a schimbat actul între timp. Reîncarcă pagina.'
const VEHICLE_NOT_FOUND = 'Mașina nu mai există. Poate a șters-o cineva între timp.'
const DOCUMENT_NOT_FOUND = 'Actul nu mai există. Poate l-a șters cineva între timp. Reîncarcă pagina.'
const BAD_VEHICLE = 'Nu știm ce mașină vrei să schimbi (sau ce variantă ai văzut). Reîncarcă pagina.'
const BAD_DOCUMENT = 'Nu știm ce act vrei să schimbi (sau ce variantă ai văzut). Reîncarcă pagina.'

/** Câmpurile mașinii, cu numele lor din istoric („A schimbat mașina X: numărul, marca.”). */
const VEHICLE_FIELD_LABELS = {
  kind: 'felul',
  plate: 'numărul',
  name: 'numele',
  brand: 'marca',
  model: 'modelul',
  year: 'anul',
  vin: 'seria de șasiu',
  note: 'nota',
} as const

type VehicleFields = {
  kind: VehicleKind
  plate: string | null
  name: string | null
  brand: string | null
  model: string | null
  year: number | null
  vin: string | null
  note: string | null
}

type DocumentFields = {
  label: string | null
  labelKey: string | null
  validFrom: Day | null
  validUntil: Day
  reference: string | null
  provider: string | null
  costBani: number | null
  note: string | null
}

const refSchema = z.object({ id: idSchema, version: idSchema })

/** Doar câmpurile formularului, cu valorile goale acolo unde lipsesc. */
const formInput = (input: unknown, empty: Record<string, unknown>): Record<string, unknown> => {
  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  return Object.fromEntries(Object.entries(empty).map(([key, value]) => [key, source[key] ?? value]))
}

const orNull = (value: string): string | null => value || null

// ——— Citirea formularelor ———

const vehicleFields = (form: z.output<typeof vehicleFormSchema>): VehicleFields => {
  const plate = normalizePlate(form.plate) ? displayPlate(form.plate) : null
  return {
    kind: form.kind,
    plate,
    name: orNull(form.name.replace(/\s+/g, ' ')),
    brand: orNull(form.brand),
    model: orNull(form.model),
    year: form.year ? parseYear(form.year) : null,
    vin: orNull(form.vin.toUpperCase()),
    note: orNull(form.note),
  }
}

const readVehicle = (input: unknown): Result<VehicleFields> => {
  const { km: _km, ...empty } = emptyVehicleForm
  const parsed = vehicleFormSchema.safeParse(formInput(input, empty))
  return parsed.success ? ok(vehicleFields(parsed.data)) : invalidInput(parsed.error)
}

const readNewVehicle = (input: unknown): Result<VehicleFields & { km: number | null }> => {
  const parsed = newVehicleFormSchema.safeParse(formInput(input, emptyVehicleForm))
  if (!parsed.success) return invalidInput(parsed.error)
  return ok({ ...vehicleFields(parsed.data), km: parsed.data.km ? parseKm(parsed.data.km) : null })
}

/** Ce se scrie în bază pe lângă câmpurile omului: cheia numărului și textul de căutare. */
const derived = (fields: VehicleFields) => {
  const plateKey = fields.plate ? normalizePlate(fields.plate) : null
  return {
    plateKey,
    searchText: buildSearchText(
      fields.plate,
      plateKey,
      fields.name,
      fields.brand,
      fields.model,
      VEHICLE_KIND_LABELS[fields.kind],
      fields.vin,
    ),
  }
}

const readDocument = (input: unknown): Result<DocumentFields & { kind: VehicleDocumentKind }> => {
  const parsed = documentFormSchema.safeParse(formInput(input, emptyDocumentForm()))
  if (!parsed.success) return invalidInput(parsed.error)
  const form = parsed.data
  const label = form.kind === 'altul' ? form.label.replace(/\s+/g, ' ') : null
  return ok({
    kind: form.kind,
    label,
    labelKey: label ? normalizeSearch(label) : null,
    validFrom: form.validFrom ? parseDayInput(form.validFrom) : null,
    validUntil: parseDayInput(form.validUntil)!,
    reference: orNull(form.reference),
    provider: orNull(form.provider),
    costBani: form.cost ? parseCost(form.cost) : null,
    note: orNull(form.note),
  })
}

// ——— Ajutoare ———

/** Mașina în folosință care are deja numărul ăsta, dacă e alta. */
const holderOfPlate = async (db: DbOrTx, plateKey: string, exceptId?: number): Promise<{ plate: string | null } | null> => {
  const conditions = [eq(vehicles.plateKey, plateKey), isNull(vehicles.archivedAt)]
  if (exceptId) conditions.push(ne(vehicles.id, exceptId))
  const [row] = await db
    .select({ plate: vehicles.plate })
    .from(vehicles)
    .where(and(...conditions))
    .limit(1)
  return row ?? null
}

const plateMessage = (plate: string) => `Mai e o mașină în folosință cu numărul ${plate}.`

/** Același număr: `conflict`, cu mesajul pe câmpul „număr” (formularul îl arată lângă câmp). */
const duplicatePlate = (plate: string): Failure =>
  fail('conflict', plateMessage(plate), {
    plate: `${plateMessage(plate)} Deschide-o pe aceea sau scoate-o întâi din folosință.`,
  })

const searchCondition = (search: string | null | undefined): SQL | undefined => {
  const terms = searchTerms(search)
  return terms.length > 0 ? and(...terms.map((term) => like(vehicles.searchText, likeContains(term)))) : undefined
}

/** Seria unui act: aceeași mașină, același fel și aceeași etichetă (la „altul”). */
const seriesWhere = (vehicleId: number, kind: VehicleDocumentKind, labelKey: string | null) =>
  and(
    eq(vehicleDocuments.vehicleId, vehicleId),
    eq(vehicleDocuments.kind, kind),
    labelKey === null ? isNull(vehicleDocuments.labelKey) : eq(vehicleDocuments.labelKey, labelKey),
  )

const paperColumns = {
  id: vehicleDocuments.id,
  vehicleId: vehicleDocuments.vehicleId,
  kind: vehicleDocuments.kind,
  label: vehicleDocuments.label,
  labelKey: vehicleDocuments.labelKey,
  validUntil: vehicleDocuments.validUntil,
  closedAt: vehicleDocuments.closedAt,
}

/**
 * Actul de acum al fiecărei serii, pentru mașinile date: pe (mașină, fel, etichetă), cel cu ultima zi
 * cea mai târzie și, la egalitate, cel scris ultimul. Îl folosesc lista și „De făcut azi”.
 */
export const currentPapers = async (
  db: DbOrTx,
  vehicleIds: readonly number[],
): Promise<Map<number, (PaperLike & { vehicleId: number })[]>> => {
  const byVehicle = new Map<number, (PaperLike & { vehicleId: number })[]>()
  if (vehicleIds.length === 0) return byVehicle
  const rows = await db
    .selectDistinctOn([vehicleDocuments.vehicleId, vehicleDocuments.kind, vehicleDocuments.labelKey], paperColumns)
    .from(vehicleDocuments)
    .where(inArray(vehicleDocuments.vehicleId, [...vehicleIds]))
    .orderBy(
      vehicleDocuments.vehicleId,
      vehicleDocuments.kind,
      vehicleDocuments.labelKey,
      desc(vehicleDocuments.validUntil),
      desc(vehicleDocuments.id),
    )
  for (const row of rows) byVehicle.set(row.vehicleId, [...(byVehicle.get(row.vehicleId) ?? []), row])
  return byVehicle
}

/** Mașina blocată până la sfârșitul tranzacției (toate scrierile pe acte trec pe aici). */
const lockVehicle = async (tx: DbOrTx, id: number) => {
  const [row] = await tx.select().from(vehicles).where(eq(vehicles.id, id)).for('update')
  return row ?? null
}

/** Actul, cu mașina lui blocată întâi (aceeași ordine a blocajelor peste tot: mașina, apoi actul). */
const lockDocument = async (tx: DbOrTx, id: number) => {
  const [owner] = await tx
    .select({ vehicleId: vehicleDocuments.vehicleId })
    .from(vehicleDocuments)
    .where(eq(vehicleDocuments.id, id))
  if (!owner) return null
  const vehicle = await lockVehicle(tx, owner.vehicleId)
  if (!vehicle) return null
  const [document] = await tx.select().from(vehicleDocuments).where(eq(vehicleDocuments.id, id)).for('update')
  return document ? { vehicle, document } : null
}

/** Actul de acum al seriei (după blocarea mașinii). */
const latestInSeries = async (tx: DbOrTx, vehicleId: number, kind: VehicleDocumentKind, labelKey: string | null) => {
  const [row] = await tx
    .select({ id: vehicleDocuments.id })
    .from(vehicleDocuments)
    .where(seriesWhere(vehicleId, kind, labelKey))
    .orderBy(desc(vehicleDocuments.validUntil), desc(vehicleDocuments.id))
    .limit(1)
  return row?.id ?? null
}

const documentSnapshot = (document: typeof vehicleDocuments.$inferSelect) => ({
  id: document.id,
  kind: document.kind,
  label: document.label,
  validFrom: document.validFrom,
  validUntil: document.validUntil,
  reference: document.reference,
  provider: document.provider,
  costBani: document.costBani,
  note: document.note,
  closedAt: document.closedAt,
})

const quoted = (vehicle: { plate: string | null; name: string | null }) => `„${vehicleLabel(vehicle)}”`

// ——— Lista și o mașină ———

export const listVehicles = async (
  ctx: ServiceContext,
  input: { search?: string | null; archived?: boolean } = {},
): Promise<Result<VehicleList>> => {
  const allowed = requirePermission(ctx, 'flota', 'read')
  if (!allowed.ok) return allowed

  const where = and(input.archived ? undefined : isNull(vehicles.archivedAt), searchCondition(input.search))
  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: vehicles.id,
        plate: vehicles.plate,
        name: vehicles.name,
        kind: vehicles.kind,
        brand: vehicles.brand,
        model: vehicles.model,
        archivedAt: vehicles.archivedAt,
      })
      .from(vehicles)
      .where(where)
      .orderBy(asc(sql`${vehicles.archivedAt} IS NOT NULL`), asc(vehicles.id))
      // Urgența se socotește pe toate mașinile găsite; lista se taie abia după ordonare.
      .limit(VEHICLE_SCAN_LIMIT),
    ctx.db.select({ total: count() }).from(vehicles).where(where),
  ])

  const today = bucharestDay(ctx.now)
  const papers = await currentPapers(
    ctx.db,
    rows.map((row) => row.id),
  )
  const all = rows.map(({ archivedAt, ...row }): VehicleListItem => {
    const archived = archivedAt !== null
    const chips = paperChips({ kind: row.kind, archived }, groupPapers(papers.get(row.id) ?? [], today))
    return { ...row, label: vehicleLabel(row), archived, chips, urgency: urgencyOf(chips) }
  })
  all.sort(
    (a, b) =>
      Number(a.archived) - Number(b.archived) ||
      compareUrgency(a.urgency, b.urgency) ||
      a.label.localeCompare(b.label, 'ro'),
  )

  const counts = { expired: 0, soon: 0, missing: 0 }
  for (const chip of all.flatMap((item) => item.chips)) {
    if (chip.state === 'expired') counts.expired += 1
    else if (chip.state === 'soon') counts.soon += 1
    else if (chip.state === 'missing') counts.missing += 1
  }
  return ok({ items: all.slice(0, VEHICLE_LIST_LIMIT), total: totals[0]?.total ?? 0, limit: VEHICLE_LIST_LIMIT, today, counts })
}

export const getVehicle = async (ctx: ServiceContext, id: unknown): Promise<Result<VehicleDetails>> => {
  const allowed = requirePermission(ctx, 'flota', 'read')
  if (!allowed.ok) return allowed

  const vehicleId = parseId(id)
  if (vehicleId === null) return notFound(VEHICLE_NOT_FOUND)

  const [row] = await ctx.db.select().from(vehicles).where(eq(vehicles.id, vehicleId))
  if (!row) return notFound(VEHICLE_NOT_FOUND)

  const documents: VehicleDocument[] = await ctx.db
    .select({
      ...paperColumns,
      validFrom: vehicleDocuments.validFrom,
      reference: vehicleDocuments.reference,
      provider: vehicleDocuments.provider,
      costBani: vehicleDocuments.costBani,
      note: vehicleDocuments.note,
      createdByName: users.name,
      version: vehicleDocuments.version,
      createdAt: vehicleDocuments.createdAt,
      updatedAt: vehicleDocuments.updatedAt,
    })
    .from(vehicleDocuments)
    .leftJoin(users, eq(users.id, vehicleDocuments.createdById))
    .where(eq(vehicleDocuments.vehicleId, vehicleId))

  const today = bucharestDay(ctx.now)
  const archived = row.archivedAt !== null
  const series = groupPapers(documents, today)
  return ok({
    id: row.id,
    plate: row.plate,
    name: row.name,
    label: vehicleLabel(row),
    kind: row.kind,
    brand: row.brand,
    model: row.model,
    year: row.year,
    vin: row.vin,
    km: row.km,
    kmUpdatedAt: row.kmUpdatedAt,
    note: row.note,
    archivedAt: row.archivedAt,
    version: row.version,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    series,
    missing: archived ? [] : missingPapers(row.kind, series),
    chips: paperChips({ kind: row.kind, archived }, series),
    today,
  })
}

// ——— Mașina: adăugare, schimbare, kilometri, scoatere din folosință, ștergere ———

export const createVehicle = async (ctx: ServiceContext, input: unknown): Promise<Result<{ id: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'create')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const fields = readNewVehicle(input)
  if (!fields.ok) return fields
  const { km, ...data } = fields.data
  const extra = derived(data)

  try {
    return await ctx.db.transaction(async (tx): Promise<Result<{ id: number }>> => {
      // Verificarea de dinainte dă mesajul frumos; indexul unic prinde două adăugări în aceeași clipă.
      if (extra.plateKey) {
        const holder = await holderOfPlate(tx, extra.plateKey)
        if (holder) return duplicatePlate(holder.plate ?? data.plate!)
      }

      const [row] = await tx
        .insert(vehicles)
        .values({
          ...data,
          ...extra,
          km,
          kmUpdatedAt: km === null ? null : ctx.now,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .returning({ id: vehicles.id })

      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'vehicle',
        entityId: row!.id,
        action: 'create',
        summary: `A adăugat mașina ${quoted(data)} (${VEHICLE_KIND_LABELS[data.kind].toLowerCase()}).`,
        at: ctx.now,
      })
      return ok({ id: row!.id })
    })
  } catch (error) {
    if (uniqueViolation(error) === 'vehicles_plate_key_unique') return duplicatePlate(data.plate!)
    throw error
  }
}

/** `input` = câmpurile formularului plus `id` și `version` (versiunea citită când s-a deschis pagina). */
export const updateVehicle = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_VEHICLE)
  const { id, version } = ref.data

  const fields = readVehicle(input)
  if (!fields.ok) return fields
  const extra = derived(fields.data)

  try {
    return await ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
      const current = await lockVehicle(tx, id)
      if (!current) return notFound(VEHICLE_NOT_FOUND)
      if (current.version !== version) return conflict(VEHICLE_CONFLICT)

      const changes = diffChanges(
        {
          kind: current.kind,
          plate: current.plate,
          name: current.name,
          brand: current.brand,
          model: current.model,
          year: current.year,
          vin: current.vin,
          note: current.note,
        },
        fields.data,
      )
      if (!changes) return ok({ id, version })

      // Unicitatea contează doar la mașinile în folosință (o mașină scoasă își poate păstra numărul).
      if (extra.plateKey && extra.plateKey !== current.plateKey && current.archivedAt === null) {
        const holder = await holderOfPlate(tx, extra.plateKey, id)
        if (holder) return duplicatePlate(holder.plate ?? fields.data.plate!)
      }

      const [saved] = await tx
        .update(vehicles)
        .set({ ...fields.data, ...extra, version: sql`${vehicles.version} + 1`, updatedAt: ctx.now })
        .where(and(eq(vehicles.id, id), eq(vehicles.version, version)))
        .returning({ version: vehicles.version })
      if (!saved) return conflict(VEHICLE_CONFLICT)

      const labels = Object.keys(changes).map((key) => VEHICLE_FIELD_LABELS[key as keyof typeof VEHICLE_FIELD_LABELS])
      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'vehicle',
        entityId: id,
        action: 'update',
        summary: `A schimbat mașina ${quoted(fields.data)}: ${labels.join(', ')}.`,
        changes,
        at: ctx.now,
      })
      return ok({ id, version: saved.version })
    })
  } catch (error) {
    if (uniqueViolation(error) === 'vehicles_plate_key_unique') return duplicatePlate(fields.data.plate!)
    throw error
  }
}

/** Kilometrii de acum (orele, la stivuitor). Se scrie și ziua, ca pe ecran să apară „scris acum 3 zile”. */
export const updateVehicleKm = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_VEHICLE)
  const { id, version } = ref.data

  const parsed = kmFormSchema.safeParse(formInput(input, { km: '' }))
  if (!parsed.success) return invalidInput(parsed.error)
  const km = parseKm(parsed.data.km)!

  return ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
    const current = await lockVehicle(tx, id)
    if (!current) return notFound(VEHICLE_NOT_FOUND)
    if (current.version !== version) return conflict(VEHICLE_CONFLICT)

    const [saved] = await tx
      .update(vehicles)
      .set({ km, kmUpdatedAt: ctx.now, version: sql`${vehicles.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(vehicles.id, id), eq(vehicles.version, version)))
      .returning({ version: vehicles.version })
    if (!saved) return conflict(VEHICLE_CONFLICT)

    const before = current.km === null ? '' : current.km === km ? ' (la fel ca înainte)' : ` (înainte ${formatKm(current.km, current.kind)})`
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'vehicle',
      entityId: id,
      action: 'update',
      summary: `A scris ${current.kind === 'stivuitor' ? 'orele' : 'kilometrii'} la ${quoted(current)}: ${formatKm(km, current.kind)}${before}.`,
      changes: { km: { from: current.km, to: km } },
      at: ctx.now,
    })
    return ok({ id, version: saved.version })
  })
}

/**
 * „Scoate din folosință” (vândută, casată) și „Pune înapoi în folosință”. O mașină scoasă nu apare în
 * listă și nu dă alerte; numărul ei poate trece pe altă mașină. La punerea înapoi, numărul trebuie să fie
 * liber printre mașinile în folosință.
 */
export const setVehicleArchived = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.extend({ archived: z.boolean() }).safeParse(input)
  if (!ref.success) return invalid(BAD_VEHICLE)
  const { id, version, archived } = ref.data

  try {
    return await ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
      const current = await lockVehicle(tx, id)
      if (!current) return notFound(VEHICLE_NOT_FOUND)
      if (current.version !== version) return conflict(VEHICLE_CONFLICT)
      if (archived === (current.archivedAt !== null)) return ok({ id, version })

      if (!archived && current.plateKey) {
        const holder = await holderOfPlate(tx, current.plateKey, id)
        if (holder) return restoreConflict(holder.plate ?? current.plate!)
      }

      const [saved] = await tx
        .update(vehicles)
        .set({ archivedAt: archived ? ctx.now : null, version: sql`${vehicles.version} + 1`, updatedAt: ctx.now })
        .where(and(eq(vehicles.id, id), eq(vehicles.version, version)))
        .returning({ version: vehicles.version })
      if (!saved) return conflict(VEHICLE_CONFLICT)

      await writeAudit(tx, {
        actorId: actor.id,
        entity: 'vehicle',
        entityId: id,
        action: 'update',
        summary: archived
          ? `A scos din folosință mașina ${quoted(current)}. Nu mai dă alerte.`
          : `A pus înapoi în folosință mașina ${quoted(current)}.`,
        // Nu „archivedAt”: istoricul l-ar scrie „În vânzare”, ca la produse.
        changes: { inUse: { from: archived, to: !archived } },
        at: ctx.now,
      })
      return ok({ id, version: saved.version })
    })
  } catch (error) {
    // Altă mașină a luat numărul exact acum.
    if (uniqueViolation(error) === 'vehicles_plate_key_unique') return restoreConflict(null)
    throw error
  }
}

const restoreConflict = (plate: string | null): Failure =>
  fail(
    'conflict',
    plate
      ? `Nu o pot pune înapoi în folosință: ${plateMessage(plate).charAt(0).toLowerCase()}${plateMessage(plate).slice(1)} Scoate-o întâi pe aceea din folosință sau schimbă numărul.`
      : 'Nu o pot pune înapoi în folosință: tocmai a luat altă mașină numărul ei. Reîncarcă pagina.',
    { plate: plate ? plateMessage(plate) : 'Numărul e deja la altă mașină în folosință.' },
  )

/**
 * Șterge mașina, cu toate actele ei (cheia e `cascade`). Pentru greșeli; o mașină vândută se scoate din
 * folosință. Istoricul păstrează datele mașinii și actele șterse.
 */
export const deleteVehicle = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; label: string; documentCount: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce mașină vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  return ctx.db.transaction(async (tx): Promise<Result<{ id: number; label: string; documentCount: number }>> => {
    const current = await lockVehicle(tx, id)
    if (!current) return notFound(VEHICLE_NOT_FOUND)
    if (current.version !== version) return conflict(VEHICLE_CONFLICT)

    // Cu mașina blocată, nimeni nu-i mai poate pune acte până la sfârșitul tranzacției.
    const documents = await tx
      .select()
      .from(vehicleDocuments)
      .where(eq(vehicleDocuments.vehicleId, id))
      .orderBy(vehicleDocuments.id)

    await tx.delete(vehicles).where(eq(vehicles.id, id))

    const label = vehicleLabel(current)
    const snapshot = {
      kind: current.kind,
      plate: current.plate,
      name: current.name,
      brand: current.brand,
      model: current.model,
      year: current.year,
      vin: current.vin,
      km: current.km,
      note: current.note,
      archived: current.archivedAt !== null,
    }
    const changes: AuditChanges = {
      ...Object.fromEntries(Object.entries(snapshot).map(([key, value]) => [key, { from: value, to: null }])),
      documents: { from: documents.map(documentSnapshot), to: [] },
    }
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'vehicle',
      entityId: id,
      action: 'delete',
      summary: `A șters mașina „${label}”${documents.length ? `, cu ${countRo(documents.length, 'un act', 'acte')}` : ''}.`,
      changes,
      at: ctx.now,
    })
    return ok({ id, label, documentCount: documents.length })
  })
}

// ——— Actele ———

export const PAPER_CHANGED =
  'Între timp cineva a pus sau a schimbat un act de același fel la mașina asta. Reîncarcă pagina și verifică înainte să-l pui din nou.'

/**
 * O ultimă zi la peste 5 ani de azi („2072” în loc de „2027”) se salvează doar cu `confirmFarDate: true`:
 * altfel `invalid`, cu întrebarea pe câmpul „Ultima zi” și `fields.confirm = 'validUntil'`, ca formularul
 * să știe că a doua apăsare trimite confirmarea.
 */
const farDateUnconfirmed = (input: unknown, validUntil: Day, ctx: ServiceContext): Failure | null => {
  if (!isFarFuture(validUntil, bucharestDay(ctx.now))) return null
  if ((input as { confirmFarDate?: unknown } | null)?.confirmFarDate === true) return null
  return invalid('Verifică ultima zi a actului.', { validUntil: farFutureMessage(validUntil), confirm: 'validUntil' })
}

/**
 * Ține „Nu se mai reînnoiește” pe actul de acum al seriei. După o schimbare de date sau o ștergere,
 * alt act poate deveni cel de acum: dacă seria era oprită, oprirea trece pe el, iar celelalte rămân fără.
 */
const repinClosed = async (
  tx: DbOrTx,
  vehicleId: number,
  kind: VehicleDocumentKind,
  labelKey: string | null,
  now: Date,
): Promise<void> => {
  const rows = await tx
    .select({ id: vehicleDocuments.id, closedAt: vehicleDocuments.closedAt })
    .from(vehicleDocuments)
    .where(seriesWhere(vehicleId, kind, labelKey))
    .orderBy(desc(vehicleDocuments.validUntil), desc(vehicleDocuments.id))
  const [latest, ...rest] = rows
  const stale = rest.filter((row) => row.closedAt !== null)
  // Oprirea e deja doar pe actul de acum (sau seria nu e oprită): nimic de mutat.
  if (!latest || stale.length === 0) return
  if (latest.closedAt === null) {
    const closedAt = new Date(Math.max(...stale.map((row) => row.closedAt!.getTime())))
    await tx
      .update(vehicleDocuments)
      .set({ closedAt, version: sql`${vehicleDocuments.version} + 1`, updatedAt: now })
      .where(eq(vehicleDocuments.id, latest.id))
  }
  await tx
    .update(vehicleDocuments)
    .set({ closedAt: null, version: sql`${vehicleDocuments.version} + 1`, updatedAt: now })
    .where(
      inArray(
        vehicleDocuments.id,
        stale.map((row) => row.id),
      ),
    )
}

type AddedDocument = {
  id: number
  vehicleId: number
  /** A devenit actul de acum al unei serii care exista deja. */
  renewal: boolean
  /** E mai vechi decât actul de acum: a intrat la „Actele de dinainte”. */
  older: boolean
  /** La `older`: ultima zi a actului de acum. */
  currentUntil: Day | null
}

/**
 * Pune un act la mașină.
 * - Un fel de act pe care mașina nu-l are încă cere „Adaugă”.
 * - Unul care devine actul de acum al unei serii existente e o reînnoire și cere „Modifică”; pornește iar
 *   o serie oprită („Nu se mai reînnoiește”).
 * - Unul mai vechi decât cel de acum (un act de demult, scris acum) cere „Adaugă”, intră la „Actele de
 *   dinainte” și nu schimbă nimic la seria de acum.
 * `input` = câmpurile formularului plus `vehicleId` și `currentId`: actul de acum pe care l-a văzut omul în
 * seria asta (null dacă nu era niciunul). Dacă între timp a apărut altul, `conflict`: două reînnoiri
 * pornite din aceeași pagină nu pun același act de două ori.
 */
export const addVehicleDocument = async (ctx: ServiceContext, input: unknown): Promise<Result<AddedDocument>> => {
  const canCreate = requirePermission(ctx, 'flota', 'create')
  const canUpdate = requirePermission(ctx, 'flota', 'update')
  if (!canCreate.ok && !canUpdate.ok) return canCreate
  const actor: Actor = canCreate.ok ? canCreate.data : (canUpdate as { ok: true; data: Actor }).data

  const vehicleId = parseId((input as { vehicleId?: unknown } | null)?.vehicleId)
  if (vehicleId === null) return invalid('Nu știm la ce mașină pui actul. Reîncarcă pagina.')
  const seen = z.object({ currentId: z.union([idSchema, z.null()]) }).safeParse(input)
  if (!seen.success) return invalid('Nu știm ce acte ai văzut la mașina asta. Reîncarcă pagina și încearcă din nou.')

  const fields = readDocument(input)
  if (!fields.ok) return fields
  const { kind, ...data } = fields.data
  const far = farDateUnconfirmed(input, data.validUntil, ctx)
  if (far) return far

  return ctx.db.transaction(async (tx): Promise<Result<AddedDocument>> => {
    const vehicle = await lockVehicle(tx, vehicleId)
    if (!vehicle) return notFound(VEHICLE_NOT_FOUND)

    const [latest] = await tx
      .select({ id: vehicleDocuments.id, validUntil: vehicleDocuments.validUntil })
      .from(vehicleDocuments)
      .where(seriesWhere(vehicleId, kind, data.labelKey))
      .orderBy(desc(vehicleDocuments.validUntil), desc(vehicleDocuments.id))
      .limit(1)
    if ((latest?.id ?? null) !== seen.data.currentId) return conflict(PAPER_CHANGED)

    // Actul nou are id-ul cel mai mare, deci la aceeași ultimă zi el e cel de acum.
    const becomesLatest = !latest || data.validUntil >= latest.validUntil
    const renewal = Boolean(latest) && becomesLatest
    const older = Boolean(latest) && !becomesLatest
    const title = documentTitle({ kind, label: data.label })
    if (renewal && !canUpdate.ok) {
      return forbidden(
        `Mașina are deja ${title}, deci actul nou e o reînnoire: îți lipsește dreptul „Modifică” la Mașini. Cere-i unui administrator să ți-l dea.`,
      )
    }
    if (!renewal && !canCreate.ok) return canCreate

    const [row] = await tx
      .insert(vehicleDocuments)
      .values({ vehicleId, kind, ...data, createdById: actor.id, createdAt: ctx.now, updatedAt: ctx.now })
      .returning()
    const reopened =
      renewal &&
      (
        await tx
          .update(vehicleDocuments)
          .set({ closedAt: null, version: sql`${vehicleDocuments.version} + 1`, updatedAt: ctx.now })
          .where(and(seriesWhere(vehicleId, kind, data.labelKey), isNotNull(vehicleDocuments.closedAt)))
          .returning({ id: vehicleDocuments.id })
      ).length > 0

    const until = formatDay(data.validUntil)
    const summary = renewal
      ? `A reînnoit ${title} la ${quoted(vehicle)}: acum e valabil până la ${until}.${reopened ? ' Se reînnoiește din nou.' : ''}`
      : older
        ? `A pus la actele de dinainte ${title} valabil până la ${until}, la ${quoted(vehicle)} (cel de acum e valabil până la ${formatDay(latest!.validUntil)}).`
        : `A adăugat ${title} la ${quoted(vehicle)}, valabil până la ${until}.`
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'vehicle',
      entityId: vehicleId,
      action: 'update',
      summary,
      changes: { document: { from: null, to: documentSnapshot(row!) } },
      at: ctx.now,
    })
    return ok({ id: row!.id, vehicleId, renewal, older, currentUntil: older ? latest!.validUntil : null })
  })
}

const DOCUMENT_FIELD_WORDS: Record<keyof Omit<DocumentFields, 'labelKey'>, string> = {
  label: 'numele actului',
  validFrom: 'prima zi',
  validUntil: 'ultima zi',
  reference: 'numărul',
  provider: 'cine l-a dat',
  costBani: 'costul',
  note: 'nota',
}

const dayOrDash = (value: unknown) => (typeof value === 'string' ? formatDay(value) : '—')
const leiOrDash = (value: unknown) => (typeof value === 'number' ? formatLei(value) : '—')

/** „ultima zi: 12.03.2027 → 13.03.2027”, „costul: — → 450,00 lei”, „nota”. */
const documentChangeWords = (changes: AuditChanges): string[] =>
  Object.entries(changes).map(([key, change]) => {
    const word = DOCUMENT_FIELD_WORDS[key as keyof typeof DOCUMENT_FIELD_WORDS] ?? key
    if (key === 'validFrom' || key === 'validUntil') return `${word}: ${dayOrDash(change.from)} → ${dayOrDash(change.to)}`
    if (key === 'costBani') return `${word}: ${leiOrDash(change.from)} → ${leiOrDash(change.to)}`
    return word
  })

/**
 * Schimbă un act (o greșeală de scris: data, numărul, costul). Felul actului nu se schimbă (l-ar muta în
 * altă serie): un act pus greșit se șterge și se pune din nou. La „altul”, numele nou se pune la toată
 * seria, ca reînnoirile să rămână împreună.
 * `input` = câmpurile formularului plus `id` și `version` ale actului.
 */
export const updateVehicleDocument = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid(BAD_DOCUMENT)
  const { id, version } = ref.data

  return ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
    const locked = await lockDocument(tx, id)
    if (!locked) return notFound(DOCUMENT_NOT_FOUND)
    const { vehicle, document: current } = locked
    if (current.version !== version) return conflict(DOCUMENT_CONFLICT)

    // Felul rămâne cel din bază, oricare ar fi cel trimis.
    const fields = readDocument({ ...(input as object), kind: current.kind })
    if (!fields.ok) return fields
    const { kind: _kind, labelKey, ...data } = fields.data

    const changes = diffChanges(
      {
        label: current.label,
        validFrom: current.validFrom,
        validUntil: current.validUntil,
        reference: current.reference,
        provider: current.provider,
        costBani: current.costBani,
        note: current.note,
      },
      data,
    )
    if (!changes) return ok({ id, version })
    if (changes.validUntil) {
      const far = farDateUnconfirmed(input, data.validUntil, ctx)
      if (far) return far
    }

    const renamed = current.kind === 'altul' && labelKey !== current.labelKey
    if (renamed) {
      const [taken] = await tx
        .select({ id: vehicleDocuments.id })
        .from(vehicleDocuments)
        .where(seriesWhere(vehicle.id, 'altul', labelKey))
        .limit(1)
      if (taken) {
        return invalid('Verifică ce e marcat cu roșu și încearcă din nou.', {
          label: `Mașina are deja un act „${data.label}”. Alege alt nume sau reînnoiește actul acela.`,
        })
      }
    }

    const [saved] = await tx
      .update(vehicleDocuments)
      .set({ ...data, labelKey, version: sql`${vehicleDocuments.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(vehicleDocuments.id, id), eq(vehicleDocuments.version, version)))
      .returning({ version: vehicleDocuments.version })
    if (!saved) return conflict(DOCUMENT_CONFLICT)

    if (renamed) {
      // Restul seriei primește același nume (după scriere: o problemă de aici se aruncă, nu se întoarce).
      await tx
        .update(vehicleDocuments)
        .set({ label: data.label, labelKey, version: sql`${vehicleDocuments.version} + 1`, updatedAt: ctx.now })
        .where(and(seriesWhere(vehicle.id, 'altul', current.labelKey), ne(vehicleDocuments.id, id)))
    }
    // Altă dată poate face din alt act cel de acum: „Nu se mai reînnoiește” trece pe el.
    await repinClosed(tx, vehicle.id, current.kind, labelKey, ctx.now)
    const [final] = await tx
      .select({ version: vehicleDocuments.version })
      .from(vehicleDocuments)
      .where(eq(vehicleDocuments.id, id))

    const title = documentTitle(current)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'vehicle',
      entityId: vehicle.id,
      action: 'update',
      summary: `A schimbat ${title} (valabil până la ${formatDay(current.validUntil)}) la ${quoted(vehicle)}: ${documentChangeWords(changes).join(', ')}.`,
      changes: { documentId: { from: id, to: id }, ...changes },
      at: ctx.now,
    })
    return ok({ id, version: final?.version ?? saved.version })
  })
}

/**
 * Șterge un act pus din greșeală. Dacă era actul de acum al unei serii oprite, „Nu se mai reînnoiește”
 * trece pe actul de dinainte, ca seria să rămână oprită.
 */
export const deleteVehicleDocument = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; vehicleId: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'delete')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.safeParse(input)
  if (!ref.success) return invalid('Nu știm ce act vrei să ștergi (sau ce variantă ai văzut). Reîncarcă pagina.')
  const { id, version } = ref.data

  return ctx.db.transaction(async (tx): Promise<Result<{ id: number; vehicleId: number }>> => {
    const locked = await lockDocument(tx, id)
    if (!locked) return notFound(DOCUMENT_NOT_FOUND)
    const { vehicle, document } = locked
    if (document.version !== version) return conflict(DOCUMENT_CONFLICT)

    const wasCurrent = (await latestInSeries(tx, vehicle.id, document.kind, document.labelKey)) === id
    await tx.delete(vehicleDocuments).where(eq(vehicleDocuments.id, id))
    // Era actul de acum al unei serii oprite: oprirea trece pe cel care a rămas cel de acum.
    if (wasCurrent && document.closedAt) {
      const remaining = await latestInSeries(tx, vehicle.id, document.kind, document.labelKey)
      const [latest] =
        remaining === null
          ? []
          : await tx.select({ closedAt: vehicleDocuments.closedAt }).from(vehicleDocuments).where(eq(vehicleDocuments.id, remaining))
      if (latest && latest.closedAt === null) {
        await tx
          .update(vehicleDocuments)
          .set({ closedAt: document.closedAt, version: sql`${vehicleDocuments.version} + 1`, updatedAt: ctx.now })
          .where(eq(vehicleDocuments.id, remaining!))
      }
    }
    await repinClosed(tx, vehicle.id, document.kind, document.labelKey, ctx.now)

    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'vehicle',
      entityId: vehicle.id,
      action: 'update',
      summary: `A șters ${documentTitle(document)} valabil până la ${formatDay(document.validUntil)} de la ${quoted(vehicle)}.`,
      changes: { document: { from: documentSnapshot(document), to: null } },
      at: ctx.now,
    })
    return ok({ id, vehicleId: vehicle.id })
  })
}

/**
 * „Nu se mai reînnoiește” (un CASCO la care s-a renunțat, rovinieta unei mașini care stă): se pune pe actul
 * de acum al seriei și oprește alerta. `closed: false` o scoate (greșeală). Un act nou o scoate singur.
 */
export const setVehicleDocumentClosed = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<{ id: number; version: number }>> => {
  const allowed = requirePermission(ctx, 'flota', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = refSchema.extend({ closed: z.boolean() }).safeParse(input)
  if (!ref.success) return invalid(BAD_DOCUMENT)
  const { id, version, closed } = ref.data

  return ctx.db.transaction(async (tx): Promise<Result<{ id: number; version: number }>> => {
    const locked = await lockDocument(tx, id)
    if (!locked) return notFound(DOCUMENT_NOT_FOUND)
    const { vehicle, document } = locked
    if (document.version !== version) return conflict(DOCUMENT_CONFLICT)
    if ((await latestInSeries(tx, vehicle.id, document.kind, document.labelKey)) !== id) {
      return conflict('Între timp a apărut un act mai nou de același fel. Reîncarcă pagina.')
    }
    if (closed === (document.closedAt !== null)) return ok({ id, version })

    const [saved] = await tx
      .update(vehicleDocuments)
      .set({ closedAt: closed ? ctx.now : null, version: sql`${vehicleDocuments.version} + 1`, updatedAt: ctx.now })
      .where(and(eq(vehicleDocuments.id, id), eq(vehicleDocuments.version, version)))
      .returning({ version: vehicleDocuments.version })
    if (!saved) return conflict(DOCUMENT_CONFLICT)

    const title = documentTitle(document)
    await writeAudit(tx, {
      actorId: actor.id,
      entity: 'vehicle',
      entityId: vehicle.id,
      action: 'update',
      summary: closed
        ? `${title} la ${quoted(vehicle)}: a pus „Nu se mai reînnoiește” (ultimul era valabil până la ${formatDay(document.validUntil)}).`
        : `${title} la ${quoted(vehicle)}: a scos „Nu se mai reînnoiește”, se reînnoiește din nou.`,
      changes: { closed: { from: !closed, to: closed } },
      at: ctx.now,
    })
    return ok({ id, version: saved.version })
  })
}
