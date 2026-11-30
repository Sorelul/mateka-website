/**
 * Valorile permise pentru coloanele de tip „listă de opțiuni” și formele coloanelor jsonb.
 * Fără importuri din drizzle: fișierul poate fi folosit și în browser (formulare, filtre).
 * În baza de date sunt coloane `text` simple (fără enum Postgres): o valoare nouă = o intrare aici.
 */

// ——— Echipa și drepturi ———

/** Rolul ales pe ecranul „Echipa”. E doar eticheta presetării; drepturile reale sunt în `permissions`. */
export const TEAM_ROLES = ['vanzari', 'depozit', 'vede', 'admin', 'altfel'] as const
export type TeamRole = (typeof TEAM_ROLES)[number]

/**
 * Modulele cu drepturi pe bife. „echipa” nu e aici: o vede doar administratorul.
 * Un modul nou cere și o migrare care completează drepturile colegilor cu rol (docs/admin-nou/schema.md).
 */
export const PERMISSION_MODULES = [
  'cereri',
  'clienti',
  'produse',
  'categorii',
  'furnizori',
  'setari',
  'stoc',
  'flota',
] as const
export type PermissionModule = (typeof PERMISSION_MODULES)[number]

export const PERMISSION_ACTIONS = ['read', 'create', 'update', 'delete'] as const
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number]

export type ModulePermissions = { [action in PermissionAction]?: boolean }
export type UserPermissions = { [module in PermissionModule]?: ModulePermissions }

// ——— Fișiere ———

/** public: poze de produse, servite de site. private: fișiere de la clienți, servite doar de admin. */
export const FILE_VISIBILITIES = ['public', 'private'] as const
export type FileVisibility = (typeof FILE_VISIBILITIES)[number]

/** Colecția Payload din care a fost copiat fișierul (pentru copierea repetabilă și adresele vechi). */
export const FILE_LEGACY_SOURCES = ['media', 'quote-attachments', 'customer-files'] as const
export type FileLegacySource = (typeof FILE_LEGACY_SOURCES)[number]

// ——— Catalog ———

export const PRODUCT_KINDS = ['product', 'lumber'] as const
export type ProductKind = (typeof PRODUCT_KINDS)[number]

export const LUMBER_TYPES = ['scandura', 'rigla', 'sipca', 'dulap', 'grinda'] as const
export type LumberType = (typeof LUMBER_TYPES)[number]

/** price: prețul apare pe site; quote: „Cere ofertă”, fără preț. */
export const SALE_MODES = ['price', 'quote'] as const
export type SaleMode = (typeof SALE_MODES)[number]

export const PRICE_UNITS = ['buc', 'sac', 'm', 'm2', 'm3', 'kg', 'l', 'set', 'palet'] as const
export type PriceUnit = (typeof PRICE_UNITS)[number]

/** in_stock: „e în depozit”; on_order: „îl aducem în N zile” (leadTimeDays); on_request: „doar la cerere”. */
export const AVAILABILITIES = ['in_stock', 'on_order', 'on_request'] as const
export type Availability = (typeof AVAILABILITIES)[number]

/** Ce nu suprascrie importul de la furnizor, dacă a fost schimbat de mână. */
export const LOCKABLE_FIELDS = ['title', 'description', 'images', 'specs', 'price', 'availability'] as const
export type LockableField = (typeof LOCKABLE_FIELDS)[number]

/** gallery: pozele de sus (prima apare în catalog); description: grila de sub descriere. */
export const PRODUCT_IMAGE_PLACEMENTS = ['gallery', 'description'] as const
export type ProductImagePlacement = (typeof PRODUCT_IMAGE_PLACEMENTS)[number]

export const SUPPLIER_IMPORT_SOURCES = ['none', 'file', 'feed', 'scraper'] as const
export type SupplierImportSource = (typeof SUPPLIER_IMPORT_SOURCES)[number]

export type ProductSpec = { label: string; value: string }

// ——— Clienți ———

export const CUSTOMER_KINDS = ['person', 'company', 'tradesman'] as const
export type CustomerKind = (typeof CUSTOMER_KINDS)[number]

/** De unde a apărut clientul: din formularul site-ului, dintr-o cerere primită la telefon sau adăugat de mână. */
export const CUSTOMER_SOURCES = ['site', 'telefon', 'manual'] as const
export type CustomerSource = (typeof CUSTOMER_SOURCES)[number]

// ——— Cereri și oferte ———

/**
 * „Unde am rămas” cu o cerere, exact pașii de pe ecran:
 * sunat = De sunat, oferta = Am vorbit, trimit oferta, asteapta = Așteaptă răspuns,
 * castigata = A cumpărat, pierduta = N-a mai vrut. „Încheiate” = castigata + pierduta.
 */
export const QUOTE_STAGES = ['sunat', 'oferta', 'asteapta', 'castigata', 'pierduta'] as const
export type QuoteStage = (typeof QUOTE_STAGES)[number]

/** site: formularul de pe site; telefon: scrisă în admin („Cerere primită la telefon”). */
export const QUOTE_ORIGINS = ['site', 'telefon'] as const
export type QuoteOrigin = (typeof QUOTE_ORIGINS)[number]

export const DELIVERY_MODES = ['pickup', 'city', 'county'] as const
export type DeliveryMode = (typeof DELIVERY_MODES)[number]

export const QUOTE_ITEM_KINDS = ['lumber', 'product'] as const
export type QuoteItemKind = (typeof QUOTE_ITEM_KINDS)[number]

/** Pe ce e prețul unui rând de cherestea: pe m³ sau pe bucată. */
export const PRICE_BASES = ['m3', 'piece'] as const
export type PriceBasis = (typeof PRICE_BASES)[number]

export const OFFER_CHANNELS = ['email', 'whatsapp'] as const
export type OfferChannel = (typeof OFFER_CHANNELS)[number]

/** De ce „N-a mai vrut” (opțional): prețul, termenul, a luat de la alt furnizor, nu mai are nevoie, altceva. */
export const LOST_REASONS = ['pret', 'termen', 'alt_furnizor', 'nu_mai_are_nevoie', 'altul'] as const
export type LostReason = (typeof LOST_REASONS)[number]

/** Un rând din oferta trimisă, exact cum l-a primit clientul. */
export type OfferSendItem = {
  kind: QuoteItemKind
  label: string
  quantity: number
  /** Unitatea la produse; null la cherestea. */
  unit: PriceUnit | null
  lengthM: number | null
  volumeM3: number | null
  priceBasis: PriceBasis
  /** Prețul plătit de client. */
  unitPriceBani: number
  lineTotalBani: number
  /**
   * Prețul standard, doar la un rând cu reducere (apare tăiat, lângă `unitPriceBani`). Îl scrie un om.
   * Lipsește la trimiterile de dinainte de reduceri.
   */
  listUnitPriceBani?: number | null
  /** Valoarea rândului la prețul standard, calculată ca `lineTotalBani`. */
  listLineTotalBani?: number | null
}

/** Datele firmei de pe ofertă, cum erau la trimitere. */
export type OfferCompany = {
  /** Gol dacă „Date de pe site” nu are încă numele firmei; PDF-ul scrie atunci doar „Mateka Pro Distribution”. */
  name: string | null
  /** Codul fiscal, cu RO la plătitorii de TVA. */
  cif: string | null
  regCom: string | null
  registeredAddress: string | null
  /** Capitalul social („200 lei”); lipsește la trimiterile de dinainte. */
  shareCapital?: string | null
  /** Adresa depozitului, de unde se ridică marfa. */
  depotAddress: string | null
  phones: string[]
  email: string | null
}

/** Ce a primit clientul la o trimitere: rândurile, livrarea, transportul și mesajul. */
export type OfferSendContent = {
  items: OfferSendItem[]
  delivery: DeliveryMode
  address: string | null
  /** Transportul pus în total (0 la ridicare din depozit). */
  deliveryCostBani: number
  note: string | null
  validDays: number | null
  /** Lipsește la trimiterile de dinainte de PDF. */
  company?: OfferCompany | null
  /** Clientul, cum era scris pe cerere la trimitere; lipsește la trimiterile de dinainte de PDF. */
  client?: OfferClient | null
}

/** Cui i s-a trimis oferta (din contactul cererii). */
export type OfferClient = {
  name: string
  phone: string | null
  email: string | null
}

// ——— Stoc ———

/**
 * Felul unei mișcări de stoc. Mișcările nu se schimbă și nu se șterg; o greșeală se întoarce cu o anulare.
 * intrare: a venit marfă (cantitate > 0); iesire: a plecat marfă (< 0);
 * inventar: s-a numărat stocul (cantitatea = diferența față de ce scria, poate fi 0);
 * anulare: opusul unei mișcări greșite (`reversesId`).
 */
export const STOCK_MOVEMENT_KINDS = ['intrare', 'iesire', 'inventar', 'anulare'] as const
export type StockMovementKind = (typeof STOCK_MOVEMENT_KINDS)[number]

// ——— Mașini (flotă) ———

export const VEHICLE_KINDS = ['camion', 'duba', 'autoturism', 'stivuitor', 'remorca', 'altul'] as const
export type VehicleKind = (typeof VEHICLE_KINDS)[number]

/** Actele cu termen. iscir: autorizarea stivuitorului. altul: cu `label` („Verificare extinctor”). */
export const VEHICLE_DOCUMENT_KINDS = ['itp', 'rca', 'casco', 'rovinieta', 'iscir', 'altul'] as const
export type VehicleDocumentKind = (typeof VEHICLE_DOCUMENT_KINDS)[number]

/** De unde a venit cererea de pe site. Fără IP: amprenta lui stă în coloana `ipHash`. */
export type QuoteRequestSource = {
  page?: string
  referrer?: string
  utmSource?: string
  utmMedium?: string
  utmCampaign?: string
}

// ——— Datele de pe site ———

export type SitePhone = { number: string; label?: string }

// ——— Istoric ———

/**
 * Ce fel de lucru s-a schimbat. Un modul nou adaugă o valoare aici.
 * stock: stocul minim al unui produs (entityId = produsul); mișcările sunt ele însele istoricul.
 * vehicle: mașina și actele ei (entityId = mașina).
 */
export const AUDIT_ENTITIES = [
  'product',
  'category',
  'brand',
  'supplier',
  'customer',
  'quote_request',
  'user',
  'site_settings',
  'stock',
  'vehicle',
] as const
export type AuditEntity = (typeof AUDIT_ENTITIES)[number]

export const AUDIT_ACTIONS = ['create', 'update', 'delete', 'send_offer', 'merge', 'invite'] as const
export type AuditAction = (typeof AUDIT_ACTIONS)[number]

/** Câmpurile schimbate: valoarea dinainte și cea nouă. */
export type AuditChanges = Record<string, { from: unknown; to: unknown }>

// ——— Coada de lucrări de reîncercat ———

/** email: un email de trimis prin Resend; revalidate: apelul către site după o schimbare în admin. */
export const OUTBOX_KINDS = ['email', 'revalidate'] as const
export type OutboxKind = (typeof OUTBOX_KINDS)[number]

export type OutboxEmailPayload = {
  to: string[]
  subject: string
  html: string
  text: string
  replyTo?: string
  /** Fișiere de atașat (de exemplu poza listei), după id-ul din `files`. */
  attachmentFileIds?: number[]
}

export type OutboxRevalidatePayload = { paths?: string[]; tags?: string[] }

export type OutboxPayload = OutboxEmailPayload | OutboxRevalidatePayload
