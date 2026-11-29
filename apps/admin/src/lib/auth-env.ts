/**
 * Ce trebuie să fie setat pentru login, verificat la pornirea serverului (src/instrumentation.ts) și la
 * prima folosire a login-ului: o variabilă lipsă sau slabă oprește adminul, nu-l lasă să meargă prost.
 * Fără importuri grele: îl folosește și browserul (limitele, pentru mesaje).
 */

/** Limitele de încercări de pe același IP, într-un singur loc: configurația și mesajele din pagină. */
export const AUTH_LIMITS = {
  /** 10 pe minut: un birou întreg poate ieși pe un singur IP. */
  signIn: { path: '/sign-in/email', window: 60, max: 10 },
  /** Cereri de link „Am uitat parola”. */
  resetRequest: { path: '/request-password-reset', window: 300, max: 3 },
  /** Punerea parolei noi, cu codul din link. */
  reset: { path: '/reset-password', window: 60, max: 5 },
} as const

export type AuthLimit = keyof typeof AUTH_LIMITS

/** „un minut”, „5 minute”, „30 de secunde”: cât trebuie așteptat cel mult. */
export const waitText = (seconds: number): string => {
  if (seconds % 60 === 0) {
    const minutes = seconds / 60
    return minutes === 1 ? 'un minut' : `${minutes} minute`
  }
  return seconds >= 20 ? `${seconds} de secunde` : `${seconds} secunde`
}

export const MIN_SECRET_LENGTH = 32

/** Mesajul de eroare pentru BETTER_AUTH_SECRET, sau null dacă e bun. */
export const authSecretProblem = (value: string | undefined): string | null => {
  if (!value) return 'Lipsește BETTER_AUTH_SECRET (vezi .env.example). Fără el, sesiunile nu pot fi semnate.'
  if (value.length < MIN_SECRET_LENGTH) {
    return `BETTER_AUTH_SECRET e prea scurt: cel puțin ${MIN_SECRET_LENGTH} de caractere (vezi .env.example pentru o comandă care îl generează).`
  }
  return null
}

/** Adresa adminului din BETTER_AUTH_URL; pe server trebuie să fie https. */
export const readAuthUrl = (): URL => {
  const value = process.env.BETTER_AUTH_URL
  if (!value) throw new Error('Lipsește BETTER_AUTH_URL: adresa adminului (vezi .env.example).')
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (process.env.NODE_ENV === 'production' && url.protocol !== 'https:' && !local) {
    throw new Error('BETTER_AUTH_URL trebuie să fie https pe server (cookie-urile de login sunt Secure).')
  }
  return url
}

/** Oprește pornirea dacă login-ul n-ar putea merge sigur. */
export const assertAuthEnv = (): void => {
  const problem = authSecretProblem(process.env.BETTER_AUTH_SECRET)
  if (problem) throw new Error(problem)
  readAuthUrl()
}
