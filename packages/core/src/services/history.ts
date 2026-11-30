/**
 * „Cine ce a schimbat”: rândurile din `audit_log` ale unui lucru (produs, categorie, client, cerere…),
 * cele mai noi primele, cu numele colegului. Refolosit de toate modulele (contract, ARHITECTURA.md).
 * Dreptul îl hotărăște felul lucrului (`HISTORY_ACCESS`), nu cel care cheamă: „Vede” la modulul lui,
 * iar istoricul Echipei doar administratorul.
 *
 * Pe lângă propoziția salvată („A schimbat prețul.”), fiecare rând are `details`: câmpurile schimbate
 * pe care le știm spune în cuvinte („Prețul: 1.450,00 lei → 1.500,00 lei”). Cheile necunoscute și
 * textele lungi nu apar în `details` (propoziția le spune oricum).
 */
import { auditLog, users } from '@mateka/db/schema'
import { AUDIT_ENTITIES, type AuditAction, type AuditChanges, type AuditEntity } from '@mateka/db/values'
import { and, count, desc, eq } from 'drizzle-orm'

import { formatLei, formatNumber } from '../format'
import {
  availabilityText,
  formatLength,
  LUMBER_TYPE_LABELS,
  PRICE_UNIT_LABELS,
  PRODUCT_KIND_LABELS,
  SALE_MODE_LABELS,
  type Availability,
} from '../forms/products'
import { can, type PermissionModule } from '../permissions'
import { forbidden, invalid, ok, requireAdmin, requirePermission, type Result, type ServiceContext } from './context'

export type HistoryEntry = {
  id: number
  at: Date
  /** Numele colegului; „Automat” pentru formularul de pe site, importuri și linia de comandă. */
  actorName: string
  action: AuditAction
  summary: string
  details: string[]
}

export type History = { items: HistoryEntry[]; total: number; limit: number }

export const HISTORY_DEFAULT_LIMIT = 30
export const HISTORY_MAX_LIMIT = 200
export const SYSTEM_ACTOR = 'Automat'

/** Cât de lungă poate fi o valoare ca să apară în `details`. */
const MAX_VALUE_LENGTH = 80

type Formatter = { label: string; format?: (value: unknown) => string | null }

const named = (value: unknown): string | null => {
  if (value && typeof value === 'object' && 'name' in value) return String((value as { name: unknown }).name)
  return null
}
const yesNo = (value: unknown) => (value ? 'da' : 'nu')
const cm = (value: unknown) => (typeof value === 'number' ? `${formatNumber(value, 2)} cm` : null)
const labelFrom =
  <T extends string>(labels: Record<T, string>) =>
  (value: unknown) =>
    typeof value === 'string' && value in labels ? labels[value as T] : null

/** Câmpurile pe care le spunem în cuvinte (cheile din `changes`, aceleași la mai multe module). */
const FIELDS: Record<string, Formatter> = {
  title: { label: 'Numele' },
  name: { label: 'Numele' },
  slug: { label: 'Adresa pe site' },
  kind: {
    label: 'Felul',
    format: (value) => (value === 'product' || value === 'lumber' ? PRODUCT_KIND_LABELS[value].label : null),
  },
  categoryId: { label: 'Categoria', format: named },
  brandId: { label: 'Marca', format: named },
  supplierId: { label: 'Furnizorul', format: named },
  lumberType: { label: 'Tipul', format: labelFrom(LUMBER_TYPE_LABELS) },
  thicknessCm: { label: 'Grosimea', format: cm },
  widthCm: { label: 'Lățimea', format: cm },
  lengthsM: {
    label: 'Lungimile',
    format: (value) => (Array.isArray(value) ? (value.length ? value.map((v) => formatLength(Number(v))).join(', ') : 'niciuna') : null),
  },
  saleMode: { label: 'Ce vede clientul', format: labelFrom(SALE_MODE_LABELS) },
  priceBani: { label: 'Prețul', format: (value) => (typeof value === 'number' ? formatLei(value) : null) },
  // Rândurile unei cereri: prețul din ofertă și prețul standard (tăiat, la reducere).
  unitPriceBani: { label: 'Prețul', format: (value) => (typeof value === 'number' ? formatLei(value) : null) },
  listUnitPriceBani: { label: 'Prețul standard', format: (value) => (typeof value === 'number' ? formatLei(value) : null) },
  priceUnit: { label: 'Unitatea prețului', format: labelFrom(PRICE_UNIT_LABELS) },
  priceNote: { label: 'Nota de la preț' },
  availability: {
    label: 'Îl aveți',
    format: (value) => (typeof value === 'string' ? availabilityText(value as Availability, null) : null),
  },
  leadTimeDays: { label: 'Termenul', format: (value) => (typeof value === 'number' ? `${value} ${value === 1 ? 'zi' : 'zile'}` : null) },
  supplierCode: { label: 'Codul de la furnizor' },
  sku: { label: 'Codul intern' },
  published: { label: 'Se vede pe site', format: yesNo },
  archivedAt: { label: 'În vânzare', format: (value) => (value ? 'nu' : 'da') },
  sortOrder: { label: 'Ordinea', format: (value) => (typeof value === 'number' ? String(value) : null) },
  showOnHome: { label: 'Pe prima pagină', format: yesNo },
  website: { label: 'Site-ul' },
}

const plain = (value: unknown): string | null => {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'string') return value.length <= MAX_VALUE_LENGTH ? value : null
  if (typeof value === 'number') return formatNumber(value, 2)
  if (typeof value === 'boolean') return yesNo(value)
  return null
}

/** Câmpurile schimbate, în cuvinte: „Prețul: 1.450,00 lei → 1.500,00 lei”. */
/** Câmpurile pe care le vede doar cine are „Vede” la Furnizori. */
const SUPPLIER_FIELDS = ['supplierId', 'supplierCode']

export const describeChanges = (
  changes: AuditChanges | null | undefined,
  options: { hide?: readonly string[] } = {},
): string[] => {
  if (!changes) return []
  const lines: string[] = []
  for (const [key, change] of Object.entries(changes)) {
    if (options.hide?.includes(key)) continue
    const field = FIELDS[key]
    if (!field || !change) continue
    const show = (value: unknown) =>
      value === null || value === undefined ? (key === 'archivedAt' ? 'da' : '—') : field.format ? field.format(value) : plain(value)
    const from = show(change.from)
    const to = show(change.to)
    if (from === null || to === null || from === to) continue
    lines.push(`${field.label}: ${from} → ${to}`)
  }
  return lines
}

/**
 * Cine poate citi istoricul fiecărui fel de lucru: „Vede” la modulul lui. Echipa (conturi, drepturi,
 * emailurile din ele) doar administratorul. Un fel nou în AUDIT_ENTITIES nu compilează fără o intrare aici.
 */
export const HISTORY_ACCESS: Record<AuditEntity, PermissionModule | 'admin'> = {
  product: 'produse',
  category: 'categorii',
  brand: 'categorii',
  supplier: 'furnizori',
  customer: 'clienti',
  quote_request: 'cereri',
  site_settings: 'setari',
  user: 'admin',
  stock: 'stoc',
  vehicle: 'flota',
}

export type HistoryQuery = {
  entity: AuditEntity
  entityId: string | number
  limit?: number
}

/** Dreptul cerut de felul lucrului (nu de cel care cheamă). Un fel necunoscut: `forbidden`. */
const allowedFor = (ctx: ServiceContext, entity: unknown): Result<unknown> => {
  if (typeof entity !== 'string' || !(AUDIT_ENTITIES as readonly string[]).includes(entity)) {
    return forbidden('Nu poți vedea istoricul ăsta.')
  }
  const access = HISTORY_ACCESS[entity as AuditEntity]
  return access === 'admin' ? requireAdmin(ctx) : requirePermission(ctx, access, 'read')
}

export const listHistory = async (ctx: ServiceContext, query: HistoryQuery): Promise<Result<History>> => {
  const allowed = allowedFor(ctx, query.entity)
  if (!allowed.ok) return allowed
  const entityId = String(query.entityId).trim()
  if (!entityId || entityId.length > 100) return invalid('Nu știm al cui istoric îl vrei.')
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? HISTORY_DEFAULT_LIMIT) || HISTORY_DEFAULT_LIMIT, 1), HISTORY_MAX_LIMIT)

  const where = and(eq(auditLog.entity, query.entity), eq(auditLog.entityId, entityId))
  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: auditLog.id,
        at: auditLog.at,
        actorName: users.name,
        action: auditLog.action,
        summary: auditLog.summary,
        changes: auditLog.changes,
      })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .where(where)
      .orderBy(desc(auditLog.at), desc(auditLog.id))
      .limit(limit),
    ctx.db.select({ total: count() }).from(auditLog).where(where),
  ])
  return ok({
    items: rows.map(({ changes, actorName, ...row }) => ({
      ...row,
      actorName: actorName ?? SYSTEM_ACTOR,
      details:
        row.action === 'update'
          ? describeChanges(changes, { hide: can(ctx.actor, 'furnizori', 'read') ? [] : SUPPLIER_FIELDS })
          : [],
    })),
    total: totals[0]?.total ?? 0,
    limit,
  })
}
