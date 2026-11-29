/**
 * Ce primește fiecare serviciu și ce întoarce (ARHITECTURA.md, „Reguli de cod”):
 * - intrare `(ctx, input)`, cu `ctx = { db, actor, now }`; `actor` e contul recitit din bază la fiecare cerere;
 * - ieșire `{ ok: true, data }` sau `{ ok: false, error: { code, message, fields? } }`.
 * Mesajele sunt în română, pentru om, și spun ce e de făcut.
 */
import type { Db } from '@mateka/db'
import type { TeamRole, UserPermissions } from '@mateka/db/values'
import { z } from 'zod'

import {
  ACTION_LABELS,
  can,
  isActive,
  isAdmin,
  moduleInfo,
  type PermissionAction,
  type PermissionModule,
} from '../permissions'

/** Colegul care face acțiunea, așa cum e acum în bază (activ, administrator, bife). */
export type Actor = {
  id: string
  name: string
  email: string
  isAdmin: boolean
  active: boolean
  role: TeamRole
  permissions: UserPermissions
}

export type ServiceContext = {
  db: Db
  /** Null = nimeni în cont (sau cont oprit): orice serviciu răspunde `forbidden`. */
  actor: Actor | null
  /** Momentul acțiunii; serviciile nu citesc ceasul singure (testele îl pot fixa). */
  now: Date
}

export const createContext = (db: Db, actor: Actor | null, now: Date = new Date()): ServiceContext => ({
  db,
  actor,
  now,
})

export type ErrorCode = 'forbidden' | 'not_found' | 'invalid' | 'conflict'

export type ServiceError = {
  code: ErrorCode
  /** Pentru om, în română, cu ce e de făcut. */
  message: string
  /** Mesaj pe câmp, pentru formulare: { name: 'Scrie numele furnizorului.' }. */
  fields?: Record<string, string>
}

export type Success<T> = { ok: true; data: T }
export type Failure = { ok: false; error: ServiceError }
export type Result<T> = Success<T> | Failure

export const ok = <T>(data: T): Success<T> => ({ ok: true, data })

export const fail = (code: ErrorCode, message: string, fields?: Record<string, string>): Failure => ({
  ok: false,
  error: fields ? { code, message, fields } : { code, message },
})

export const forbidden = (message = 'Nu ai voie să faci asta. Cere-i unui administrator dreptul.'): Failure =>
  fail('forbidden', message)

export const notFound = (message: string): Failure => fail('not_found', message)

export const invalid = (message: string, fields?: Record<string, string>): Failure => fail('invalid', message, fields)

export const conflict = (message: string): Failure => fail('conflict', message)

const SIGNED_OUT = 'Nu mai ești în cont (sau contul tău a fost oprit). Intră din nou.'

/**
 * Primul pas din orice serviciu. Întoarce colegul (sigur activ și cu dreptul cerut) sau
 * `forbidden`, cu un mesaj care spune ce drept lipsește și de la cine se cere.
 */
export const requirePermission = (
  ctx: ServiceContext,
  module: PermissionModule,
  action: PermissionAction,
): Result<Actor> => {
  const actor = ctx.actor
  if (!actor || !isActive(actor)) return forbidden(SIGNED_OUT)
  if (!can(actor, module, action)) {
    return forbidden(
      `Îți lipsește dreptul „${ACTION_LABELS[action]}” la ${moduleInfo(module).label}. Cere-i unui administrator să ți-l dea.`,
    )
  }
  return ok(actor)
}

/** Pentru Echipa și ce mai e doar al administratorului. */
export const requireAdmin = (ctx: ServiceContext): Result<Actor> => {
  const actor = ctx.actor
  if (!actor || !isActive(actor)) return forbidden(SIGNED_OUT)
  if (!isAdmin(actor)) return forbidden('Doar un administrator poate face asta.')
  return ok(actor)
}

/** Erorile zod ca mesaje pe câmp: primul mesaj pentru fiecare câmp. */
export const fieldErrors = (error: z.ZodError): Record<string, string> => {
  const fields: Record<string, string> = {}
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join('.') : '_'
    if (!(key in fields)) fields[key] = issue.message
  }
  return fields
}

/** Intrare nevalidă: un mesaj general și mesajele pe câmp. */
export const invalidInput = (error: z.ZodError): Failure =>
  invalid('Verifică ce e marcat cu roșu și încearcă din nou.', fieldErrors(error))

/** Eroare Postgres de unicitate (23505), cu numele constrângerii. */
export const uniqueViolation = (error: unknown): string | null => {
  const cause = (error as { cause?: unknown })?.cause ?? error
  const pg = cause as { code?: string; constraint?: string }
  return pg?.code === '23505' ? (pg.constraint ?? '') : null
}

/** Cel mai mare număr dintr-o coloană `integer` din Postgres. */
export const MAX_INT = 2_147_483_647

/**
 * Id-urile și versiunile din adrese și formulare: un număr întreg sau un text doar cu cifre, între 1 și
 * MAX_INT. Altceva (`-1`, `1e3`, `99999999999`) e refuzat aici, înainte să ajungă în SQL (unde ar da
 * eroare 500 în loc de „nu există”).
 */
export const idSchema = z
  .union([z.number().int(), z.string().regex(/^[0-9]{1,10}$/)])
  .transform(Number)
  .pipe(z.number().int().min(1).max(MAX_INT))

/** Id-ul ca număr, sau null dacă nu poate fi unul. */
export const parseId = (value: unknown): number | null => {
  const parsed = idSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
