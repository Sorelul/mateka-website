/**
 * Login-ul adminului: Better Auth (email + parolă), cu sesiunile și conturile în baza nouă.
 *
 * - Fără înregistrare publică: conturile le face administratorul (Echipa) sau `npm run admin:create`.
 *   Rutele Better Auth pe care nu le folosim sunt oprite (`disabledPaths`, răspund 404).
 * - Fără cache al sesiunii în cookie: la fiecare cerere, sesiunea se citește din bază, iar colegul
 *   (activ, administrator, bife) se recitește prin `loadActor` (src/lib/session.ts).
 * - Un cont oprit nu mai poate intra (hook-ul de la crearea sesiunii).
 * - Linkul de parolă (cont nou sau parolă uitată) e bun 24 de ore și o singură dată; după ce omul își
 *   pune parola, celelalte linkuri ale lui nu mai merg, iar sesiunile vechi se închid.
 * - Limita de încercări stă în bază (Passenger poate porni mai multe procese), pe IP-ul clientului.
 * - Cookie-uri doar pe subdomeniul adminului; `Secure` când BETTER_AUTH_URL e https.
 *
 * Fără `server-only` și fără importuri din Next: îl folosește și scriptul de linie de comandă.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

import { passwordLinkEmail, sendEmail } from '@mateka/core/email'
import { endPasswordLinks, passwordChanged } from '@mateka/core/users'
import { getDb } from '@mateka/db'
import { accounts, rateLimits, sessions, users, verifications } from '@mateka/db/schema'
import { betterAuth } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { and, eq } from 'drizzle-orm'

import { COOKIE_PREFIX } from './auth-cookie'
import { AUTH_LIMITS, authSecretProblem, readAuthUrl } from './auth-env'

export const AUTH_BASE_PATH = '/api/auth'
/** Pagina pe care se pune parola (cont nou sau parolă uitată). */
export const SET_PASSWORD_PATH = '/parola-noua'
export const MIN_PASSWORD_LENGTH = 10
/** Cât e bun linkul de parolă. */
export const PASSWORD_LINK_SECONDS = 60 * 60 * 24

/**
 * Rutele Better Auth pe care adminul nu le folosește: fără înregistrare, fără conturi Google & co.,
 * fără schimbarea emailului sau ștergerea contului de către om (le face administratorul, la Echipa).
 * Folosim doar: /sign-in/email, /sign-out, /get-session, /request-password-reset, /reset-password(/:cod)
 * și /change-password (Contul meu). Sesiunile celorlalți le închide serviciul, nu omul din browser.
 */
export const DISABLED_AUTH_PATHS = [
  '/sign-up/email',
  '/sign-in/social',
  '/link-social',
  '/unlink-account',
  '/list-accounts',
  '/account-info',
  '/refresh-token',
  '/get-access-token',
  '/update-user',
  '/change-email',
  '/delete-user',
  '/delete-user/callback',
  '/send-verification-email',
  '/verify-email',
  '/list-sessions',
  '/revoke-session',
  '/revoke-sessions',
  '/revoke-other-sessions',
  '/update-session',
]

/**
 * Originile din care se poate intra. Local, „localhost” și „127.0.0.1” sunt același calculator, dar
 * pentru browser sunt adrese diferite: le acceptăm pe amândouă (doar pentru adrese locale).
 */
const trustedOriginsFor = (baseURL: URL): string[] => {
  const loopback = ['localhost', '127.0.0.1']
  if (!loopback.includes(baseURL.hostname)) return [baseURL.origin]
  return loopback.map((host) => `${baseURL.protocol}//${host}${baseURL.port ? `:${baseURL.port}` : ''}`)
}

/**
 * De unde aflăm IP-ul clientului pentru limita de încercări:
 * - CLIENT_IP_HEADER: headerul pus de proxy (implicit `x-forwarded-for`; pe Plesk, recomandat
 *   `x-real-ip`, pe care nginx îl scrie din `$remote_addr`, deci clientul nu-l poate falsifica);
 * - TRUSTED_PROXIES: adresele proxy-urilor noastre (pe lângă 127.0.0.1 și ::1), separate prin virgulă.
 *   Într-un `x-forwarded-for` cu mai multe adrese, se ia ultima care nu e a unui proxy de-al nostru;
 *   ce a scris clientul în față nu contează.
 */
const ipAddressOptions = () => ({
  ipAddressHeaders: [(process.env.CLIENT_IP_HEADER || 'x-forwarded-for').trim().toLowerCase()],
  trustedProxies: [
    '127.0.0.1',
    '::1',
    ...(process.env.TRUSTED_PROXIES ?? '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
  ],
})

// ——— Linkul de parolă ———

type LinkSlot = { url: string | null; deliver: boolean; delivered: boolean; error: string | null }

/**
 * Când adminul (sau linia de comandă) cere linkul, îl prindem aici ca să-l poată și afișa.
 * Pe globalThis, ca instanța Better Auth (`getAuth`): Next încarcă fișierul de mai multe ori (ruta
 * /api/auth și paginile/acțiunile au copii separate), iar instanța făcută de o copie trebuie să vadă
 * slotul pus de alta. Altfel Echipa ar spune „n-am putut face linkul” deși linkul s-a făcut și trimis.
 */
const globalForLinks = globalThis as typeof globalThis & { __matekaLinkCapture?: AsyncLocalStorage<LinkSlot> }
const linkCapture = (globalForLinks.__matekaLinkCapture ??= new AsyncLocalStorage<LinkSlot>())

const hasPassword = async (userId: string): Promise<boolean> => {
  const rows = await getDb()
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')))
  return rows.length > 0
}

const deliverPasswordLink = async (user: { id: string; name: string; email: string }, url: string) => {
  const email = passwordLinkEmail({ name: user.name, url, kind: (await hasPassword(user.id)) ? 'reset' : 'invite' })
  return sendEmail({ to: [user.email], ...email })
}

const sendResetPassword = async ({ user, url }: { user: { id: string; name: string; email: string }; url: string }) => {
  const [row] = await getDb().select({ active: users.active }).from(users).where(eq(users.id, user.id))
  const slot = linkCapture.getStore()
  if (!row?.active) {
    // Unui cont oprit nu-i trimitem nimic; răspunsul către browser rămâne același.
    console.info('[auth] Link de parolă cerut pentru un cont oprit: nu se trimite.')
    return
  }
  if (slot) {
    slot.url = url
    if (!slot.deliver) return
    try {
      const result = await deliverPasswordLink(user, url)
      slot.delivered = result.sent
    } catch (error) {
      slot.error = error instanceof Error ? error.message : String(error)
    }
    return
  }
  // „Am uitat parola” din pagina de login: nu așteptăm emailul, ca timpul de răspuns să nu arate
  // dacă adresa are cont.
  void deliverPasswordLink(user, url).catch((error) => console.error('[auth] Emailul cu linkul n-a plecat:', error))
}

/**
 * Face un link de setare a parolei pentru contul cu emailul dat (cont nou sau parolă uitată), bun 24 de ore.
 * Cu `deliver`, îl și trimite pe email (prin Resend; fără cheie, local apare în consolă).
 * Întoarce null dacă nu există cont activ cu emailul ăsta. Pentru Echipa și `npm run admin:create`.
 */
export const createPasswordLink = async (
  email: string,
  options: { deliver: boolean },
): Promise<{ url: string; delivered: boolean; error: string | null } | null> => {
  const slot: LinkSlot = { url: null, deliver: options.deliver, delivered: false, error: null }
  await linkCapture.run(slot, () =>
    getAuth().api.requestPasswordReset({ body: { email: email.trim().toLowerCase(), redirectTo: SET_PASSWORD_PATH } }),
  )
  return slot.url ? { url: slot.url, delivered: slot.delivered, error: slot.error } : null
}

// ——— Configurația ———

/** O instanță nouă, după variabilele de acum. Aplicația folosește `getAuth()`; testele o fac direct. */
export const createAuth = () => {
  const secretProblem = authSecretProblem(process.env.BETTER_AUTH_SECRET)
  if (secretProblem) throw new Error(secretProblem)
  const baseURL = readAuthUrl()

  return betterAuth({
    appName: 'Mateka admin',
    baseURL: baseURL.origin,
    basePath: AUTH_BASE_PATH,
    secret: process.env.BETTER_AUTH_SECRET,
    trustedOrigins: trustedOriginsFor(baseURL),
    disabledPaths: DISABLED_AUTH_PATHS,
    database: drizzleAdapter(getDb(), {
      provider: 'pg',
      transaction: true,
      // Tabelele noastre au nume la plural; cheile sunt numele modelelor din Better Auth.
      schema: { user: users, session: sessions, account: accounts, verification: verifications, rateLimit: rateLimits },
    }),
    // Fără `user.additionalFields` pentru isAdmin, active, role sau permissions, intenționat: un câmp
    // declarat acolo poate fi trimis de om prin rutele Better Auth (înregistrare, /update-user) și și-ar
    // putea da singur drepturi. Le citim și le scriem doar prin Drizzle, din serviciile noastre.
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: PASSWORD_LINK_SECONDS,
      // Parolă nouă = toate sesiunile vechi se închid (și cea de pe telefonul pierdut).
      revokeSessionsOnPasswordReset: true,
      sendResetPassword,
      // Și celelalte linkuri de parolă trimise înainte nu mai merg.
      onPasswordReset: async ({ user }) => {
        await endPasswordLinks(getDb(), user.id)
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 14,
      updateAge: 60 * 60 * 24,
      // Fără cache în cookie: un cont oprit iese la următoarea cerere, nu după câteva minute.
      cookieCache: { enabled: false },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 60,
      max: 100,
      customRules: Object.fromEntries(
        Object.values(AUTH_LIMITS).map(({ path, window, max }) => [path, { window, max }]),
      ),
    },
    advanced: {
      cookiePrefix: COOKIE_PREFIX,
      useSecureCookies: baseURL.protocol === 'https:',
      // Cookie-urile rămân doar pe admin. (fără Domain=.matekaprodistribution.ro).
      crossSubDomainCookies: { enabled: false },
      ipAddress: ipAddressOptions(),
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const [row] = await getDb()
              .select({ active: users.active })
              .from(users)
              .where(eq(users.id, session.userId))
            if (!row?.active) {
              throw APIError.from('FORBIDDEN', {
                code: 'ACCOUNT_DISABLED',
                message: 'Contul tău e oprit. Vorbește cu un administrator dacă trebuie să intri.',
              })
            }
          },
        },
      },
    },
    hooks: {
      // „Schimbă parola” închide mereu celelalte sesiuni, orice ar trimite browserul.
      before: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/change-password') return
        return { context: { ...ctx, body: { ...(ctx.body as object), revokeOtherSessions: true } } }
      }),
      // După „Schimbă parola” din Contul meu: linkurile de parolă încă valabile nu mai merg, iar schimbarea
      // intră în istoric. Doar când Better Auth a reușit (altfel întoarce o eroare, nu utilizatorul).
      // Parola e deja schimbată aici: dacă istoricul nu se poate scrie, omul tot vede „parola s-a schimbat”.
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/change-password') return
        const returned = ctx.context.returned as { user?: { id?: string } } | APIError | undefined
        if (!returned || returned instanceof APIError || !returned.user?.id) return
        try {
          await passwordChanged(getDb(), returned.user.id, new Date())
        } catch (error) {
          console.error('[auth] parola s-a schimbat, dar istoricul și linkurile vechi nu s-au putut actualiza', error)
        }
      }),
    },
    telemetry: { enabled: false },
  })
}

export type Auth = ReturnType<typeof createAuth>

const globalForAuth = globalThis as typeof globalThis & { __matekaAuth?: Auth }

/** Instanța comună, făcută la prima folosire (nu la build, când pot lipsi variabilele). */
export const getAuth = (): Auth => {
  globalForAuth.__matekaAuth ??= createAuth()
  return globalForAuth.__matekaAuth
}
