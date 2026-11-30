/**
 * Oferta către client: previzualizarea (exact ce primește clientul), trimiterea pe email și notarea
 * trimiterii pe WhatsApp (ARHITECTURA.md, „Oferta trimisă din admin”).
 * - Pe email pleacă direct (`sendEmail`, nu prin coadă), ca omul să vadă pe loc dacă a mers, și doar dacă
 *   cererea are încă versiunea văzută în previzualizare. Cererea stă blocată cât pleacă emailul: o a doua
 *   apăsare (dublu-click, alt coleg) așteaptă și primește `conflict`, nu un al doilea email.
 * - `quote_offer_sends` (cu tot ce a primit clientul), `offerSent*` și „Așteaptă răspuns” se scriu doar
 *   când `sendEmail` întoarce `sent: true`. Fără cheie Resend (local) sau dacă Resend refuză: eroare clară,
 *   nimic scris.
 * - Pe WhatsApp se deschide `wa.me` cu textul ofertei; trimiterea se notează când omul apasă „Am trimis”,
 *   tot după versiunea văzută.
 * - PDF-ul ofertei (`@mateka/core/pdf/offer`): previzualizarea din oferta în lucru, fiecare trimitere din
 *   instantaneul ei, iar emailul îl are atașat (aceiași octeți la o reîncercare din aceeași zi).
 * Calculele vin din forms/requests (`computeQuote`), textele din requests-emails. Doar pe server.
 */
import { createHash } from 'node:crypto'

import type { DbOrTx, Tx } from '@mateka/db'
import { quoteOfferSends, quoteRequests } from '@mateka/db/schema'
import type { OfferChannel, OfferClient, OfferCompany, OfferSendContent } from '@mateka/db/values'
import { and, count, eq, lte } from 'drizzle-orm'
import { z } from 'zod'

import { writeAudit } from '../audit'
import { sendEmail } from '../email'
import { countRo, formatLei } from '../format'
import { chargedTransportBani, computeQuote, offerProblems } from '../forms/requests'
import type { EmailSender } from '../outbox'
import { offerPdfFileName, renderOfferPdf } from '../pdf/offer'
import {
  idSchema,
  invalid,
  notFound,
  ok,
  parseId,
  requirePermission,
  type Result,
  type ServiceContext,
} from './context'
import { offerMessages, whatsappLinks, type WhatsappLinks } from './requests-emails'
import {
  bumpRequestVersion,
  inTransaction,
  loadItems,
  loadOfferCompany,
  loadRequestSettings,
  lockRequest,
  REQUEST_BAD_REFERENCE,
  REQUEST_NOT_FOUND,
  REQUEST_TOO_LARGE,
  siteUrlFromEnv,
  type RequestItemRow,
  type RequestRow,
  type RequestSettings,
} from './requests-shared'

/** Două trimiteri pe email la mai puțin de atât una de alta cer confirmare (pagină veche, apăsat de două ori). */
export const RESEND_CONFIRM_MS = 10 * 60 * 1000

export const NO_EMAIL_KEY =
  'Emailurile nu sunt configurate pe server, deci oferta nu a plecat. Trimite-o pe WhatsApp sau cere-i administratorului să le configureze.'
export const EMAIL_FAILED = 'Emailul nu a putut fi trimis. Încearcă din nou peste câteva minute sau trimite oferta pe WhatsApp.'
/** Resend n-a răspuns (timp depășit, rețea, eroare la ei): nu știm dacă emailul a plecat. */
export const EMAIL_MAYBE_SENT =
  'Nu știm sigur dacă emailul a plecat: serverul de emailuri n-a răspuns la timp. Întreabă clientul (sau uită-te mai târziu în istoric) înainte să-l trimiți din nou sau pe WhatsApp. Dacă îl retrimiți cu aceeași ofertă, nu pleacă de două ori.'

/**
 * Resend a refuzat cheia (409 `invalid_idempotent_request`): aceeași ofertă a mai ajuns la el în ultimele 24
 * de ore, dar acum emailul e altul (după miezul nopții, cu altă dată; după o schimbare a datelor firmei sau
 * a numelui clientului). Poate a plecat prima dată; nu o trimitem a doua oară, deci omul află ce e de făcut.
 */
export const EMAIL_SENT_EARLIER =
  'Oferta asta a mai fost trimisă (sau încercată) pe email în ultimele 24 de ore, iar de atunci s-a schimbat ceva în email (data, datele firmei sau numele clientului). Ca să nu primească clientul două emailuri, nu o mai trimitem pe email acum. Întreabă clientul dacă a primit-o; dacă nu, trimite-o pe WhatsApp (cu „Descarcă PDF”) sau pe email de mâine.'

/**
 * După eroarea asta nu știm ce s-a întâmplat (nu un „nu” clar de la Resend): fără cod HTTP (timp depășit,
 * rețea), un 5xx la ei, sau o eroare fără cod care arată a rețea. Plus 409: cheia de idempotență a mai
 * fost folosită, cu alt conținut (`invalid_idempotent_request`, vezi `EMAIL_SENT_EARLIER`) sau chiar acum
 * (`concurrent_idempotent_requests`). Adică o ofertă cu aceeași cheie a ajuns deja la Resend și poate a
 * plecat: nu-i spunem omului că n-a plecat.
 */
const outcomeUnknown = (error: unknown): boolean => {
  const status = (error as { statusCode?: unknown })?.statusCode
  if (status === 409) return true
  if (typeof status === 'number') return status >= 500
  if (status === null) return true
  const message = error instanceof Error ? error.message : String(error)
  return /Unable to fetch data|Internal server error|abort|timeout|timed out|network|fetch failed/i.test(message)
}

/** Ce i se spune omului când emailul nu s-a confirmat. */
const emailFailureMessage = (error: unknown): string => {
  const { statusCode, resendName } = (error ?? {}) as { statusCode?: unknown; resendName?: unknown }
  if (statusCode === 409 && resendName === 'invalid_idempotent_request') return EMAIL_SENT_EARLIER
  return outcomeUnknown(error) ? EMAIL_MAYBE_SENT : EMAIL_FAILED
}

/**
 * Cheia pentru Resend: aceeași ofertă nu pleacă de două ori în 24 de ore, chiar dacă primul răspuns s-a
 * pierdut. Se face din ce primește clientul (destinatar, adresa de răspuns, rândurile cu prețurile standard,
 * totalul, mesajul, zilele), nu din HTML-ul scris (în el e data de azi, care se schimbă la miezul nopții).
 * Fără datele firmei (`content.company`) și ale clientului (`content.client`): o schimbare în „Date de pe
 * site” sau la numele clientului între două încercări nu face din aceeași ofertă una nouă (destinatarul e
 * oricum în cheie). O notiță (versiune nouă) nu schimbă cheia; o retrimitere confirmată, după o
 * trimitere reușită, da (`offerSentAt` e altul). Resend: aceeași cheie cu alt conținut dă 409 (vezi
 * `outcomeUnknown`), aceeași cheie cu același conținut dă răspunsul de prima dată, fără al doilea email.
 */
export const offerIdempotencyKey = (
  requestId: number,
  offer: { to: string[]; replyTo: string | null; content: OfferSendContent; totalBani: number },
  lastSentAt: Date | null,
): string => {
  const { company: _company, client: _client, ...content } = offer.content
  const hash = createHash('sha256')
    .update(JSON.stringify([offer.to, offer.replyTo, content, offer.totalBani]))
    .digest('hex')
    .slice(0, 32)
  return `oferta-${requestId}-${hash}-${lastSentAt?.getTime() ?? 0}`
}
export const NO_CLIENT_EMAIL = 'Clientul nu și-a lăsat emailul. Scrie-l la contact sau trimite oferta pe WhatsApp.'
export const NO_WHATSAPP = 'Telefonul clientului nu arată a număr de WhatsApp. Corectează-l la contact sau trimite oferta pe email.'

/** Oferta construită: exact ce primește clientul. */
export type BuiltOffer = {
  content: OfferSendContent
  totalBani: number
  subject: string
  html: string
  text: string
  whatsappText: string
  validUntil: Date | null
}

export type OfferPreview = {
  requestId: number
  /** Versiunea din care s-a făcut previzualizarea: trimiterea pleacă doar dacă e încă asta. */
  version: number
  /** Ce mai lipsește ca oferta să poată pleca; gol = gata. */
  problems: string[]
  /** Oferta, cum o primește clientul; null cât mai lipsește ceva. */
  offer: BuiltOffer | null
  email: string | null
  phone: string
  /** Linkurile wa.me (cu textul ofertei); null fără ofertă gata sau dacă telefonul nu arată a număr. */
  whatsapp: WhatsappLinks | null
  /** Pe server e pusă cheia Resend (altfel „Trimite pe email” nu poate merge). */
  emailReady: boolean
  lastSent: { sentAt: Date; via: OfferChannel } | null
}

export type OfferOptions = {
  /** Adresa site-ului, pentru subsolul emailului (implicit SITE_URL). */
  siteUrl?: string
}

/** Clientul, din contactul de acum al cererii (un telefon gol = null). */
const requestClient = (request: Pick<RequestRow, 'name' | 'phone' | 'email'>): OfferClient => ({
  name: request.name,
  phone: request.phone || null,
  email: request.email,
})

/**
 * Oferta din datele de acum ale cererii (cu firma din „Date de pe site” și clientul din contactul cererii),
 * sau ce mai lipsește.
 */
export const buildOffer = (
  request: RequestRow,
  items: readonly RequestItemRow[],
  settings: RequestSettings,
  company: OfferCompany,
  siteUrl: string,
  now: Date,
): { problems: string[]; offer: BuiltOffer | null } => {
  const transport = chargedTransportBani(request.delivery, request.offerDeliveryCostBani)
  const computed = computeQuote(items, transport)
  const problems = offerProblems({
    items: computed.items,
    delivery: request.delivery,
    address: request.address,
    deliveryCostBani: request.offerDeliveryCostBani,
  })
  if (computed.tooLarge) problems.push(REQUEST_TOO_LARGE)
  if (problems.length > 0 || computed.offerTotalBani === null) return { problems, offer: null }

  const content: OfferSendContent = {
    items: computed.items.map((item) => ({
      kind: item.kind,
      label: item.label,
      quantity: item.quantity,
      unit: item.unit,
      lengthM: item.lengthM,
      volumeM3: item.volumeM3,
      priceBasis: item.priceBasis,
      unitPriceBani: item.unitPriceBani!,
      lineTotalBani: item.lineTotalBani!,
      // Un preț standard pus pleacă doar dacă e mai mare decât prețul (altfel `offerProblems` oprește oferta).
      listUnitPriceBani: item.listLineTotalBani === null ? null : item.listUnitPriceBani,
      listLineTotalBani: item.listLineTotalBani,
    })),
    delivery: request.delivery,
    address: request.delivery === 'pickup' ? null : request.address,
    deliveryCostBani: transport,
    note: request.offerNote,
    validDays: request.offerValidDays,
    company,
    client: requestClient(request),
  }
  const totalBani = computed.offerTotalBani
  const messages = offerMessages({ name: request.name, content, totalBani, settings, siteUrl, now })
  return { problems, offer: { content, totalBani, ...messages } }
}

const emailReady = (): boolean => Boolean(process.env.RESEND_API_KEY)

/** Previzualizarea ofertei: exact ce primește clientul, plus versiunea cererii. Cere „Vede” la Cereri. */
export const previewOffer = async (
  ctx: ServiceContext,
  id: unknown,
  options: OfferOptions = {},
): Promise<Result<OfferPreview>> => {
  const allowed = requirePermission(ctx, 'cereri', 'read')
  if (!allowed.ok) return allowed
  const requestId = parseId(id)
  if (requestId === null) return notFound(REQUEST_NOT_FOUND)

  // Citire dintr-o singură privire (REPEATABLE READ): cererea și rândurile din aceeași versiune.
  return ctx.db.transaction(
    async (tx): Promise<Result<OfferPreview>> => {
      const locked = await loadRequest(tx, requestId)
      if (!locked) return notFound(REQUEST_NOT_FOUND)
      const items = await loadItems(tx, requestId)
      const settings = await loadRequestSettings(tx)
      const company = await loadOfferCompany(tx)
      const built = buildOffer(locked, items, settings, company, options.siteUrl ?? siteUrlFromEnv(), ctx.now)
      return ok({
        requestId,
        version: locked.version,
        problems: built.problems,
        offer: built.offer,
        email: locked.email,
        phone: locked.phone,
        whatsapp: built.offer ? whatsappLinks(locked.phone, built.offer.whatsappText) : null,
        emailReady: emailReady(),
        lastSent:
          locked.offerSentAt && locked.offerSentVia ? { sentAt: locked.offerSentAt, via: locked.offerSentVia } : null,
      })
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
}

const loadRequest = async (tx: Tx, requestId: number): Promise<RequestRow | null> => {
  const [row] = await tx.select().from(quoteRequests).where(eq(quoteRequests.id, requestId))
  return row ?? null
}

/**
 * Scrie trimiterea: rândul din `quote_offer_sends` (cu ce a primit clientul), ultima trimitere în
 * `offerSent*`, „Așteaptă răspuns” (de la „De sunat” sau „Am vorbit”; o cerere încheiată rămâne încheiată),
 * versiunea nouă și istoricul. Cererea e blocată.
 */
const recordSend = async (
  tx: Tx,
  request: RequestRow,
  offer: BuiltOffer,
  via: OfferChannel,
  recipient: string,
  actorId: string,
  now: Date,
): Promise<{ sendId: number; version: number }> => {
  const [send] = await tx
    .insert(quoteOfferSends)
    .values({
      requestId: request.id,
      sentAt: now,
      sentVia: via,
      sentById: actorId,
      recipient,
      totalBani: offer.totalBani,
      validUntil: offer.validUntil,
      content: offer.content,
    })
    .returning({ id: quoteOfferSends.id })
  const moves = request.stage === 'sunat' || request.stage === 'oferta'
  const version = await bumpRequestVersion(tx, request, now, {
    offerSentAt: now,
    offerSentVia: via,
    offerValidUntil: offer.validUntil,
    offerSentById: actorId,
    ...(moves ? { stage: 'asteapta', stageChangedAt: now } : {}),
  })
  await writeAudit(tx, {
    actorId,
    entity: 'quote_request',
    entityId: request.id,
    action: 'send_offer',
    summary: `A trimis oferta ${via === 'email' ? `pe email la ${recipient}` : 'pe WhatsApp'}: ${formatLei(offer.totalBani)}.`,
    changes: {
      offerSendId: { from: null, to: send!.id },
      totalBani: { from: null, to: offer.totalBani },
      ...(moves ? { stage: { from: request.stage, to: 'asteapta' } } : {}),
    },
    at: now,
  })
  return { sendId: send!.id, version }
}

const sendRefSchema = z.object({ id: idSchema, version: idSchema, confirmResend: z.boolean().optional() })

export type EmailOfferResult =
  | { sent: true; sendId: number; version: number; message: string }
  /** Oferta a plecat pe email de curând: omul confirmă și trimite din nou cu `confirmResend: true`. */
  | { sent: false; needsConfirm: true; message: string }

/**
 * Trimite oferta pe email, direct. `input` = `{ id, version, confirmResend? }`, cu versiunea din
 * previzualizare. Cere „Modifică” la Cereri.
 */
export const sendOfferEmail = async (
  ctx: ServiceContext,
  input: unknown,
  options: OfferOptions & { send?: EmailSender } = {},
): Promise<Result<EmailOfferResult>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = sendRefSchema.safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const { id, version, confirmResend } = ref.data
  const send = options.send ?? sendEmail

  // Fără reluare: lucrarea trimite un email.
  return inTransaction(ctx.db, async (tx): Promise<Result<EmailOfferResult>> => {
    const locked = await lockRequest(tx, id, version)
    if (!locked.ok) return locked
    const request = locked.data
    const items = await loadItems(tx, id)
    const settings = await loadRequestSettings(tx)
    const company = await loadOfferCompany(tx)
    const built = buildOffer(request, items, settings, company, options.siteUrl ?? siteUrlFromEnv(), ctx.now)
    if (!built.offer) return invalid(built.problems.join(' '))
    if (!request.email) return invalid(NO_CLIENT_EMAIL)

    const sinceLast = request.offerSentAt ? ctx.now.getTime() - request.offerSentAt.getTime() : Infinity
    if (request.offerSentVia === 'email' && sinceLast < RESEND_CONFIRM_MS && !confirmResend) {
      const minutes = Math.round(sinceLast / 60_000)
      return ok({
        sent: false,
        needsConfirm: true,
        message: `Oferta a plecat pe email acum ${minutes < 1 ? 'mai puțin de un minut' : countRo(minutes, 'un minut', 'minute')}. O trimiți din nou?`,
      })
    }

    // PDF-ul, înainte de trimitere: o eroare aici nu e „poate a plecat”. Numărul trimiterii e următorul
    // (cererea e blocată), la fel ca la PDF-ul descărcat mai târziu din trimiterea notată.
    const sendNumber = (await countSends(tx, id)) + 1
    const pdf = await renderOfferPdf({
      requestId: id,
      sendNumber,
      content: built.offer.content,
      totalBani: built.offer.totalBani,
      issuedAt: ctx.now,
      validUntil: built.offer.validUntil,
      client: requestClient(request),
    })

    // Până aici nu s-a scris nimic: orice „nu” se întoarce. După `sent: true` nu mai e nimic de verificat.
    const message = {
      to: [request.email],
      subject: built.offer.subject,
      html: built.offer.html,
      text: built.offer.text,
      ...(settings.email ? { replyTo: settings.email } : {}),
      attachments: [{ filename: offerPdfFileName(id, sendNumber), content: pdf, contentType: 'application/pdf' }],
    }
    let result: Awaited<ReturnType<EmailSender>>
    try {
      const key = offerIdempotencyKey(
        id,
        { to: message.to, replyTo: settings.email || null, content: built.offer.content, totalBani: built.offer.totalBani },
        request.offerSentAt,
      )
      result = await send({ ...message, idempotencyKey: key })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      console.error(`[oferta] Oferta pentru cererea #${id} nu s-a confirmat pe email: ${reason}`)
      return invalid(emailFailureMessage(error))
    }
    if (!result.sent) return invalid(NO_EMAIL_KEY)

    try {
      const recorded = await recordSend(tx, request, built.offer, 'email', request.email, actor.id, ctx.now)
      return ok({ sent: true, ...recorded, message: `Oferta a plecat pe email la ${request.email}.` })
    } catch (error) {
      console.error(`[oferta] Emailul cu oferta pentru cererea #${id} A PLECAT, dar trimiterea nu s-a putut nota:`, error)
      throw error
    }
  })
}

/**
 * „Am trimis” pe WhatsApp: notează trimiterea (ce a primit clientul, pe ce număr) și mută cererea la
 * „Așteaptă răspuns”. `input` = `{ id, version }`, cu versiunea din previzualizare. Cere „Modifică”.
 */
export const recordWhatsappOffer = async (
  ctx: ServiceContext,
  input: unknown,
  options: OfferOptions = {},
): Promise<Result<{ sendId: number; version: number; message: string }>> => {
  const allowed = requirePermission(ctx, 'cereri', 'update')
  if (!allowed.ok) return allowed
  const actor = allowed.data

  const ref = sendRefSchema.safeParse(input)
  if (!ref.success) return invalid(REQUEST_BAD_REFERENCE)
  const { id, version } = ref.data

  return inTransaction(ctx.db, async (tx): Promise<Result<{ sendId: number; version: number; message: string }>> => {
    const locked = await lockRequest(tx, id, version)
    if (!locked.ok) return locked
    const request = locked.data
    const items = await loadItems(tx, id)
    const settings = await loadRequestSettings(tx)
    const company = await loadOfferCompany(tx)
    const built = buildOffer(request, items, settings, company, options.siteUrl ?? siteUrlFromEnv(), ctx.now)
    if (!built.offer) return invalid(built.problems.join(' '))
    if (!whatsappLinks(request.phone, built.offer.whatsappText)) return invalid(NO_WHATSAPP)

    const recorded = await recordSend(tx, request, built.offer, 'whatsapp', request.phone, actor.id, ctx.now)
    return ok({ ...recorded, message: 'Oferta e notată ca trimisă pe WhatsApp.' })
  })
}

// ——— PDF-ul ofertei ———

export const SEND_NOT_FOUND = 'Oferta trimisă nu mai există. Poate a fost ștearsă cererea între timp.'

/** Câte trimiteri are cererea (toate, după id), cu `upTo`: doar până la trimiterea asta, inclusiv. */
const countSends = async (db: DbOrTx, requestId: number, upTo?: number): Promise<number> => {
  const [row] = await db
    .select({ value: count() })
    .from(quoteOfferSends)
    .where(and(eq(quoteOfferSends.requestId, requestId), upTo === undefined ? undefined : lte(quoteOfferSends.id, upTo)))
  return row?.value ?? 0
}

export type OfferPdf = { bytes: Buffer; fileName: string }

/**
 * PDF-ul ofertei în lucru, din ce e salvat acum: exact ce ar primi clientul, cu firma din „Date de pe site”
 * și numărul cererii („Ofertă de preț nr. <cerere>”, datat cu ziua de azi). Colegii îl descarcă înainte de
 * trimitere și îl pun pe WhatsApp. Cât mai lipsește ceva (`offerProblems`), nu se face. Cere „Vede”.
 */
export const offerPdfPreview = async (ctx: ServiceContext, id: unknown, options: OfferOptions = {}): Promise<Result<OfferPdf>> => {
  const allowed = requirePermission(ctx, 'cereri', 'read')
  if (!allowed.ok) return allowed
  const requestId = parseId(id)
  if (requestId === null) return notFound(REQUEST_NOT_FOUND)

  const loaded = await ctx.db.transaction(
    async (tx) => {
      const request = await loadRequest(tx, requestId)
      if (!request) return null
      const items = await loadItems(tx, requestId)
      const settings = await loadRequestSettings(tx)
      const company = await loadOfferCompany(tx)
      return { request, built: buildOffer(request, items, settings, company, options.siteUrl ?? siteUrlFromEnv(), ctx.now) }
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
  if (!loaded) return notFound(REQUEST_NOT_FOUND)
  const { request, built } = loaded
  if (!built.offer) return invalid(`Oferta nu e gata de PDF: ${built.problems.join(' ')}`)
  const bytes = await renderOfferPdf({
    requestId,
    sendNumber: null,
    content: built.offer.content,
    totalBani: built.offer.totalBani,
    issuedAt: ctx.now,
    validUntil: built.offer.validUntil,
    client: requestClient(request),
  })
  return ok({ bytes, fileName: offerPdfFileName(requestId, null) })
}

const sentPdfSchema = z.object({ requestId: idSchema, sendId: idSchema })

/**
 * PDF-ul unei oferte trimise, din instantaneul ei (`quote_offer_sends.content`): prețurile, reducerea,
 * firma și clientul de atunci (o trimitere veche, fără firmă, are doar „Mateka Pro Distribution”; fără
 * client, contactul de acum al cererii), data trimiterii și valabilitatea notată. Pentru o trimitere pe
 * email, sunt aceiași octeți ca atașamentul. `input` = `{ requestId, sendId }`. Cere „Vede”.
 */
export const sentOfferPdf = async (ctx: ServiceContext, input: unknown): Promise<Result<OfferPdf>> => {
  const allowed = requirePermission(ctx, 'cereri', 'read')
  if (!allowed.ok) return allowed
  const parsed = sentPdfSchema.safeParse(input)
  if (!parsed.success) return notFound(SEND_NOT_FOUND)
  const { requestId, sendId } = parsed.data

  const loaded = await ctx.db.transaction(
    async (tx) => {
      const request = await loadRequest(tx, requestId)
      if (!request) return null
      const [send] = await tx
        .select()
        .from(quoteOfferSends)
        .where(and(eq(quoteOfferSends.id, sendId), eq(quoteOfferSends.requestId, requestId)))
      if (!send) return null
      return { request, send, number: await countSends(tx, requestId, sendId) }
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  )
  if (!loaded) return notFound(SEND_NOT_FOUND)
  const { request, send, number } = loaded
  const bytes = await renderOfferPdf({
    requestId,
    sendNumber: number,
    content: send.content,
    totalBani: send.totalBani,
    issuedAt: send.sentAt,
    validUntil: send.validUntil,
    // Clientul de la trimitere; doar trimiterile de dinainte, fără el în instantaneu, iau contactul de acum.
    client: send.content.client ?? requestClient(request),
  })
  return ok({ bytes, fileName: offerPdfFileName(requestId, number) })
}
