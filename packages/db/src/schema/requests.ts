/**
 * Cererile de ofertă: de pe site sau primite la telefon, cu rândurile lor (prețul pe fiecare rând),
 * ofertele trimise, notițele colegilor și pozele trimise de client.
 * Volumele, valorile pe rând și totalurile le calculează serviciul la fiecare salvare
 * (@mateka/core); aici se păstrează rezultatul, ca lista și oferta să nu recalculeze.
 *
 * În CHECK-uri numele coloanelor sunt scrise de mână (snake_case): `casing` nu se aplică în SQL scris direct.
 */
import { sql } from 'drizzle-orm'
import { boolean, check, index, integer, jsonb, pgTable, primaryKey, text } from 'drizzle-orm/pg-core'

import { users } from './auth'
import { products } from './catalog'
import {
  bani,
  centimeters,
  createdAt,
  cubicMeters,
  idColumn,
  meters,
  moment,
  quantity,
  timestamps,
  version,
} from './columns'
import { customers } from './customers'
import { files } from './files'
import type {
  DeliveryMode,
  LostReason,
  OfferChannel,
  OfferSendContent,
  PriceBasis,
  PriceUnit,
  QuoteItemKind,
  QuoteOrigin,
  QuoteRequestSource,
  QuoteStage,
} from './values'

export const quoteRequests = pgTable(
  'quote_requests',
  {
    id: idColumn(),
    /** „Unde am rămas”. Listele de lucru („De sunat”, „De trimis oferta”…) sunt filtre pe el. */
    stage: text().$type<QuoteStage>().notNull().default('sunat'),
    /** Când a ajuns la pasul de acum („așteaptă de 3 zile”). */
    stageChangedAt: moment().notNull().defaultNow(),
    /** De ce „N-a mai vrut” (opțional, doar la stage = 'pierduta'). */
    lostReason: text().$type<LostReason>(),
    lostNote: text(),
    /** Limitele formularului se aplică doar cererilor cu origin = 'site'. */
    origin: text().$type<QuoteOrigin>().notNull().default('site'),
    /** Colegul care a scris cererea primită la telefon; gol = de pe site. */
    createdById: text().references(() => users.id, { onDelete: 'restrict' }),

    // Contactul, așa cum l-a lăsat clientul (clientul legat poate avea între timp alte date)
    name: text().notNull(),
    phone: text().notNull(),
    /** Doar cifre, cu prefixul țării („40722523308”), ca la customer_phones. Gol dacă nu arată a telefon. */
    phoneNormalized: text(),
    /** Cu litere mici (limita de confirmări pe adresă numără după el). */
    email: text(),

    delivery: text().$type<DeliveryMode>().notNull().default('pickup'),
    address: text(),
    message: text(),

    // „Nu știu exact ce-mi trebuie”
    /** Clientul a cerut să-l ajutăm să aleagă. */
    needsHelp: boolean().notNull().default(false),
    /** Ce construiește clientul, cu vorbele lui. */
    projectNote: text(),
    /** Clientul a confirmat că vrea doar cantitatea mică de cherestea din listă. */
    smallOrderConfirmed: boolean().notNull().default(false),

    /** Se alege singur după telefon (sau email); se poate schimba de mână. */
    customerId: integer().references(() => customers.id, { onDelete: 'set null' }),
    /** De ce trebuie verificată legătura cu clientul; gol = sigură sau verificată. */
    customerReview: text(),

    // Totaluri de cherestea
    totalPieces: integer().notNull().default(0),
    totalVolumeM3: cubicMeters('total_volume_m3').notNull().default(0),

    // Oferta de acum (cea în lucru); trimiterile rămân în quote_offer_sends.
    /** Transportul, doar la livrare; 0 = gratuit. */
    offerDeliveryCostBani: bani(),
    offerValidDays: integer().notNull().default(7),
    /** Rânduri + transport. Gol până are preț fiecare rând. */
    offerTotalBani: bani(),
    /** Mesajul pentru client, apare în ofertă. */
    offerNote: text(),
    // Ultima trimitere, copiată aici pentru liste („trimisă acum 2 zile”, „pe WhatsApp”).
    offerSentAt: moment(),
    offerSentVia: text().$type<OfferChannel>(),
    offerValidUntil: moment(),
    offerSentById: text().references(() => users.id, { onDelete: 'restrict' }),

    /** Când a bifat clientul acordul pentru date (doar la cererile de pe site). */
    consentAt: moment(),
    source: jsonb().$type<QuoteRequestSource>(),
    /** Amprenta IP-ului (HMAC, nu IP-ul), pentru limita de cereri pe oră și pe zi. */
    ipHash: text(),
    /** Nume, telefon (scris și normalizat), email, rândurile; fără diacritice. */
    searchText: text().notNull().default(''),
    /**
     * Crește la orice schimbare a cererii sau a rândurilor, notițelor și fișierelor ei.
     * Trimiterea ofertei pleacă doar dacă e încă versiunea văzută în previzualizare.
     */
    version: version(),
    ...timestamps(),
  },
  (t) => [
    // Listele de lucru: un pas, în ordinea sosirii („De sunat”) sau de când stă acolo.
    index('quote_requests_stage_created_at_idx').on(t.stage, t.createdAt),
    index('quote_requests_stage_changed_at_idx').on(t.stage, t.stageChangedAt),
    index('quote_requests_created_at_idx').on(t.createdAt),
    index('quote_requests_offer_sent_at_idx').on(t.offerSentAt),
    index('quote_requests_customer_id_idx').on(t.customerId),
    index('quote_requests_phone_normalized_idx').on(t.phoneNormalized),
    // Limitele formularului (quote-limits): cereri recente de pe un IP / către o adresă.
    index('quote_requests_ip_hash_created_at_idx').on(t.ipHash, t.createdAt),
    index('quote_requests_email_created_at_idx').on(t.email, t.createdAt),
    check('quote_requests_total_pieces_check', sql`total_pieces >= 0`),
    check('quote_requests_total_volume_m3_check', sql`total_volume_m3 >= 0`),
    check('quote_requests_offer_delivery_cost_bani_check', sql`offer_delivery_cost_bani >= 0`),
    check('quote_requests_offer_total_bani_check', sql`offer_total_bani >= 0`),
    check('quote_requests_offer_valid_days_check', sql`offer_valid_days >= 1`),
  ],
)

/**
 * Rândurile cererii. Se modifică pe loc (id-ul rămâne același), nu se șterg și se scriu din nou,
 * ca istoricul și „adăugat de…” să rămână legate de rând.
 */
export const quoteRequestItems = pgTable(
  'quote_request_items',
  {
    id: idColumn(),
    requestId: integer()
      .notNull()
      .references(() => quoteRequests.id, { onDelete: 'cascade' }),
    position: integer().notNull().default(0),
    kind: text().$type<QuoteItemKind>().notNull(),
    /** Gol la un rând scris de mână sau dacă produsul a fost șters între timp. */
    productId: integer().references(() => products.id, { onDelete: 'set null' }),
    /** Numele și dimensiunile la momentul cererii, ca cererea să rămână corectă dacă produsul se schimbă. */
    label: text().notNull(),
    thicknessCm: centimeters(),
    widthCm: centimeters(),
    /** Lungimea aleasă, copiată (fără cheie spre product_lengths). */
    lengthM: meters(),
    quantity: quantity().notNull(),
    /** Unitatea la rândurile de produs („2 kg”), copiată din produs. La cherestea contează `priceBasis`. */
    unit: text().$type<PriceUnit>(),
    volumeM3: cubicMeters('volume_m3'),
    /** Cu TVA, pe m³ / bucată (cherestea) sau pe `unit` (produse). */
    unitPriceBani: bani(),
    /**
     * Doar la cherestea: prețul e pe m³ (valoare = volum × preț) sau pe bucată (bucăți × preț).
     * La rândurile de produs nu contează: valoarea e mereu cantitate × preț (ca în quote-offer.ts).
     */
    priceBasis: text().$type<PriceBasis>().notNull().default('m3'),
    lineTotalBani: bani(),
    /**
     * Prețul standard, doar când oferta arată o reducere la rând (tăiat, lângă `unitPriceBani`, pe aceeași
     * bază). Îl scrie un om; nu se ia singur din catalog (prețul intern de la „Cere ofertă” nu apare pe ofertă).
     */
    listUnitPriceBani: bani(),
    /** Colegul care a adăugat rândul (la telefon, după poză); gol = l-a cerut clientul. */
    addedById: text().references(() => users.id, { onDelete: 'restrict' }),
  },
  (t) => [
    index('quote_request_items_request_id_idx').on(t.requestId, t.position),
    index('quote_request_items_product_id_idx').on(t.productId),
    check('quote_request_items_quantity_check', sql`quantity > 0`),
    check('quote_request_items_thickness_cm_check', sql`thickness_cm > 0`),
    check('quote_request_items_width_cm_check', sql`width_cm > 0`),
    check('quote_request_items_length_m_check', sql`length_m > 0`),
    check('quote_request_items_volume_m3_check', sql`volume_m3 >= 0`),
    check('quote_request_items_unit_price_bani_check', sql`unit_price_bani >= 0`),
    check('quote_request_items_line_total_bani_check', sql`line_total_bani >= 0`),
    check('quote_request_items_list_unit_price_bani_check', sql`list_unit_price_bani >= 0`),
  ],
)

/**
 * Fiecare ofertă trimisă, cu ce a primit clientul atunci (rândurile, livrarea, mesajul), chiar
 * dacă cererea se schimbă după. Ultima trimitere e copiată și în `quote_requests.offerSent*`.
 */
export const quoteOfferSends = pgTable(
  'quote_offer_sends',
  {
    id: idColumn(),
    requestId: integer()
      .notNull()
      .references(() => quoteRequests.id, { onDelete: 'cascade' }),
    sentAt: moment().notNull().defaultNow(),
    sentVia: text().$type<OfferChannel>().notNull(),
    /** Gol doar la trimiterile copiate din Payload (azi nu se ține cine a trimis). */
    sentById: text().references(() => users.id, { onDelete: 'restrict' }),
    /** Adresa de email sau numărul de WhatsApp. */
    recipient: text().notNull(),
    totalBani: bani().notNull(),
    validUntil: moment(),
    content: jsonb().$type<OfferSendContent>().notNull(),
  },
  (t) => [
    index('quote_offer_sends_request_id_idx').on(t.requestId, t.sentAt),
    check('quote_offer_sends_total_bani_check', sql`total_bani >= 0`),
  ],
)

/** Notițele colegilor („Le văd doar colegii, nu și clientul”). */
export const quoteRequestNotes = pgTable(
  'quote_request_notes',
  {
    id: idColumn(),
    requestId: integer()
      .notNull()
      .references(() => quoteRequests.id, { onDelete: 'cascade' }),
    authorId: text().references(() => users.id, { onDelete: 'restrict' }),
    text: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('quote_request_notes_request_id_idx').on(t.requestId, t.createdAt)],
)

/** Poza listei sau PDF-ul trimis de client. Fișiere private. */
export const quoteRequestFiles = pgTable(
  'quote_request_files',
  {
    requestId: integer()
      .notNull()
      .references(() => quoteRequests.id, { onDelete: 'cascade' }),
    fileId: integer()
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
  },
  (t) => [
    primaryKey({ name: 'quote_request_files_pk', columns: [t.requestId, t.fileId] }),
    index('quote_request_files_file_id_idx').on(t.fileId),
  ],
)
