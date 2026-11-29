'use client'

/**
 * Login-ul din browser. Intrarea, „Am uitat parola” și parola nouă trec prin /api/auth (nu prin
 * server actions), ca să se aplice limita de încercări a Better Auth.
 */
import { createAuthClient } from 'better-auth/react'

import { AUTH_LIMITS, waitText, type AuthLimit } from './auth-env'

export const authClient = createAuthClient({ basePath: '/api/auth' })

type AuthError = { status?: number; code?: string; message?: string } | null | undefined

/**
 * Mesajul pentru om, după codul de eroare din Better Auth. `action` spune ce limită s-a atins, ca
 * timpul de așteptare din mesaj să fie cel adevărat (un minut la intrare, 5 minute la linkuri).
 */
export const authErrorMessage = (error: AuthError, action: AuthLimit = 'signIn'): string => {
  if (!error) return 'Ceva n-a mers. Încearcă din nou.'
  if (error.status === 429) {
    return `Prea multe încercări de pe acest calculator. Încearcă din nou peste cel mult ${waitText(AUTH_LIMITS[action].window)}.`
  }
  switch (error.code) {
    case 'INVALID_EMAIL_OR_PASSWORD':
      return 'Emailul sau parola nu se potrivesc. Verifică-le și încearcă din nou.'
    case 'INVALID_EMAIL':
      return 'Scrie o adresă de email întreagă, de forma nume@exemplu.ro.'
    case 'ACCOUNT_DISABLED':
      return error.message || 'Contul tău e oprit. Vorbește cu un administrator.'
    case 'INVALID_TOKEN':
      return 'Linkul nu mai e bun: a expirat sau a fost deja folosit. Cere unul nou.'
    case 'PASSWORD_TOO_SHORT':
      return 'Parola e prea scurtă: cel puțin 10 caractere.'
    case 'PASSWORD_TOO_LONG':
      return 'Parola e prea lungă: cel mult 128 de caractere.'
    default:
      return 'Ceva n-a mers. Încearcă din nou peste puțin timp.'
  }
}
