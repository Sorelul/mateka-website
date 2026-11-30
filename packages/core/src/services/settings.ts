/**
 * „Date de pe site”: telefoanele, adresa și programul, livrarea, cine primește cererile pe email,
 * confirmarea pentru client, datele firmei. Un singur rând în `site_settings` (id = 1), făcut la prima salvare.
 * - drepturile: `setari` „Vede” ca să vadă, „Modifică” ca să salveze;
 * - salvarea cere versiunea văzută (0 = rândul nu exista încă), altfel `conflict`;
 * - istoricul se scrie în aceeași tranzacție;
 * - serviciul întoarce ce trebuie anunțat site-ului (`revalidate`); anunțul îl face cine cheamă, după
 *   răspuns (în admin: `after()` din Next), ca un site care nu răspunde să nu țină salvarea în loc.
 */
import { siteSettings, users } from '@mateka/db/schema'
import type { OutboxRevalidatePayload } from '@mateka/db/values'
import { eq, sql } from 'drizzle-orm'
import { z } from 'zod'

import { diffChanges, writeAudit } from '../audit'
import {
  emptySiteSettings,
  SETTINGS_CONFLICT,
  SETTINGS_FIELD_LABELS,
  settingsFromForm,
  siteSettingsFormSchema,
  type SiteSettingsFields,
} from '../forms/settings'
import {
  conflict,
  invalid,
  invalidInput,
  MAX_INT,
  ok,
  requirePermission,
  type Result,
  type ServiceContext,
} from './context'

export type SiteSettingsData = {
  fields: SiteSettingsFields
  /** 0 = rândul nu există încă (se face la prima salvare). */
  version: number
  updatedAt: Date | null
  updatedByName: string | null
}

export { SETTINGS_CONFLICT }

export type SiteSettingsSaved = {
  version: number
  changed: boolean
  /** Ce trebuie anunțat site-ului după salvare (`revalidateSite`); null dacă nu s-a schimbat nimic. */
  revalidate: OutboxRevalidatePayload | null
}

/** Ce pagini anunțăm pe site: toate (antetul și subsolul au telefoanele și programul). */
export const SETTINGS_REVALIDATE: OutboxRevalidatePayload = { paths: ['/'], tags: ['site-settings'] }

const versionSchema = z
  .union([z.number().int(), z.string().regex(/^[0-9]{1,10}$/)])
  .transform(Number)
  .pipe(z.number().int().min(0).max(MAX_INT))

const fieldColumns = {
  address: siteSettings.address,
  phones: siteSettings.phones,
  whatsapp: siteSettings.whatsapp,
  email: siteSettings.email,
  openingHours: siteSettings.openingHours,
  mapsUrl: siteSettings.mapsUrl,
  wazeUrl: siteSettings.wazeUrl,
  facebookUrl: siteSettings.facebookUrl,
  instagramUrl: siteSettings.instagramUrl,
  responseTime: siteSettings.responseTime,
  onOrderLeadTime: siteSettings.onOrderLeadTime,
  deliveryInfo: siteSettings.deliveryInfo,
  quoteNotificationEmails: siteSettings.quoteNotificationEmails,
  sendClientConfirmation: siteSettings.sendClientConfirmation,
  companyName: siteSettings.companyName,
  companyCif: siteSettings.companyCif,
  companyRegCom: siteSettings.companyRegCom,
  companyRegisteredAddress: siteSettings.companyRegisteredAddress,
  companyShareCapital: siteSettings.companyShareCapital,
}

export const getSiteSettings = async (ctx: ServiceContext): Promise<Result<SiteSettingsData>> => {
  const allowed = requirePermission(ctx, 'setari', 'read')
  if (!allowed.ok) return allowed

  const [row] = await ctx.db
    .select({
      ...fieldColumns,
      version: siteSettings.version,
      updatedAt: siteSettings.updatedAt,
      updatedByName: users.name,
    })
    .from(siteSettings)
    .leftJoin(users, eq(users.id, siteSettings.updatedById))
    .where(eq(siteSettings.id, 1))
  if (!row) return ok({ fields: emptySiteSettings, version: 0, updatedAt: null, updatedByName: null })
  const { version, updatedAt, updatedByName, ...fields } = row
  return ok({ fields, version, updatedAt, updatedByName })
}

/** `input` = câmpurile formularului plus `version` (cea citită când s-a deschis pagina; 0 dacă rândul lipsea). */
export const updateSiteSettings = async (
  ctx: ServiceContext,
  input: unknown,
): Promise<Result<SiteSettingsSaved>> => {
  const allowed = requirePermission(ctx, 'setari', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const source = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const version = versionSchema.safeParse(source.version)
  if (!version.success) return invalid('Nu știm ce variantă a datelor ai văzut. Reîncarcă pagina.')
  const { version: _version, ...formInput } = source
  const parsed = siteSettingsFormSchema.safeParse(formInput)
  if (!parsed.success) return invalidInput(parsed.error)
  const next = settingsFromForm(parsed.data)

  return ctx.db.transaction(async (tx): Promise<Result<SiteSettingsSaved>> => {
    const [current] = await tx.select().from(siteSettings).where(eq(siteSettings.id, 1)).for('update')

    if (!current) {
      if (version.data !== 0) return conflict(SETTINGS_CONFLICT)
      const changes = diffChanges(emptySiteSettings, next)
      // Rândul se face doar când omul chiar a scris ceva.
      if (!changes) return ok({ version: 0, changed: false, revalidate: null })
      const [created] = await tx
        .insert(siteSettings)
        .values({ id: 1, ...next, version: 1, updatedAt: ctx.now, updatedById: actor.id })
        .onConflictDoNothing()
        .returning({ version: siteSettings.version })
      // Altcineva l-a făcut în aceeași clipă: nu s-a scris nimic.
      if (!created) return conflict(SETTINGS_CONFLICT)
      await writeChangeAudit(tx, actor.id, changes, ctx.now)
      return ok({ version: created.version, changed: true, revalidate: SETTINGS_REVALIDATE })
    }

    if (current.version !== version.data) return conflict(SETTINGS_CONFLICT)
    const before = Object.fromEntries(
      Object.keys(fieldColumns).map((key) => [key, current[key as keyof typeof fieldColumns]]),
    ) as SiteSettingsFields
    const changes = diffChanges(before, next)
    if (!changes) return ok({ version: current.version, changed: false, revalidate: null })

    const [updated] = await tx
      .update(siteSettings)
      .set({ ...next, version: sql`${siteSettings.version} + 1`, updatedAt: ctx.now, updatedById: actor.id })
      .where(eq(siteSettings.id, 1))
      .returning({ version: siteSettings.version })
    await writeChangeAudit(tx, actor.id, changes, ctx.now)
    return ok({ version: updated!.version, changed: true, revalidate: SETTINGS_REVALIDATE })
  })
}

const writeChangeAudit = (
  tx: Parameters<typeof writeAudit>[0],
  actorId: string,
  changes: NonNullable<ReturnType<typeof diffChanges>>,
  at: Date,
) =>
  writeAudit(tx, {
    actorId,
    entity: 'site_settings',
    entityId: 1,
    action: 'update',
    summary: `A schimbat datele de pe site: ${Object.keys(changes)
      .map((key) => SETTINGS_FIELD_LABELS[key as keyof SiteSettingsFields])
      .join(', ')}.`,
    changes,
    at,
  })
