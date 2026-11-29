/**
 * Contractul cu Cereri (ARHITECTURA.md, „Etapa 2”): cum se leagă o cerere nouă de un client, după
 * regulile de azi (apps/site/src/lib/customers.ts), și căutarea de clienți pentru alegerea de mână.
 *
 * Regulile:
 * - Telefonul e cheia principală: același număr normalizat (0722…, +40 722…, 0040722…) = același client.
 *   Dacă numărul e la mai mulți clienți, sau emailul e al altui client, cererea e „de verificat”.
 *   Un email nou (al nimănui) se adaugă la client.
 * - Doar emailul identic leagă tot, dar cererea e mereu „de verificat” (oamenii își împart adrese);
 *   telefonul nou se adaugă la client.
 * - Un client are cel mult 10 telefoane și 10 emailuri (ca formularul): peste, contactul nou nu se adaugă,
 *   iar cererea e „de verificat”, cu motivul.
 * - Fără nicio potrivire, clientul se creează din cerere (`source` = 'site' sau 'telefon').
 * - Fără telefon care să arate a număr și fără email: nicio legătură (`customerId: null`), cu motivul
 *   „de verificat”, ca un coleg să lege cererea de mână.
 * Nu folosim IP-ul (pe rețelele mobile mulți au același IP) și nici numele (greșeli, omonime).
 */
import type { DbOrTx } from '@mateka/db'
import { customerEmails, customerPhones, customers } from '@mateka/db/schema'
import type { CustomerSource, QuoteOrigin } from '@mateka/db/values'
import { asc, count, desc, eq, sql } from 'drizzle-orm'

import { writeAudit } from '../audit'
import { CUSTOMER_LIMITS } from '../forms/customers'
import { can } from '../permissions'
import { normalizeEmail, normalizePhone } from '../search'
import { ok, requirePermission, type Result, type ServiceContext } from './context'
import {
  customerSearchCondition,
  customerSearchText,
  emailRows,
  insertContacts,
  loadEmails,
  loadPhones,
  nextVersion,
  phoneRows,
  refreshCustomerDerived,
  requestStats,
} from './customers-common'

export type LinkContact = {
  name: string
  phone: string
  email?: string | null
  /** Se pune doar la un client nou (adresa de livrare a unei cereri nu schimbă adresa unui client vechi). */
  address?: string | null
}

export type LinkOptions = {
  /** Colegul care a scris cererea (la telefon); gol = formularul de pe site. Intră în istoric. */
  actorId?: string | null
  /**
   * De unde vine cererea: dă `source` la un client nou. Cererile îl trimit mereu; implicit (doar ca plasă)
   * e „telefon” când există `actorId`, altfel „site”.
   */
  origin?: QuoteOrigin
  /** Momentul cererii (implicit acum). */
  now?: Date
}

export type CustomerLink = {
  /**
   * Clientul găsit sau creat. Null = nicio legătură: cel care cheamă scrie cererea fără client și cu
   * `customerReview = review` (de exemplu REVIEW_NO_CONTACT). Cereri o arată la „De verificat”; în Clienți
   * nu apare (nu e a niciunui client).
   */
  customerId: number | null
  /** De ce trebuie verificată legătura de un om (se scrie în `quote_requests.customerReview`); null = sigură. */
  review: string | null
}

export const REVIEW_PHONE_MANY = 'Telefonul apare la mai mulți clienți: verifică la care aparține cererea.'
export const REVIEW_EMAIL_MANY = 'Emailul apare la mai mulți clienți: verifică la care aparține cererea.'
export const REVIEW_EMAIL_ONLY = 'Legată doar după email (telefon nou): verifică dacă e același client.'
export const REVIEW_NO_CONTACT =
  'Telefonul nu arată a număr și nu are email: alege clientul de mână sau completează telefonul.'
export const REVIEW_TOO_MANY_PHONES = `Clientul are deja ${CUSTOMER_LIMITS.phones} telefoane: numărul din cerere nu s-a adăugat. Verifică datele clientului.`
export const REVIEW_TOO_MANY_EMAILS = `Clientul are deja ${CUSTOMER_LIMITS.emails} emailuri: adresa din cerere nu s-a adăugat. Verifică datele clientului.`
export const REVIEW_CUSTOMER_CHANGED =
  'Clientul potrivit a fost unit sau șters chiar în clipa asta: alege clientul de mână.'
export const reviewPhoneEmailConflict = (phoneOwner: string, emailOwner: string) =>
  `Telefonul e al lui ${phoneOwner}, dar emailul e al lui ${emailOwner}: verifică dacă e același client.`

const SOURCE_FOR_ORIGIN: Record<QuoteOrigin, CustomerSource> = { site: 'site', telefon: 'telefon' }
const ORIGIN_WORDS: Record<QuoteOrigin, string> = { site: 'din cererea de pe site', telefon: 'din cererea primită la telefon' }

/** De câte ori se reia potrivirea când clientul găsit dispare (unit, șters) înainte să-l blocăm. */
const MATCH_PASSES = 2

type Match = { id: number; name: string }

/** Clienții cu telefonul sau emailul dat (cel mult doi: ajunge ca să știm că sunt mai mulți). Cel mai recent schimbat, primul. */
const matchesByPhone = (db: DbOrTx, key: string): Promise<Match[]> =>
  db
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .innerJoin(customerPhones, eq(customerPhones.customerId, customers.id))
    .where(eq(customerPhones.normalized, key))
    .orderBy(desc(customers.updatedAt), desc(customers.id))
    .limit(2)

const matchesByEmail = (db: DbOrTx, key: string): Promise<Match[]> =>
  db
    .select({ id: customers.id, name: customers.name })
    .from(customers)
    .innerJoin(customerEmails, eq(customerEmails.customerId, customers.id))
    .where(eq(customerEmails.normalized, key))
    .orderBy(desc(customers.updatedAt), desc(customers.id))
    .limit(2)

/**
 * Două cereri în aceeași clipă, cu același telefon nou, ar crea doi clienți. Blocarea (până la sfârșitul
 * tranzacției celui care cheamă) le pune una după alta. Cheile în aceeași ordine, ca să nu se blocheze reciproc.
 */
const lockKeys = async (db: DbOrTx, keys: string[]) => {
  for (const key of [...keys].sort()) {
    await db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`customer-link:${key}`}, 0))`)
  }
}

/**
 * Blochează clientul găsit până la sfârșitul tranzacției: o unire sau o ștergere (care îl iau `FOR UPDATE`)
 * așteaptă până se salvează cererea, deci o văd și o mută / refuză ștergerea. `NO KEY UPDATE`, nu `SHARE`:
 * două legări care țin `SHARE` și apoi vor să-i schimbe rândul (contact nou) s-ar bloca reciproc.
 * False dacă între timp clientul a fost unit sau șters.
 */
const lockCustomer = async (db: DbOrTx, customerId: number): Promise<boolean> =>
  (await db.select({ id: customers.id }).from(customers).where(eq(customers.id, customerId)).for('no key update')).length > 0

const joinReviews = (...reasons: (string | null)[]): string | null => reasons.filter(Boolean).join(' ') || null

/**
 * Adaugă un telefon sau un email la un client găsit, la sfârșitul listei, și crește versiunea (formularele
 * deschise văd schimbarea). La limită (10) nu adaugă nimic și întoarce motivul „de verificat”.
 */
const addContact = async (
  db: DbOrTx,
  customerId: number,
  contact: { phone?: string; email?: string },
  options: { actorId: string | null; origin: QuoteOrigin; now: Date },
): Promise<string | null> => {
  if (contact.phone) {
    const existing = await loadPhones(db, customerId)
    if (existing.length >= CUSTOMER_LIMITS.phones) return REVIEW_TOO_MANY_PHONES
    const position = existing.reduce((highest, row) => Math.max(highest, row.position + 1), 0)
    await insertContacts(db, customerId, phoneRows([contact.phone]), [], { phone: position })
  }
  if (contact.email) {
    const existing = await loadEmails(db, customerId)
    if (existing.length >= CUSTOMER_LIMITS.emails) return REVIEW_TOO_MANY_EMAILS
    const position = existing.reduce((highest, row) => Math.max(highest, row.position + 1), 0)
    await insertContacts(db, customerId, [], emailRows([contact.email]), { email: position })
  }
  await refreshCustomerDerived(db, customerId, { version: nextVersion(), updatedAt: options.now })
  const what = contact.phone
    ? `Telefon nou ${ORIGIN_WORDS[options.origin]}: ${contact.phone}.`
    : `Email nou ${ORIGIN_WORDS[options.origin]}: ${contact.email}.`
  await writeAudit(db, {
    actorId: options.actorId,
    entity: 'customer',
    entityId: customerId,
    action: 'update',
    summary: what,
    changes: contact.phone ? { phones: { from: null, to: contact.phone } } : { emails: { from: null, to: contact.email } },
    at: options.now,
  })
  return null
}

/**
 * Găsește clientul unei cereri sau îl creează. Rulează în tranzacția celui care cheamă (`tx`), deci
 * clientul nou și cererea se salvează împreună sau deloc.
 *
 * Fără verificare de drepturi, intenționat: o face serviciul cererii înainte (formularul de pe site nu are
 * cont; o cerere la telefon cere drept la `cereri`). Clientul creat sau completat aici e o urmare a cererii,
 * nu o acțiune în Clienți: un coleg cu drept doar la cereri trebuie să poată primi o cerere la telefon.
 *
 * Reguli pentru cel care cheamă (ordinea blocărilor; altfel două tranzacții se pot aștepta una pe alta):
 * - se cheamă ÎNAINTE de orice blocare pe un rând din `quote_requests` (de exemplu legarea din nou a unei
 *   cereri vechi: întâi `linkCustomer`, apoi `SELECT … FOR UPDATE` pe cerere). O unire de clienți ia întâi
 *   clienții și apoi cererile lor; ordinea inversă ar da deadlock;
 * - tranzacția e READ COMMITTED (implicit în Postgres): după ce așteaptă o unire, potrivirea se reia și vede
 *   clientul păstrat;
 * - o eroare Postgres 40P01 (deadlock) sau 23503 (clientul a dispărut între timp) se traduce în `conflict`
 *   („Încearcă din nou”) sau se reia o dată toată tranzacția.
 * Clientul găsit rămâne blocat (`FOR NO KEY UPDATE`) până la sfârșitul tranzacției, ca să nu fie unit sau
 * șters înainte să se scrie cererea; dacă dispare chiar între potrivire și blocare, potrivirea se reia.
 */
export const linkCustomer = async (
  tx: DbOrTx,
  contact: LinkContact,
  options: LinkOptions = {},
): Promise<CustomerLink> => {
  const actorId = options.actorId ?? null
  const origin: QuoteOrigin = options.origin ?? (actorId ? 'telefon' : 'site')
  const now = options.now ?? new Date()
  const context = { actorId, origin, now }

  const phone = normalizePhone(contact.phone)
  const email = normalizeEmail(contact.email)
  if (!phone && !email) return { customerId: null, review: REVIEW_NO_CONTACT }

  await lockKeys(tx, [phone ? `phone:${phone}` : null, email ? `email:${email}` : null].filter((key): key is string => key !== null))

  for (let pass = 1; ; pass += 1) {
    // Clientul a dispărut de două ori la rând între potrivire și blocare: un om alege clientul.
    if (pass > MATCH_PASSES) return { customerId: null, review: REVIEW_CUSTOMER_CHANGED }
    const byPhone = phone ? await matchesByPhone(tx, phone) : []
    const byEmail = email ? await matchesByEmail(tx, email) : []
    const phoneMatch = byPhone[0]
    const emailMatch = byEmail[0]
    const target = phoneMatch ?? emailMatch
    if (!target) break
    // Unit sau șters între potrivire și blocare: încă o potrivire, care vede clientul păstrat.
    if (!(await lockCustomer(tx, target.id))) continue

    if (phoneMatch) {
      let review: string | null = null
      if (byPhone.length > 1) review = REVIEW_PHONE_MANY
      else if (emailMatch && !byEmail.some((match) => match.id === phoneMatch.id)) {
        review = reviewPhoneEmailConflict(phoneMatch.name, emailMatch.name)
      }
      // Emailul nou se adaugă doar dacă nu e al nimănui (altfel ar ajunge la doi clienți).
      if (email && byEmail.length === 0) {
        review = joinReviews(review, await addContact(tx, phoneMatch.id, { email: contact.email!.trim() }, context))
      }
      return { customerId: phoneMatch.id, review }
    }

    const review = byEmail.length > 1 ? REVIEW_EMAIL_MANY : REVIEW_EMAIL_ONLY
    const skipped = phone ? await addContact(tx, emailMatch!.id, { phone: contact.phone.trim() }, context) : null
    return { customerId: emailMatch!.id, review: joinReviews(review, skipped) }
  }

  const fields = {
    name: contact.name.trim() || 'Client fără nume',
    company: null,
    cui: null,
  }
  const phones = phone ? phoneRows([contact.phone]) : []
  const emails = email ? emailRows([contact.email!]) : []
  const [created] = await tx
    .insert(customers)
    .values({
      ...fields,
      kind: 'person',
      address: contact.address?.trim() || null,
      source: SOURCE_FOR_ORIGIN[origin],
      primaryPhone: phones[0]?.number ?? null,
      searchText: customerSearchText(fields, phones, emails),
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: customers.id })
  await insertContacts(tx, created!.id, phones, emails)
  await writeAudit(tx, {
    actorId,
    entity: 'customer',
    entityId: created!.id,
    action: 'create',
    summary: `Client nou, ${ORIGIN_WORDS[origin]}: „${fields.name}”.`,
    at: now,
  })
  return { customerId: created!.id, review: null }
}

// ——— Căutarea pentru alegerea clientului (din cereri) ———

export type CustomerPickerItem = {
  id: number
  name: string
  company: string | null
  primaryPhone: string | null
  email: string | null
  /** Null fără „Vede” la Cereri. */
  requestCount: number | null
}

export const CUSTOMER_PICKER_LIMIT = 10

/**
 * Clienții care se potrivesc cu ce s-a scris (nume, firmă, CUI, telefon după cifre, email), pentru
 * „Alege clientul” la o cerere. Merge cu dreptul de a vedea clienții sau cu cel de a schimba cererile
 * (cine leagă o cerere de client trebuie să-l poată găsi). Fără text, lista e goală.
 */
export const searchCustomers = async (
  ctx: ServiceContext,
  query: string | null | undefined,
): Promise<Result<{ items: CustomerPickerItem[]; total: number; limit: number }>> => {
  const allowed = requirePermission(ctx, 'clienti', 'read')
  if (!allowed.ok && !can(ctx.actor, 'cereri', 'update')) return allowed
  const seesRequests = can(ctx.actor, 'cereri', 'read')

  const where = customerSearchCondition(query)
  if (!where) return ok({ items: [], total: 0, limit: CUSTOMER_PICKER_LIMIT })

  const stats = requestStats(ctx.db)
  const firstEmail = sql<string | null>`(select ${customerEmails.email} from ${customerEmails} where ${customerEmails.customerId} = ${customers.id} order by ${customerEmails.position}, ${customerEmails.id} limit 1)`
  const [rows, totals] = await Promise.all([
    ctx.db
      .select({
        id: customers.id,
        name: customers.name,
        company: customers.company,
        primaryPhone: customers.primaryPhone,
        email: firstEmail,
        requestCount: sql<number>`coalesce(${stats.requestCount}, 0)`.mapWith(Number),
      })
      .from(customers)
      .leftJoin(stats, eq(stats.customerId, customers.id))
      .where(where)
      .orderBy(
        seesRequests ? sql`${stats.lastRequestAt} desc nulls last` : desc(customers.updatedAt),
        asc(customers.name),
        asc(customers.id),
      )
      .limit(CUSTOMER_PICKER_LIMIT),
    ctx.db.select({ total: count() }).from(customers).where(where),
  ])
  return ok({
    items: rows.map((row) => ({ ...row, requestCount: seesRequests ? row.requestCount : null })),
    total: totals[0]?.total ?? 0,
    limit: CUSTOMER_PICKER_LIMIT,
  })
}
