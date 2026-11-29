/**
 * Conturile echipei și tabelele Better Auth (1.7.3 sau mai nou: fără coloana `issuer` din 1.7.0–1.7.2).
 * Cheile TS sunt exact numele câmpurilor Better Auth (adaptorul Drizzle caută după cheie, nu după
 * numele coloanei). Tabelele au nume la plural (`user` e cuvânt rezervat în Postgres), deci
 * adaptorul primește `schema: { user: users, session: sessions, account: accounts, verification: verifications,
 * rateLimit: rateLimits }`.
 * Id-urile sunt text, ca la Better Auth.
 *
 * Un coleg care a scris ceva (note, istoric, oferte) nu se mai șterge: cheile spre el sunt
 * `restrict`, iar contul se oprește cu `active = false`. Doar sesiunile și parola se șterg odată cu el.
 */
import { sql } from 'drizzle-orm'
import { bigint, boolean, check, index, integer, jsonb, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core'

import { moment, timestamps, version } from './columns'
import type { TeamRole, UserPermissions } from './values'

/** Id text aleator; Better Auth își pune singur id-ul, asta e pentru inserările noastre (copiere, teste). */
const textId = () =>
  text()
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())

export const users = pgTable(
  'users',
  {
    id: textId(),
    // Câmpurile Better Auth
    name: text().notNull(),
    email: text().notNull(),
    emailVerified: boolean().notNull().default(false),
    image: text(),
    ...timestamps(),
    // Câmpurile noastre. Toate au valoare implicită: Better Auth scrie doar câmpurile pe care le știe.
    /** Poate tot, inclusiv echipa. Bifele din `permissions` nu mai contează. */
    isAdmin: boolean().notNull().default(false),
    /** „Poate intra”. Un cont oprit nu intră, dar notele și istoricul lui rămân. */
    active: boolean().notNull().default(true),
    /** Presetarea aleasă pe ecran; serviciul ține `isAdmin` la zi când rolul e „admin”. */
    role: text().$type<TeamRole>().notNull().default('altfel'),
    /** Drepturile efective, copiate din presetare la salvare (sau bifate de mână la „altfel”). */
    permissions: jsonb().$type<UserPermissions>().notNull().default({}),
    /** „Ultima intrare”, scrisă de admin cel mult o dată la câteva minute. */
    lastSeenAt: moment(),
    /** Crește la fiecare schimbare din Echipa / Contul meu (nu la login), contra salvărilor simultane. */
    version: version(),
  },
  (t) => [
    uniqueIndex('users_email_unique').on(t.email),
    // Rolul „Administrator” și bifa isAdmin merg mereu împreună (altfel ecranul ar arăta altceva decât drepturile).
    check('users_role_admin_check', sql`(role = 'admin') = is_admin`),
  ],
)

export const sessions = pgTable(
  'sessions',
  {
    id: textId(),
    expiresAt: moment().notNull(),
    token: text().notNull(),
    ...timestamps(),
    ipAddress: text(),
    userAgent: text(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
  },
  (t) => [
    uniqueIndex('sessions_token_unique').on(t.token),
    index('sessions_user_id_idx').on(t.userId),
    // Pentru curățarea sesiunilor expirate.
    index('sessions_expires_at_idx').on(t.expiresAt),
  ],
)

/** Parola stă aici (providerId „credential”), nu la utilizator. Fără rând aici = n-a setat încă parola. */
export const accounts = pgTable(
  'accounts',
  {
    id: textId(),
    accountId: text().notNull(),
    providerId: text().notNull(),
    userId: text()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    accessToken: text(),
    refreshToken: text(),
    idToken: text(),
    accessTokenExpiresAt: moment(),
    refreshTokenExpiresAt: moment(),
    scope: text(),
    password: text(),
    ...timestamps(),
  },
  (t) => [
    index('accounts_user_id_idx').on(t.userId),
    // Better Auth recunoaște contul după perechea asta și refuză când găsește două rânduri.
    uniqueIndex('accounts_provider_account_unique').on(t.providerId, t.accountId),
  ],
)

/**
 * Coduri de unică folosință ale Better Auth. Aici stau și linkurile „Trimite-i link să-și pună
 * parola” (fluxul de resetare a parolei), cu termen de expirare: nu e nevoie de alt tabel.
 */
export const verifications = pgTable(
  'verifications',
  {
    id: textId(),
    identifier: text().notNull(),
    value: text().notNull(),
    expiresAt: moment().notNull(),
    ...timestamps(),
  },
  (t) => [index('verifications_identifier_idx').on(t.identifier)],
)

/**
 * Limita de încercări a Better Auth (login, cereri de link pentru parolă), ținută în bază: pe Plesk,
 * Passenger poate porni mai multe procese, iar o limită în memorie ar fi separată în fiecare.
 * Cheia e IP + adresa cererii. Better Auth șterge singur rândurile vechi.
 */
export const rateLimits = pgTable(
  'rate_limits',
  {
    id: textId(),
    key: text().notNull(),
    count: integer().notNull(),
    /** Ultima încercare, în milisecunde (Date.now()), cum o scrie Better Auth. */
    lastRequest: bigint({ mode: 'number' }).notNull(),
  },
  (t) => [uniqueIndex('rate_limits_key_unique').on(t.key), index('rate_limits_last_request_idx').on(t.lastRequest)],
)
