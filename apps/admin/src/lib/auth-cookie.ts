/**
 * Numele cookie-ului de sesiune, separat de configurația Better Auth, ca `proxy.ts` să-l poată
 * verifica fără să încarce tot login-ul. Pe https Better Auth îi pune în față `__Secure-`.
 */
export const COOKIE_PREFIX = 'mateka-admin'

const SESSION_COOKIE = `${COOKIE_PREFIX}.session_token`

/** Doar dacă există cookie-ul (nu dacă e bun): verificarea adevărată se face pe server, la fiecare pagină. */
export const hasSessionCookie = (cookies: { has: (name: string) => boolean }): boolean =>
  cookies.has(SESSION_COOKIE) || cookies.has(`__Secure-${SESSION_COOKIE}`)
