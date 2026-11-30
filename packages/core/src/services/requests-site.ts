/**
 * Cererea de ofertă trimisă din formularul site-ului (ARHITECTURA.md, „Etapa 2, valul 2”): o scrie
 * lucrătorul de la Cereri, o cheamă site-ul. E intrare publică: fără coleg, deci fără `requirePermission`.
 *
 * Ce face, în ordine (ca apps/site/src/app/(frontend)/oferta/actions.ts):
 * 1. curăță și verifică tot ce vine din formular și dă mesajul „Mai lipsește: …” de azi;
 * 2. limitele pe IP (QUOTE_LIMITS), numărate în `quote_requests` după `ipHash`, doar la cererile de pe site;
 * 3. rândurile se refac din bază, doar cu produse care se văd pe site (publicate și în vânzare);
 * 4. poza (sau PDF-ul) se scrie pe disc, privat, abia după ce totul a trecut;
 * 5. în tranzacție: întâi `linkCustomer` (ordinea blocajelor), apoi limita pe IP din nou (sigur, sub
 *    blocaj), cererea, rândurile, fișierul, istoricul și emailurile puse în `outbox`;
 * 6. dacă tranzacția cade, fișierul se șterge de pe disc.
 *
 * Prețurile: rândurile pornesc fără preț (ARHITECTURA.md, „Prețurile din rânduri”); prețul îl pune un coleg,
 * cu prețul din catalog ca sugestie (și cel intern, la „Cere ofertă”). Niciun preț nu apare unde îl vede clientul:
 * nici în `summary`, nici în confirmare, nici în ce se întoarce browserului.
 *
 * Codurile de eroare: `invalid` (lipsește ceva sau lista nu se poate citi; omul corectează), `conflict`
 * (un produs nu mai e pe site, prea multe cereri de pe același IP, sau altcineva lucra cu același client:
 * omul reîncarcă sau încearcă mai târziu). Doar pe server.
 */
import type { Db, DbOrTx } from '@mateka/db'
import { files, productLengths, products, quoteRequestFiles, quoteRequestItems, quoteRequests } from '@mateka/db/schema'
import {
  DELIVERY_MODES,
  type DeliveryMode,
  type LumberType,
  type PriceUnit,
  type QuoteRequestSource,
} from '@mateka/db/values'
import { and, eq, gt, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'

import { writeAudit } from '../audit'
import {
  computeQuote,
  isQuoteAttachmentType,
  lumberLineLabel,
  isValidEmail,
  QUOTE_ATTACHMENT_MAX_BYTES,
  QUOTE_ATTACHMENT_TYPES_TEXT,
  QUOTE_LIMITS,
  REQUEST_LIMITS,
  requestSearchText,
  type QuoteLineInput,
} from '../forms/requests'
import { enqueue } from '../outbox'
import { checkUpload, saveFile, type StoredFile } from '../storage'
import { conflict, invalid, ok, parseId, type Result } from './context'
import { linkCustomer } from './customers-link'
import { clientConfirmationEmail, depotNotificationEmail, quoteSummaryParts, type EmailLine, type EmailRequest } from './requests-emails'
import {
  abort,
  fileNameFor,
  uploadMimeType,
  forgetStoredFiles,
  inTransaction,
  loadRequestSettings,
  requestPhoneNormalized,
  siteUrlFromEnv,
} from './requests-shared'

export type SiteQuoteInput = {
  name: string
  phone: string
  email: string | null
  delivery: DeliveryMode
  address: string | null
  message: string | null
  /** „Nu știu exact ce-mi trebuie”: ce construiește clientul (devine needsHelp + projectNote). */
  projectNote: string | null
  smallOrderConfirmed: boolean
  consent: boolean
  lumber: { productId: number; lengthM: number; quantity: number }[]
  products: { productId: number; quantity: number }[]
  attachment: { name: string; type: string; bytes: Uint8Array } | null
  source: QuoteRequestSource
  /** Amprenta IP-ului, calculată de site; null dacă IP-ul nu se știe. */
  ipHash: string | null
}

export type SiteQuoteOptions = {
  /** Momentul cererii (testele îl fixează). */
  now?: Date
  /** Adresa site-ului, pentru linkurile din emailuri (implicit SITE_URL / NEXT_PUBLIC_SERVER_URL). */
  siteUrl?: string
  /** Adresa adminului, pentru linkul din anunțul către depozit (implicit ADMIN_URL; null = fără link). */
  adminUrl?: string | null
  /** Folderul de stocare (implicit STORAGE_DIR). */
  storageRoot?: string
}

export type SiteQuoteResult = {
  requestId: number
  /** Pentru mesajul de mulțumire: „2 dimensiuni de cherestea (…), un produs, poza cu lista ta”. Fără prețuri. */
  summary: string
  /** Emailurile puse în coadă; site-ul le trimite imediat cu `deliverOutbox(db, { ids })`. */
  outboxIds: number[]
}

export const LIST_UNREADABLE = 'Lista nu a putut fi citită. Reîncarcă pagina și încearcă din nou.'
export const TOO_MANY_FROM_IP =
  'Ai trimis deja mai multe cereri de curând. Le-am primit și te sunăm noi; dacă e urgent, sună-ne.'
export const LUMBER_GONE = 'Una dintre dimensiuni nu mai e disponibilă. Reîncarcă pagina și verifică lista.'
export const PRODUCT_GONE = 'Un produs din cerere nu mai e disponibil. Reîncarcă pagina și verifică lista.'
/** Când baza a încurcat două cereri în aceeași clipă de două ori la rând (foarte rar). */
export const TRY_AGAIN = 'Nu am putut trimite cererea acum. Încearcă din nou sau sună-ne.'

const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS

/** Pe un singur rând (nume, telefon, adresă): fără Enter-uri, care ar ajunge și în subiectul emailului. */
const oneLine = (value: string | null | undefined, max: number): string =>
  (typeof value === 'string' ? value : '').trim().slice(0, max).replace(/\s+/g, ' ').trim()

const multiLine = (value: string | null | undefined, max: number): string =>
  (typeof value === 'string' ? value : '').trim().slice(0, max).trim()

const validQuantity = (value: unknown): number | null => {
  const quantity = Number(value)
  return Number.isInteger(quantity) && quantity >= 1 && quantity <= REQUEST_LIMITS.maxPieces ? quantity : null
}

type LumberWish = { productId: number; lengthM: number; quantity: number }
type ProductWish = { productId: number; quantity: number }

/** Lista trimisă de formular; null dacă ceva nu arată cum trebuie (atunci nu salvăm nimic). */
const readLines = <T>(raw: unknown, toLine: (item: Record<string, unknown>) => T | null): T[] | null => {
  if (raw === null || raw === undefined) return []
  if (!Array.isArray(raw) || raw.length > REQUEST_LIMITS.lines) return null
  const lines: T[] = []
  for (const item of raw) {
    const line = item && typeof item === 'object' ? toLine(item as Record<string, unknown>) : null
    if (!line) return null
    lines.push(line)
  }
  return lines
}

const toLumberWish = (item: Record<string, unknown>): LumberWish | null => {
  const productId = parseId(item.productId)
  const lengthM = Number(item.lengthM)
  const quantity = validQuantity(item.quantity)
  return productId !== null && Number.isFinite(lengthM) && lengthM > 0 && quantity ? { productId, lengthM, quantity } : null
}

const toProductWish = (item: Record<string, unknown>): ProductWish | null => {
  const productId = parseId(item.productId)
  const quantity = validQuantity(item.quantity)
  return productId !== null && quantity ? { productId, quantity } : null
}

const cleanSource = (source: QuoteRequestSource | null | undefined): QuoteRequestSource => {
  const pick = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  const cleaned: QuoteRequestSource = { page: pick(source?.page, 300) || '/oferta' }
  const referrer = pick(source?.referrer, 300)
  const utmSource = pick(source?.utmSource, 100)
  const utmMedium = pick(source?.utmMedium, 100)
  const utmCampaign = pick(source?.utmCampaign, 100)
  if (referrer) cleaned.referrer = referrer
  if (utmSource) cleaned.utmSource = utmSource
  if (utmMedium) cleaned.utmMedium = utmMedium
  if (utmCampaign) cleaned.utmCampaign = utmCampaign
  return cleaned
}

/** Câte cereri de pe site au venit de pe IP în ultima oră și în ultima zi; true dacă e peste limită. */
const tooManyFromIp = async (db: DbOrTx, ipHash: string, now: Date): Promise<boolean> => {
  const hourAgo = new Date(now.getTime() - HOUR_MS)
  // O singură interogare (într-o tranzacție, interogările merg pe aceeași conexiune, una după alta).
  // Fără limită în viitor: o cerere salvată chiar înainte (cu `now` puțin mai târziu) se numără și ea.
  const [row] = await db
    .select({
      lastHour: sql<number>`(count(*) filter (where ${quoteRequests.createdAt} > ${hourAgo}))::int`,
      lastDay: sql<number>`count(*)::int`,
    })
    .from(quoteRequests)
    .where(
      and(
        eq(quoteRequests.ipHash, ipHash),
        eq(quoteRequests.origin, 'site'),
        gt(quoteRequests.createdAt, new Date(now.getTime() - DAY_MS)),
      ),
    )
  return (row?.lastHour ?? 0) >= QUOTE_LIMITS.perIpPerHour || (row?.lastDay ?? 0) >= QUOTE_LIMITS.perIpPerDay
}

/**
 * Confirmarea pentru client se poate trimite: cel mult 2 pe zi la aceeași adresă, 10 pe oră și 30 pe zi
 * în total (cererile de pe site cu email). Cererea de acum e deja scrisă, deci intră și ea în numărătoare.
 */
const confirmationAllowed = async (tx: DbOrTx, email: string, now: Date): Promise<boolean> => {
  const hourAgo = new Date(now.getTime() - HOUR_MS)
  const [row] = await tx
    .select({
      toAddress: sql<number>`(count(*) filter (where ${quoteRequests.email} = ${email}))::int`,
      lastHour: sql<number>`(count(*) filter (where ${quoteRequests.createdAt} > ${hourAgo}))::int`,
      lastDay: sql<number>`count(*)::int`,
    })
    .from(quoteRequests)
    .where(
      and(
        eq(quoteRequests.origin, 'site'),
        isNotNull(quoteRequests.email),
        gt(quoteRequests.createdAt, new Date(now.getTime() - DAY_MS)),
        lte(quoteRequests.createdAt, now),
      ),
    )
  return (
    (row?.toAddress ?? 0) <= QUOTE_LIMITS.confirmationsPerAddressPerDay &&
    (row?.lastHour ?? 0) <= QUOTE_LIMITS.confirmationsPerHour &&
    (row?.lastDay ?? 0) <= QUOTE_LIMITS.confirmationsPerDay
  )
}

type SiteProduct = {
  id: number
  title: string
  slug: string
  kind: 'product' | 'lumber'
  lumberType: LumberType | null
  thicknessCm: number | null
  widthCm: number | null
  priceBani: number | null
  priceUnit: PriceUnit | null
}

type SiteLine = QuoteLineInput & {
  productId: number
  label: string
  unit: PriceUnit | null
  productSlug: string
}

/** Rândurile refăcute din bază: doar produse publicate și în vânzare, cherestea doar cu lungimile pe care le aveți. */
const buildLines = async (
  db: Db,
  lumber: readonly LumberWish[],
  wanted: readonly ProductWish[],
): Promise<Result<SiteLine[]>> => {
  const ids = [...new Set([...lumber, ...wanted].map((line) => line.productId))]
  if (ids.length === 0) return ok([])
  const rows: SiteProduct[] = await db
    .select({
      id: products.id,
      title: products.title,
      slug: products.slug,
      kind: products.kind,
      lumberType: products.lumberType,
      thicknessCm: products.thicknessCm,
      widthCm: products.widthCm,
      priceBani: products.priceBani,
      priceUnit: products.priceUnit,
    })
    .from(products)
    .where(and(inArray(products.id, ids), eq(products.published, true), isNull(products.archivedAt)))
  const byId = new Map(rows.map((row) => [row.id, row]))
  // Doar lungimile de acum: una scoasă de la produs (păstrată pentru stocul vechi) nu se mai cere de pe site.
  const lengths = await db
    .select({ productId: productLengths.productId, lengthM: productLengths.lengthM })
    .from(productLengths)
    .where(and(inArray(productLengths.productId, ids), isNull(productLengths.archivedAt)))

  const lines: SiteLine[] = []
  for (const wish of lumber) {
    const product = byId.get(wish.productId)
    // Lungimea din bază (aceeași valoare, fără erori de virgulă mobilă din browser).
    const length = lengths.find((row) => row.productId === wish.productId && Math.abs(row.lengthM - wish.lengthM) < 0.001)
    if (!product || product.kind !== 'lumber' || !product.thicknessCm || !product.widthCm || !length) {
      return conflict(LUMBER_GONE)
    }
    lines.push({
      kind: 'lumber',
      productId: product.id,
      productSlug: product.slug,
      label: lumberLineLabel({
        lumberType: product.lumberType,
        thicknessCm: product.thicknessCm,
        widthCm: product.widthCm,
        lengthM: length.lengthM,
      }),
      thicknessCm: product.thicknessCm,
      widthCm: product.widthCm,
      lengthM: length.lengthM,
      quantity: wish.quantity,
      unit: null,
      // Fără preț: îl pune un coleg (prețul din catalog apare lângă rând, în admin, ca sugestie).
      unitPriceBani: null,
      priceBasis: 'm3',
    })
  }
  for (const wish of wanted) {
    const product = byId.get(wish.productId)
    if (!product || product.kind !== 'product') return conflict(PRODUCT_GONE)
    lines.push({
      kind: 'product',
      productId: product.id,
      productSlug: product.slug,
      label: product.title,
      thicknessCm: null,
      widthCm: null,
      lengthM: null,
      quantity: wish.quantity,
      unit: product.priceUnit ?? 'buc',
      unitPriceBani: null,
      priceBasis: 'm3',
    })
  }
  return ok(lines)
}

/** Rezumatul pentru mesajul de mulțumire: ce am primit, fără niciun preț. */
const summaryText = (
  lines: readonly { kind: 'lumber' | 'product' }[],
  totals: { totalPieces: number; totalVolumeM3: number },
  extras: { attachment: boolean; project: boolean },
): string => {
  const parts = quoteSummaryParts({ items: lines, ...totals })
  if (extras.attachment) parts.push('poza cu lista ta')
  if (extras.project) parts.push('descrierea lucrării tale')
  return parts.join(', ') || 'cererea ta'
}

/**
 * Salvează cererea de pe site. Întoarce id-ul cererii, rezumatul pentru mesajul de mulțumire (fără
 * prețuri) și lucrările din coadă (anunțul pentru depozit, confirmarea pentru client), pe care site-ul le
 * trimite după răspuns: `after(() => deliverOutbox(db, { ids: outboxIds }))`.
 */
export const submitSiteQuote = async (
  db: Db,
  input: SiteQuoteInput,
  options: SiteQuoteOptions = {},
): Promise<Result<SiteQuoteResult>> => {
  const now = options.now ?? new Date()

  // ——— 1. Ce a scris clientul ———
  const name = oneLine(input?.name, REQUEST_LIMITS.name)
  const phone = oneLine(input?.phone, REQUEST_LIMITS.phone)
  // Cu litere mici, ca limita de confirmări pe adresă să nu se poată ocoli scriind-o altfel.
  const email = oneLine(input?.email, REQUEST_LIMITS.email).toLowerCase()
  const delivery: DeliveryMode = (DELIVERY_MODES as readonly string[]).includes(input?.delivery) ? input.delivery : 'pickup'
  const address = oneLine(input?.address, REQUEST_LIMITS.address)
  const message = multiLine(input?.message, REQUEST_LIMITS.message)
  const projectNote = multiLine(input?.projectNote, REQUEST_LIMITS.projectNote)
  const lumberWishes = readLines(input?.lumber, toLumberWish)
  const productWishes = readLines(input?.products, toProductWish)
  const attachment = input?.attachment && input.attachment.bytes?.byteLength > 0 ? input.attachment : null
  // Fără tip declarat (un HEIC de pe iPhone, uneori), contează ce arată octeții.
  const attachmentType = attachment ? uploadMimeType(attachment.type, attachment.bytes) : ''
  const ipHash = typeof input?.ipHash === 'string' && input.ipHash.trim() ? input.ipHash.trim().slice(0, 128) : null

  // Cel mult REQUEST_LIMITS.lines rânduri în tot (cherestea + produse), ca oriunde în cereri.
  if (!lumberWishes || !productWishes || lumberWishes.length + productWishes.length > REQUEST_LIMITS.lines) {
    return invalid(LIST_UNREADABLE)
  }

  const missing: string[] = []
  if (lumberWishes.length === 0 && productWishes.length === 0 && !attachment && projectNote.length < 5) {
    missing.push('cel puțin o dimensiune de cherestea, un produs din catalog, o poză cu lista sau ce vrei să construiești')
  }
  if (name.length < 2) missing.push('numele')
  const phoneDigits = phone.replace(/\D/g, '')
  if (phoneDigits.length < 10 || phoneDigits.length > 15) missing.push('un număr de telefon valid')
  if (email && !isValidEmail(email)) missing.push('un email valid (sau lasă-l gol)')
  if (delivery !== 'pickup' && address.length < 3) missing.push('adresa de livrare')
  if (input?.consent !== true) missing.push('acordul pentru folosirea datelor')
  if (attachment && attachment.bytes.byteLength > QUOTE_ATTACHMENT_MAX_BYTES) missing.push('o poză mai mică de 10 MB')
  else if (
    attachment &&
    (!isQuoteAttachmentType(attachmentType) || !checkUpload(attachment.bytes, attachmentType, 'private').ok)
  ) {
    // Tipul declarat și cel real (după primii octeți) trebuie să fie o poză sau un PDF.
    missing.push(QUOTE_ATTACHMENT_TYPES_TEXT)
  }
  if (missing.length > 0) return invalid(`Mai lipsește: ${missing.join(', ')}.`)

  // ——— 2. Limita pe IP (prima verificare: fără fișier pe disc pentru cine trimite prea des) ———
  if (ipHash && (await tooManyFromIp(db, ipHash, now))) {
    console.warn('[cerere-oferta] Refuzată: prea multe cereri recente de pe același IP.')
    return conflict(TOO_MANY_FROM_IP)
  }

  // ——— 3. Rândurile, din bază ———
  const built = await buildLines(db, lumberWishes, productWishes)
  if (!built.ok) return built
  const computed = computeQuote(built.data, 0)
  // Un volum care nu încape în bază (doar dacă cineva scrie formularul de mână): refuzat ca listă greșită.
  if (computed.tooLarge) return invalid(LIST_UNREADABLE)
  const lines = computed.items

  // ——— 4. Fișierul, abia acum ———
  let stored: StoredFile | null = null
  if (attachment) {
    const saved = await saveFile({ visibility: 'private', bytes: attachment.bytes, mimeType: attachmentType }, options.storageRoot)
    if (!saved.ok) return invalid(`Mai lipsește: ${QUOTE_ATTACHMENT_TYPES_TEXT}.`)
    stored = saved.data
  }

  const siteUrl = (options.siteUrl ?? siteUrlFromEnv()).replace(/\/+$/, '')
  const adminUrl = options.adminUrl !== undefined ? options.adminUrl : process.env.ADMIN_URL || null
  const source = cleanSource(input.source)
  const phoneNormalized = requestPhoneNormalized(phone)
  // Extensia numelui după tipul real al fișierului („lista.exe” cu o poză PNG devine „lista.png”).
  const originalName = stored ? fileNameFor(attachment?.name || 'lista', stored.mimeType) : null

  // ——— 5. Tranzacția ———
  let result: Result<{ requestId: number; outboxIds: number[] }>
  try {
    result = await inTransaction(
      db,
      async (tx) => {
        // Întâi clientul (blocajele pe telefon / email și pe client), înaintea oricărui blocaj pe o cerere.
        const link = await linkCustomer(
          tx,
          { name, phone, email: email || null, address: delivery === 'pickup' ? null : address },
          { origin: 'site', now },
        )

        // Limita pe IP, sigur: două cereri de pe același IP în aceeași clipă se numără una după alta.
        if (ipHash) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`quote-ip:${ipHash}`}, 0))`)
          if (await tooManyFromIp(tx, ipHash, now)) abort(conflict(TOO_MANY_FROM_IP))
        }

        const [request] = await tx
          .insert(quoteRequests)
          .values({
            stage: 'sunat',
            stageChangedAt: now,
            origin: 'site',
            name,
            phone,
            phoneNormalized,
            email: email || null,
            delivery,
            address: delivery === 'pickup' ? null : address || null,
            message: message || null,
            needsHelp: projectNote.length > 0,
            projectNote: projectNote || null,
            smallOrderConfirmed: input.smallOrderConfirmed === true,
            customerId: link.customerId,
            customerReview: link.review,
            totalPieces: computed.totalPieces,
            totalVolumeM3: computed.totalVolumeM3,
            offerTotalBani: computed.offerTotalBani,
            consentAt: now,
            source,
            ipHash,
            searchText: requestSearchText({
              name,
              phone,
              phoneNormalized,
              email: email || null,
              itemLabels: lines.map((line) => line.label),
            }),
            createdAt: now,
            updatedAt: now,
          })
          .returning({ id: quoteRequests.id })
        const requestId = request!.id

        if (lines.length > 0) {
          await tx.insert(quoteRequestItems).values(
            lines.map((line, position) => ({
              requestId,
              position,
              kind: line.kind,
              productId: line.productId,
              label: line.label,
              thicknessCm: line.thicknessCm,
              widthCm: line.widthCm,
              lengthM: line.lengthM,
              quantity: line.quantity,
              unit: line.unit,
              volumeM3: line.volumeM3,
              unitPriceBani: line.unitPriceBani,
              priceBasis: line.priceBasis,
              lineTotalBani: line.lineTotalBani,
            })),
          )
        }

        let fileId: number | null = null
        if (stored) {
          const [file] = await tx
            .insert(files)
            .values({
              visibility: 'private',
              storageKey: stored.storageKey,
              originalName: originalName!,
              mimeType: stored.mimeType,
              sizeBytes: stored.sizeBytes,
              createdAt: now,
            })
            .returning({ id: files.id })
          fileId = file!.id
          await tx.insert(quoteRequestFiles).values({ requestId, fileId })
        }

        await writeAudit(tx, {
          actorId: null,
          entity: 'quote_request',
          entityId: requestId,
          action: 'create',
          summary: `Cerere nouă de pe site de la „${name}”.`,
          at: now,
        })

        // ——— Emailurile, în coadă (pleacă după răspuns) ———
        const settings = await loadRequestSettings(tx)
        const emailRequest: EmailRequest = {
          id: requestId,
          name,
          phone,
          email: email || null,
          delivery,
          address: delivery === 'pickup' ? null : address || null,
          message: message || null,
          needsHelp: projectNote.length > 0,
          projectNote: projectNote || null,
          smallOrderConfirmed: input.smallOrderConfirmed === true,
          createdAt: now,
          source,
          totalPieces: computed.totalPieces,
          totalVolumeM3: computed.totalVolumeM3,
        }
        const emailLines: EmailLine[] = lines.map((line) => ({
          kind: line.kind,
          label: line.label,
          quantity: line.quantity,
          unit: line.unit,
          volumeM3: line.volumeM3,
          productSlug: line.productSlug,
        }))
        const outboxIds: number[] = []

        const depotRecipients = settings.quoteNotificationEmails.length > 0 ? settings.quoteNotificationEmails : settings.email ? [settings.email] : []
        if (depotRecipients.length > 0) {
          const depot = depotNotificationEmail({ request: emailRequest, lines: emailLines, siteUrl, adminUrl, hasAttachment: fileId !== null })
          const job = await enqueue(
            tx,
            {
              kind: 'email',
              payload: {
                to: depotRecipients,
                subject: depot.subject,
                html: depot.html,
                text: depot.text,
                ...(email ? { replyTo: email } : {}),
                ...(fileId !== null ? { attachmentFileIds: [fileId] } : {}),
              },
            },
            { now },
          )
          outboxIds.push(job.id)
        } else {
          console.warn('[cerere-oferta] Cerere nouă, dar nu e scrisă nicio adresă care s-o primească (Date de pe site).')
        }

        if (email && settings.sendClientConfirmation) {
          if (await confirmationAllowed(tx, email, now)) {
            const confirmation = clientConfirmationEmail({
              request: emailRequest,
              lines: emailLines,
              settings,
              siteUrl,
              hasAttachment: fileId !== null,
            })
            const job = await enqueue(
              tx,
              {
                kind: 'email',
                payload: {
                  to: [email],
                  subject: confirmation.subject,
                  html: confirmation.html,
                  text: confirmation.text,
                  ...(settings.email ? { replyTo: settings.email } : {}),
                },
              },
              { now },
            )
            outboxIds.push(job.id)
          } else {
            console.warn(`[cerere-oferta] Confirmarea pentru cererea #${requestId} nu pleacă: prea multe cereri recente la aceeași adresă sau în total.`)
          }
        }

        return ok({ requestId, outboxIds })
      },
      { retry: true, retryMessage: TRY_AGAIN },
    )
  } catch (error) {
    // Pe disc nu rămâne un fișier fără rând în `files`.
    if (stored) await forgetStoredFiles([stored.storageKey], options.storageRoot)
    throw error
  }
  if (!result.ok) {
    if (stored) await forgetStoredFiles([stored.storageKey], options.storageRoot)
    return result
  }

  return ok({
    requestId: result.data.requestId,
    summary: summaryText(lines, computed, { attachment: stored !== null, project: projectNote.length > 0 }),
    outboxIds: result.data.outboxIds,
  })
}
