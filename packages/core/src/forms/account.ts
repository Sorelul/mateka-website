/**
 * Contul meu: numele și parola proprie. Fără nimic de pe server.
 * Parola se schimbă prin Better Auth (`/change-password`, din browser, cu limita lui de încercări);
 * aici sunt doar regulile formularului și mesajele pentru erorile lui.
 */
import { z } from 'zod'

import { teamNameSchema } from './team'

/** La fel ca la login (`MIN_PASSWORD_LENGTH` din apps/admin/src/lib/auth.ts). */
/** Versiunea veche: un administrator a schimbat contul între timp; ecranul cere reîncărcarea. */
export const ACCOUNT_CONFLICT = 'Un administrator ți-a schimbat contul între timp. Reîncarcă pagina.'

export const PASSWORD_MIN_LENGTH = 10
export const PASSWORD_MAX_LENGTH = 128

export const accountNameSchema = z.object({ name: teamNameSchema })
export type AccountNameValues = z.input<typeof accountNameSchema>

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, 'Scrie parola pe care o ai acum.').max(PASSWORD_MAX_LENGTH, 'Parola e prea lungă.'),
    newPassword: z
      .string()
      .min(PASSWORD_MIN_LENGTH, `Parola nouă trebuie să aibă cel puțin ${PASSWORD_MIN_LENGTH} caractere.`)
      .max(PASSWORD_MAX_LENGTH, `Parola nouă e prea lungă: cel mult ${PASSWORD_MAX_LENGTH} de caractere.`),
    repeat: z.string().min(1, 'Scrie parola nouă încă o dată.'),
  })
  .refine((values) => values.newPassword === values.repeat, {
    path: ['repeat'],
    error: 'Cele două parole noi nu sunt la fel. Scrie-le din nou.',
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    path: ['newPassword'],
    error: 'Parola nouă e la fel cu cea de acum. Alege alta.',
  })

export type PasswordChangeValues = z.input<typeof passwordChangeSchema>

export const emptyPasswordChange: PasswordChangeValues = { currentPassword: '', newPassword: '', repeat: '' }

type AuthError = { status?: number; code?: string; message?: string } | null | undefined

/** Mesajul pentru om după răspunsul Better Auth la `/change-password`. */
export const passwordChangeErrorMessage = (error: AuthError): { message: string; field?: 'currentPassword' | 'newPassword' } => {
  // Better Auth: cel mult 3 încercări la 10 secunde de pe același calculator.
  if (error?.status === 429) return { message: 'Prea multe încercări una după alta. Așteaptă 10 secunde și încearcă din nou.' }
  switch (error?.code) {
    case 'INVALID_PASSWORD':
      return { message: 'Parola de acum nu e bună. Verific-o și încearcă din nou.', field: 'currentPassword' }
    case 'PASSWORD_TOO_SHORT':
      return { message: `Parola nouă e prea scurtă: cel puțin ${PASSWORD_MIN_LENGTH} caractere.`, field: 'newPassword' }
    case 'PASSWORD_TOO_LONG':
      return { message: `Parola e prea lungă: cel mult ${PASSWORD_MAX_LENGTH} de caractere.`, field: 'newPassword' }
    case 'CREDENTIAL_ACCOUNT_NOT_FOUND':
      return { message: 'Contul tău nu are încă parolă. Cere-i unui administrator un link să ți-o pui.' }
    case 'UNAUTHORIZED':
      return { message: 'Nu mai ești în cont. Intră din nou și încearcă iar.' }
    default:
      return { message: 'Parola nu s-a schimbat. Încearcă din nou peste puțin timp.' }
  }
}
