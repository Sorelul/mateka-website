# Schema bazei noi (`mateka_app`)

Schema e în `packages/db/src/schema/`, scrisă cu Drizzle 0.45. Aici e lista tabelelor, regulile pe care le cer serviciilor și ce devine fiecare câmp din Payload. Valorile permise pentru coloanele de tip listă sunt în `values.ts`.

## Cum se folosește

- **Versiuni.** `packages/db` folosește exact versiunile aduse la început de Payload la rădăcină: `drizzle-orm` 0.45.2, `drizzle-kit` 0.31.7, `pg` 8.20.0, `@types/pg` 8.20.0. Așa există o singură copie a fiecăruia, fără `packages/db/node_modules`. Payload a fost scos în valul 3, deci versiunile se pot ridica, deliberat, în toate pachetele odată.
- **Numele coloanelor.** Cheile din TS sunt camelCase, coloanele din bază snake_case. Pentru asta, clientul și drizzle-kit au nevoie de aceeași setare:
  ```ts
  drizzle({ client: pool, schema, casing: 'snake_case' })                 // packages/db/src/index.ts
  defineConfig({ dialect: 'postgresql', schema: './src/schema/index.ts',
                 out: './migrations', casing: 'snake_case' })              // drizzle.config.ts
  ```
  `drizzle-kit generate` aplică setarea. `drizzle-kit export` o ignoră și scoate nume camelCase, deci nu-l folosiți ca să verificați SQL-ul. În CHECK-uri numele coloanelor sunt scrise de mână, în snake_case.
- **Momentele** sunt `timestamp(3) with time zone`, la milisecundă, cât ține un `Date` din JS. Așa o valoare citită și scrisă înapoi rămâne identică.
- **Migrările** sunt în `packages/db/migrations`: `0000_schema-initiala` e schema de mai jos, așa cum a fost verificată; `0001_limite-login-si-furnizori` adaugă tabelul `rate_limits` și coloanele `search_text` și `version` la `suppliers`; `0002_nume-unic-furnizori` adaugă `suppliers.name_key` (numele normalizat, `NOT NULL`) cu index unic. 0002 presupune că `suppliers` e gol (adevărat peste tot când a fost scrisă: baza nouă nu are încă date); pe o bază cu furnizori, coloana s-ar completa întâi cu `normalizeSearch(name)`. `0003_versiune-categorii-marci` adaugă `version` la `categories` și `brands`, iar `0004_versiune-conturi-setari` la `users` și `site_settings`, ca la celelalte tabele modificate din admin. La `users`, versiunea crește doar la schimbările din Echipa și Contul meu, nu la login. `0005_rulari-copiere` adaugă `legacy_copy_runs`, `0006_rol-admin-consistent` leagă rolul „admin” de `is_admin` (CHECK), iar `0007_registru-copiere` adaugă `legacy_copy_rows` (registrul copierii, mai jos). `drizzle.config.ts` refuză o bază numită `mateka` (baza veche a Payload, păstrată local). Se fac cu `npm run db:generate` și se aplică cu `npm run db:migrate`.
- **Better Auth, versiunea 1.7.3 sau mai nouă** (fixat la 1.7.27). Versiunile 1.7.0–1.7.2 cereau o coloană `issuer` în `account`, iar 1.7.3 a scos-o. Tabelele au nume la plural (`user` e cuvânt rezervat în Postgres), deci adaptorul primește:
  ```ts
  drizzleAdapter(db, {
    provider: 'pg',
    transaction: true,
    schema: { user: users, session: sessions, account: accounts, verification: verifications, rateLimit: rateLimits },
  })
  ```
  - Fără `usePlural`.
  - Câmpurile noastre (`isAdmin`, `active`, `role`, `permissions`, `lastSeenAt`) au valori implicite în bază, pentru că Better Auth scrie doar câmpurile pe care le știe. Serviciile citesc drepturile prin Drizzle, după `userId` din sesiune.
  - Înregistrarea publică e oprită (`emailAndPassword.disableSignUp`, verificat în 1.7.27: `/sign-up/email` răspunde `EMAIL_PASSWORD_SIGN_UP_DISABLED`).
  - Un cont cu `active = false` se oprește dintr-un hook la crearea sesiunii (`ACCOUNT_DISABLED`, 403). Fără cache al sesiunii în cookie: fiecare cerere recitește colegul (`loadActor`), deci un cont oprit iese imediat. La oprire, `deactivateUser` din `@mateka/core/users` șterge și sesiunile, și linkurile de parolă nefolosite.
  - Linkul de parolă e de unică folosință; după ce omul își pune parola, se închid toate sesiunile lui (`revokeSessionsOnPasswordReset`) și se anulează celelalte linkuri (`onPasswordReset` → `endPasswordLinks`, care șterge din `verifications` rândurile `reset-password:%` ale contului).
  - Rutele Better Auth nefolosite (înregistrare, conturi sociale, `/update-user`, `/change-email`, `/delete-user` …) sunt oprite cu `disabledPaths` și răspund 404.
  - Limita de încercări (login, cereri de link) stă în `rate_limits` (`rateLimit.storage: 'database'`), pentru că Passenger poate porni mai multe procese.
  - Fără pluginul `admin` din Better Auth: pluginul adaugă la `user` propriul `role` (implicit „user”) și s-ar bate cap în cap cu al nostru.
- **Linkul „Trimite-i link să-și pună parola”** (și resetarea) e bun **24 de ore**: `emailAndPassword.resetPasswordTokenExpiresIn: 60 * 60 * 24`. Folosește fluxul de resetare din Better Auth, deci nu e nevoie de alt tabel:
  - adminul creează contul fără parolă;
  - `requestPasswordReset` cere doar ca utilizatorul să existe și scrie în `verifications` codul `reset-password:<cod>`;
  - la setarea parolei, `resetPassword` creează rândul `accounts` (`providerId = 'credential'`, `accountId = userId`).

  Fără acel rând, colegul nu și-a pus încă parola.
- **Conturile nu se șterg** după ce omul a scris ceva. Cheile spre `users` sunt `restrict`: autorul notelor, cel din istoric, cine a urcat un fișier, a scris o cerere, a trimis o ofertă, a adăugat un rând sau a schimbat datele de pe site. Un coleg care pleacă primește `active = false`. Doar `sessions` și `accounts` se șterg odată cu contul.
- **Versiunea (`version`)** e pe `quote_requests`, `products`, `customers` și `suppliers` (furnizorii sunt modulul-model pentru celelalte). Serviciul o crește la orice schimbare și salvează cu `WHERE id = ? AND version = ?`. Dacă nu se schimbă niciun rând, cineva a salvat între timp și răspunsul e `conflict`. La cereri, versiunea crește și când se schimbă rândurile, notițele sau fișierele. Trimiterea ofertei compară versiunea văzută în previzualizare.
- **Căutarea.** Coloanele `searchText` le scrie serviciul cu `normalizeSearch`. Căutarea e de tip „conține”, deci nu au index: un index btree nu ajută la `LIKE '%…%'` și ar putea cădea pe textele lungi.
- **Telefoanele normalizate** sunt doar cifre, cu prefixul țării: `0722 523 308` → `40722523308`. E rezultatul `toE164` de azi, fără `+`.
- **Limitele formularului** (`quote-limits`) numără doar cererile cu `origin = 'site'`. Cele scrise în admin nu consumă din limita clientului.
- **Fișierele rămase fără legătură.** Ștergerea unui client sau a unei cereri șterge legăturile, dar nu rândul din `files` și fișierul de pe disc. Le șterge serviciul, când nu mai sunt legate de nimic.
- **Coada `outbox`** ține emailurile și anunțurile către site (`/api/revalidate`), ca o eroare să nu strice salvarea (ARHITECTURA.md):
  - serviciul scrie rândul în aceeași tranzacție cu schimbarea;
  - un proces ia rândurile cu `doneAt` gol și `nextAttemptAt` trecut;
  - la reușită pune `doneAt`;
  - la eșec crește `attempts`, scrie `lastError` și mută `nextAttemptAt` mai târziu.
- **`values.ts` nu importă nimic din Drizzle**, deci poate fi folosit și în browser, dacă `packages/db/package.json` îl exportă separat (de exemplu `"./values"`).

## Tabelele

| Tabel | Ce ține |
|---|---|
| `users` | Colegii: datele Better Auth plus `isAdmin`, `active` („Poate intra”), `role` (presetarea de pe ecran), `permissions` (bifele), `lastSeenAt` |
| `sessions` | Sesiunile Better Auth (index pe `expiresAt`, pentru curățare) |
| `accounts` | Parola (providerId `credential`); unic pe (providerId, accountId) |
| `verifications` | Coduri de unică folosință: resetare și link de setare a parolei |
| `files` | Orice fișier din `STORAGE_DIR`, public sau privat, cu cheia din Payload pentru copiere și redirect |
| `categories` | Categoriile, una în alta prin `parentId` |
| `brands` | Mărcile |
| `suppliers` | Furnizorii (sursa importurilor), cu `search_text`, `version` și `name_key` (numele normalizat, unic) |
| `products` | Produsele și cheresteaua; `published` = „Se vede pe site”, `archivedAt` = scos din vânzare |
| `product_lengths` | Lungimile de cherestea, câte un rând (id stabil, pentru stoc); `archivedAt` = scoasă de la produs, păstrată pentru mișcările vechi |
| `product_slug_redirects` | Adresele vechi de produs care trimit la cel de acum |
| `product_images` | Pozele produsului, în ordine: galeria și grila de sub descriere |
| `customers` | Clienții |
| `customer_phones` | Telefoanele clientului: cum e scris și normalizat |
| `customer_emails` | Emailurile clientului: cum e scris și cu litere mici |
| `customer_notes` | Notele despre client, cu autor și dată |
| `customer_files` | Fișierele clientului (contracte, facturi), cu titlu și notă |
| `quote_requests` | Cererile de ofertă: „Unde am rămas”, contactul, livrarea, „nu știu exact ce-mi trebuie”, oferta în lucru și ultima trimitere |
| `quote_request_items` | Rândurile cererii, cu prețul pe rând |
| `quote_offer_sends` | Fiecare ofertă trimisă, cu ce a primit clientul atunci |
| `quote_request_notes` | Notițele colegilor la cerere |
| `quote_request_files` | Poza sau PDF-ul trimis de client |
| `site_settings` | „Date de pe site”: un singur rând (id = 1), cu datele firmei (`company*`, inclusiv capitalul social, migrarea `0011`) |
| `stock_movements` | Mișcările de stoc: intrare, ieșire, inventar, anulare; nu se schimbă și nu se șterg |
| `stock_minimums` | Stocul minim pe (produs, lungime) |
| `vehicles` | Mașinile firmei (și stivuitoarele, remorcile) |
| `vehicle_documents` | Actele mașinilor cu termen: ITP, RCA, CASCO, rovinieta, ISCIR, altele; fiecare reînnoire e un rând nou |
| `audit_log` | Istoricul: cine ce a schimbat, la orice modul |
| `outbox` | Emailuri și anunțuri către site, de trimis sau de reîncercat |
| `rate_limits` | Limita de încercări a Better Auth (login, linkuri de parolă), pe IP și adresă |

## Regulile din bază și cele din servicii

**În bază (CHECK):**
- cantitățile sunt > 0;
- banii (`*_bani`) sunt ≥ 0;
- `leadTimeDays` ≥ 1, `offerValidDays` ≥ 1;
- grosimea, lățimea și lungimea sunt > 0 acolo unde sunt completate;
- volumele și totalurile sunt ≥ 0;
- un produs publicat are categorie;
- `site_settings` are un singur rând.

**În servicii:**
- **Numele unui furnizor** e unic după `name_key` (fără diacritice, litere mici, spații strânse). Indexul unic din bază oprește și două adăugări simultane; serviciul traduce eroarea în `conflict`, cu mesaj pe câmpul „nume”.
- **`product_slug_redirects.oldSlug`** nu poate fi egal cu niciun `products.slug` de acum. Când se schimbă slug-ul unui produs, cel vechi se adaugă singur aici. Dacă un produs vrea un slug care e adresă veche, serviciul refuză, iar omul poate scoate întâi redirectul.
- **Un produs arhivat** nu se publică.
- **Fiecare produs își alege prețul**, și cheresteaua: prețul afișat sau „Cere ofertă”.
- **`role` și `isAdmin`:** rolul „admin” ține `isAdmin = true`, iar celelalte roluri îl țin `false`.
- **Rândurile de cerere** se modifică pe loc (id-ul rămâne același), nu se șterg și se scriu din nou. Ca în `quote-offer.ts`:
  - `priceBasis` (implicit `m3`) contează doar la cherestea: pe m³, valoarea e volum × preț; pe bucată, bucăți × preț;
  - la produse valoarea e mereu cantitate × preț, iar `priceBasis` se ignoră.
- **`lostReason` și `lostNote`** se completează doar la `stage = 'pierduta'` și se golesc la ieșirea din pasul ăsta.
- **`stageChangedAt`** se schimbă doar când se schimbă `stage`.
- **La trimiterea unei oferte**, serviciul scrie un rând în `quote_offer_sends` (cu tot conținutul trimis) și copiază ultima trimitere în `quote_requests.offerSent*`, în aceeași tranzacție.

## Decizii, pe scurt

- **Telefonul nu e unic între clienți.** E unic doar la același client, iar căutarea merge pe un index obișnuit. Același număr la doi clienți e permis și pune cererea „de verificat”, ca azi. La unire, numerele și emailurile pe care clientul păstrat le are deja se sar.
- **Lungimile au tabelul lor** (`product_lengths`, unic pe produs + lungime), ca stocul de mai târziu să se lege de un rând. Cererea își copiază lungimea aleasă (`lengthM`), fără cheie spre lungime.
- **Pozele produsului au `placement`:** `gallery` sau `description`. 24 de poze sunt la mai multe produse, deci cheia e (produs, loc, fișier).
- **Rândurile de cerere** au `quantity` cu zecimale („2 kg”, „40,5 m²”) și unitatea copiată din produs (`unit`). `addedById` arată „adăugat de Sorin, la telefon”.
- **Valorile pentru „Unde am rămas”** sunt cheile de pe ecran: `sunat`, `oferta`, `asteapta`, `castigata`, `pierduta`. Celelalte liste își păstrează valorile de azi (`in_stock`, `buc`, `pickup`…).
- **Id-urile:**
  - cererile, clienții, produsele, categoriile, mărcile și furnizorii păstrează id-urile din Payload (cererea #12 rămâne #12);
  - fișierele primesc id-uri noi, pentru că cele trei colecții Payload aveau fiecare numerotarea ei; legătura veche e în `legacySource` + `legacyId`;
  - conturile primesc id-uri text noi.
- **Banii sunt întregi, în bani** (`× 100`, rotunjit la ban), cu TVA, ca azi.

## Din Payload în baza nouă

> Istoric: copierea s-a încheiat, iar scriptul a fost scos odată cu Payload, în valul 3 (e în git, la 17281ff). Secțiunile de mai jos, până la „Module noi”, rămân ca explicație pentru datele copiate.

Numerele dintre paranteze sunt din baza locală (`mateka`). Cea de producție poate avea altele.

### `users` → `users` (+ `accounts`)

| Payload | Nou |
|---|---|
| `id` (număr) | `id` text nou, determinist (`payload-<id>`), ca o nouă rulare să dea același rând |
| `email` | `email`, cu litere mici |
| `name` (opțional) | `name` (obligatoriu la Better Auth): gol → partea din email dinainte de @ |
| `active` (gol = activ) | `active` |
| `isAdmin` | `isAdmin`. `role` = `admin` dacă e administrator; altfel presetarea care se potrivește exact cu bifele, sau `altfel` |
| `permissions_<modul>_<acțiune>` (22 de bife) | `permissions` jsonb, doar bifele `true`: `{ "cereri": { "read": true } }` |
| `hash`, `salt`, `reset_password_*`, `login_attempts`, `lock_until` | Nu se copiază. Payload folosește pbkdf2-sha256, Better Auth scrypt: fiecare coleg primește link să-și pună parola. |
| `users_sessions` | Nu se copiază (toți intră din nou) |
| — | `emailVerified = true` (conturile le face administratorul), `lastSeenAt` gol |

### `media`, `quote-attachments`, `customer-files` → `files`

| Payload | Nou |
|---|---|
| `id` | `legacyId`, cu `legacySource` = numele colecției; `id` nou |
| fișierul de pe disc | copiat în `STORAGE_DIR` sub un `storageKey` nou, aleatoriu: `public/…` pentru `media`, `private/…` pentru celelalte două |
| `filename` | `originalName` și `legacyFilename` |
| `mimeType`, `filesize` | `mimeType`, `sizeBytes`; dacă lipsesc, se citesc din fișierul de pe disc (azi nu lipsesc) |
| `width`, `height`, `alt`, `sourceUrl` | la fel |
| `url`, `thumbnailURL`, `focalX`, `focalY` | Nu se copiază |

**Adresele vechi ale pozelor.** O cerere la `/api/media/file/<nume>` se caută după (`legacySource = 'media'`, `legacyFilename = <nume>`) și primește redirect 301 la adresa nouă. Legăturile spre fișiere se refac după cheia veche:
- `product_images`, din `images` și `descriptionImages`;
- `categories.imageId` și `brands.logoId`;
- `quote_request_files`, din `attachments`;
- `customer_files`, din `files`, cu `title` și `note` din colecția `customer-files`.

### `categories` → `categories` (18)

| Payload | Nou |
|---|---|
| `title`, `slug`, `description` | la fel |
| `parent` | `parentId` (copierea scrie întâi părinții) |
| `order` | `sortOrder` |
| `image` | `imageId`, prin cheia veche a fișierului |
| `seo.metaTitle`, `seo.metaDescription` | `metaTitle`, `metaDescription` |

### `brands` → `brands` (8)

`name`, `slug`, `website`, `description` și `showOnHome` trec la fel. `logo` → `logoId` (prin cheia veche), `order` → `sortOrder`.

### `suppliers` → `suppliers` (0)

Toate câmpurile trec la fel. `searchText` se calculează (nume, site, contact), `nameKey` = `normalizeSearch(name)` (doi furnizori cu același nume normalizat nu pot exista), `version` = 1.

### `products` → `products` + `product_lengths` + `product_slug_redirects` + `product_images` (135, din care 22 de cherestea)

| Payload | Nou |
|---|---|
| `title`, `slug`, `shortDescription` | la fel |
| `legacySlugs` (53) | câte un rând în `product_slug_redirects` (azi niciunul nu e egal cu un slug de acum) |
| `kind`: `standard` / `lumber` | `kind`: **`product`** / `lumber` |
| `category`, `brand` | `categoryId`, `brandId` |
| `images` (402), `descriptionImages` (140) | `product_images` cu `placement` `gallery` / `description`, `position` = ordinea |
| `description` (Lexical JSON, 113) | `descriptionHtml`: convertit în HTML și curățat |
| `specs[]` | `specs` jsonb `[{ label, value }]` |
| `lumber.lumberType`, `thicknessCm`, `widthCm`, `species` | `lumberType`, `thicknessCm`, `widthCm`, `species` |
| `lumber.lengthsM` (51) | câte un rând în `product_lengths`, `position` = ordinea |
| `saleMode`: `quote` / `price` / `online` | `saleMode`: `quote` / `price` / **`online` → `price`** |
| `price` (lei) | `priceBani` = `round(price × 100)` |
| `priceUnit`, `priceNote` | la fel (`priceUnit` poate rămâne gol) |
| `availability`, `leadTimeDays` | la fel |
| `supplier`, `supplierSku`, `sku` | `supplierId`, **`supplierCode`**, `sku` |
| `lockedFields`, `seo.*` | `lockedFields`, `metaTitle`, `metaDescription` |
| `_status`: `published` / `draft` | `published`: `true` / `false` |
| versiunile (`_products_v`, 335) | Nu se copiază: fără ciorne. Istoricul nou e în `audit_log`. |
| — | `archivedAt` gol, `version` = 1, `searchText` calculat |

### `customers` → `customers` + `customer_phones` / `customer_emails` / `customer_notes` / `customer_files` (1)

| Payload | Nou |
|---|---|
| `name`, `kind`, `company`, `cui`, `address`, `source`, `primaryPhone`, `tags` | la fel |
| `phones[]` | `customer_phones`: `number`, `normalized` recalculat („40…”), `position`. Dublurile la același client se sar. |
| `emails[]` | `customer_emails`: `email`, `normalized` (litere mici). Dublurile la același client se sar. |
| `notes[]` (`text`, `author`, `writtenAt`) | `customer_notes`: `text`, `authorId` (`payload-<id>`), `createdAt` = `writtenAt` |
| `files` | `customer_files`, prin cheia veche a fișierului |
| `searchText` | recalculat |
| `requestCount`, `lastRequestAt` (calculate la citire) | Nu sunt coloane: se numără din `quote_requests` |

### `quote-requests` → `quote_requests` + rânduri / trimiteri / notițe / fișiere (0 local)

| Payload | Nou |
|---|---|
| `status` | `stage`: `new` → **`sunat`**, `in_progress` → **`oferta`**, `quoted` → **`asteapta`**, `won` → **`castigata`**, `lost` → **`pierduta`** |
| — | `stageChangedAt` = `offer.sentAt` la `asteapta`, altfel `updatedAt`. `lostReason` și `lostNote` rămân goale. |
| — | `origin`: `site` dacă are `consentAt`, altfel `telefon`; `createdById` gol |
| `name`, `phone`, `email` | la fel (emailul cu litere mici); `phoneNormalized` calculat |
| `delivery`, `address`, `message` | la fel |
| `needsHelp`, `projectNote`, `smallOrderConfirmed` | Payload nu le are ca câmpuri: se scot din începutul mesajului, unde le pune formularul site-ului („Vrea ajutor cu lista. Ce construiește: …” → `needsHelp` + `projectNote`; „A confirmat în formular că vrea doar atât.” → `smallOrderConfirmed`). Altfel `false`, gol, `false` |
| `customer`, `customerReview` | `customerId`, `customerReview` |
| `items[]` | `quote_request_items`: `position` = ordinea, `kind` (gol → `lumber`, ca valoarea implicită din Payload), `productId`, `label` (gol → numele produsului sau „Rând fără descriere”), `thicknessCm`, `widthCm`, `lengthM`, `quantity`, `volumeM3`, `priceBasis` (gol → `m3`) |
| `items[].unitPrice`, `items[].lineTotal` | `unitPriceBani`, `lineTotalBani` (× 100). Se copiază, nu se recalculează. |
| — | `unit` la rândurile de produs = `priceUnit`-ul produsului; `addedById` gol |
| `totalPieces`, `totalVolumeM3` | la fel |
| `offer.deliveryCost`, `offer.total` | `offerDeliveryCostBani`, `offerTotalBani` (× 100) |
| `offer.validDays` | `offerValidDays` (gol → 7) |
| `offer.note` | `offerNote` |
| `offer.sentAt`, `sentVia`, `validUntil` | `offerSentAt`, `offerSentVia`, `offerValidUntil`, plus un rând în `quote_offer_sends`. Destinatarul e emailul (la email) sau telefonul (la WhatsApp), `sentById` gol. `content` se refac din rândurile de la copiere, pentru că Payload nu a păstrat ce s-a trimis. |
| `attachments` | `quote_request_files`, prin cheia veche a fișierului |
| `internalNotes` | un rând în `quote_request_notes`, fără autor, cu `createdAt` = `updatedAt` al cererii |
| `consentAt` | la fel |
| `source.page`, `referrer`, `utmSource`, `utmMedium`, `utmCampaign` | `source` jsonb cu aceleași chei |
| `source.ipHash` | `ipHash` |
| — | `version` = 1 |

### `site-settings` → `site_settings` (rândul 1)

| Payload | Nou |
|---|---|
| `address`, `whatsapp`, `email`, `mapsUrl`, `wazeUrl`, `facebookUrl`, `instagramUrl`, `responseTime`, `onOrderLeadTime`, `deliveryInfo`, `sendClientConfirmation` | la fel |
| `phones[]` | `phones` jsonb `[{ number, label }]` |
| `openingHours` (text pe mai multe rânduri) | `openingHours` jsonb: câte un element pe rând, fără rândurile goale |
| `quoteNotificationEmails[]` | `quoteNotificationEmails` jsonb (listă de adrese) |

### Ce nu se copiază deloc

`payload_kv`, `payload_locked_documents*`, `payload_preferences*`, `payload_migrations`, `users_sessions` și versiunile produselor. Câmpurile de tip `ui` nu au date.

## Copierea: se poate rula de mai multe ori

**Prima rulare și oricare alta dau același rezultat.**
- Conturile se scriu după `id` (`payload-<id>`), iar tabelele cu id păstrat după `id`, cu `db.insert(t).overridingSystemValue()…onConflictDoUpdate({ target: t.id })`. Fișierele se scriu după (`legacySource`, `legacyId`).
- Tabelele-copil se înlocuiesc întregi, pentru fiecare părinte copiat, în aceeași tranzacție: telefoane, emailuri, note, rânduri, lungimi, redirecturi, poze și fișiere legate. Payload le dă id-uri text, deci nu au cheie de potrivire.
- Fișierele de pe disc se copiază doar dacă lipsesc.
- `createdAt` și `updatedAt` se trimit explicit, din Payload. Altfel valorile implicite pun ora copierii peste tot.
- **Registrul** `legacy_copy_rows` (colecție, id Payload → id nou, `updatedAt`-ul din Payload copiat) se scrie în aceeași tranzacție cu rândul. Un rând din registru care lipsește din baza nouă a fost șters în admin și nu se mai adaugă. Un rând lucrat în admin, cu Payload mai nou decât versiunea din registru, e conflict la fiecare rulare, până îl rezolvă un om.

**Ordinea:** conturi, fișiere, categorii (părinții întâi), mărci, furnizori, produse (cu lungimi, redirecturi și poze), clienți (cu telefoane, emailuri, note și fișiere), cereri (cu rânduri, trimiteri, notițe și fișiere), setări. La sfârșit se mută secvențele după maxim: `SELECT setval(pg_get_serial_sequence('"products"', 'id'), coalesce(max(id), 0) + 1, false) FROM products`, pentru fiecare tabel cu id păstrat.

**Rularea „delta”, la trecere.** Cât timp site-ul scrie încă în Payload, vin cereri noi (și clienți noi, din potrivire). O rulare delta copiază doar cererile cu `id` mai mare decât ultima copiată, plus clienții de care sunt legate. Dacă adminul nou primește între timp cereri la telefon, cele două numerotări nu trebuie să se ciocnească. De aceea, după prima copiere, secvențele `quote_requests` și `customers` din baza nouă sar cu o rezervă: `setval(…, max(id) + 1000, false)`. Cererile din Payload au loc dedesubt.

**Verificare:** numerele de mai sus trebuie să iasă la fel. Local, la copiere:
- niciun slug vechi nu e egal cu unul de acum;
- niciun fișier nu are tipul sau mărimea lipsă;
- niciun email de cont nu are litere mari;
- niciun client nu are emailuri dublate.

## Module noi și drepturile colegilor

Presetările de rol se copiază în `users.permissions` la salvare, deci un modul nou (de exemplu `stoc`) nu apare singur la colegii care au deja cont. În aceeași versiune care adaugă modulul:

1. Valoarea nouă intră în `PERMISSION_MODULES` (și în presetările din `@mateka/core`).
2. O migrare scrisă de mână (`drizzle-kit generate --custom --name=drepturi-stoc`) completează rolurile cu presetare, de exemplu:
   ```sql
   UPDATE users SET permissions = permissions || '{"stoc": {"read": true, "create": true, "update": true, "delete": true}}'::jsonb WHERE role = 'depozit';
   UPDATE users SET permissions = permissions || '{"stoc": {"read": true}}'::jsonb WHERE role IN ('vanzari', 'vede');
   ```

Administratorii văd tot, prin `isAdmin`. Colegii cu „altfel” nu primesc nimic: le bifează administratorul.

## Stoc și mașini (valul 4)

- **Stoc** (`stock.ts`). Stocul de acum e suma `stock_movements.quantity` pe (produs, lungime), cu semn: intrarea e pozitivă, ieșirea negativă, inventarul scrie diferența față de ce scria (și cât s-a numărat, `countedQuantity`), anularea e opusul unei mișcări greșite (`reversesId`, o singură dată). Cheresteaua se ține pe lungimi, în bucăți; restul produselor fără lungime, în unitatea produsului. O cheie pe (`productLengthId`, `productId`) ține lungimea legată de produsul ei. Un produs sau o lungime cu mișcări nu se șterge: produsul se scoate din vânzare, lungimea primește `archivedAt`. Stocul minim (`stock_minimums`) dă alerta de pe Acasă. Stocul nu schimbă disponibilitatea de pe site. Mișcările trimise odată dintr-un formular au același `submissionId` (migrarea `0010`), ca o reîncercare să nu le scrie de două ori.
- **Mașini** (`fleet.ts`). `vehicles` (numărul de înmatriculare e opțional, pentru stivuitoare; `plateKey` unic printre mașinile în folosință) și `vehicle_documents`: fiecare act reînnoit e un rând nou, iar cel valabil acum e cel cu `validUntil` cel mai târziu pe (mașină, fel, `labelKey`). `closedAt` pe ultimul act oprește alerta („Nu se mai reînnoiește”). Datele sunt zile (`date`), comparate cu ziua din București. Livrările legate de cereri (`deliveries`) nu sunt încă făcute.
- **Drepturile** `stoc` și `flota` au intrat în `PERMISSION_MODULES`, cu migrarea `0009_drepturi-stoc-masini` (de mai sus); istoricul are `stock` (stocul minim, pe produs) și `vehicle` (mașina și actele ei).

## Întrebări pentru proprietar: răspunsuri

1. **Produs nou ascuns până îl pornește cineva:** da (`published` = false implicit).
2. **Prețul la cherestea:** se alege la fiecare produs (prețul afișat sau „Cere ofertă”), fără regulă impusă.
3. **„Vândut online (în curând)”:** dispare (`online` → `price`).
4. **Linkul de setare sau resetare a parolei:** bun 24 de ore.
5. **Adresele vechi ale pozelor** (`/api/media/file/<nume>`): redirect, prin `files.legacyFilename`.
6. **„N-a mai vrut”:** motiv opțional (`lostReason`: preț, termen, alt furnizor, nu mai are nevoie, altul) și o notă (`lostNote`).
7. **Același telefon la doi clienți:** permis, cu cererea „de verificat”.

## Ce am verificat și unde

- **Drizzle 0.45.2.** `numeric({ mode: 'number' })` există: `PgNumericConfig` are `mode?: 'string' | 'number' | 'bigint'`. Am mai văzut `insert(...).overridingSystemValue()`, `index().using(…)`, `primaryKey({ name, columns })` și `check(name, sql)`.
- **Verificarea schemei:**
  - `tsc --noEmit -p packages/db/tsconfig.json` trece, la fel un fișier de probă cu `db.query`, inserturi și upsert pe cheia veche a fișierelor;
  - toate relațiile se construiesc la rulare (`toSQL()`, fără bază);
  - `drizzle-kit generate` (0.31.7, într-un folder temporar) dă coloane snake_case, `timestamp (3)` peste tot și CHECK-urile de mai sus.
- **Better Auth.**
  - Câmpurile sunt din `packages/core/src/db/get-tables.ts` și din [ghidul de upgrade la 1.7](https://better-auth.com/docs/guides/1-7-upgrade-guide); maparea, din [adaptorul Drizzle](https://www.better-auth.com/docs/adapters/drizzle).
  - Fluxul de invitație e din `api/routes/password.ts` și `utils/password.ts` (ramura main). Termenul îl dă `resetPasswordTokenExpiresIn`, implicit o oră.
  - Scrypt e din [documentația email + parolă](https://www.better-auth.com/docs/authentication/email-password), iar câmpurile pluginului `admin` din [documentația pluginului](https://www.better-auth.com/docs/plugins/admin).
  - Hashing-ul Payload (pbkdf2-sha256) l-am văzut în `payload/dist/auth`.
- **Verificat la fundație (1.7.27, Postgres 17 local):** migrările se aplică pe o bază goală; `disableSignUp`; maparea la plural, inclusiv `rateLimit`; fluxul link → `/reset-password/<cod>` → parolă nouă creează rândul `accounts` (`credential`, `accountId = userId`); hook-ul pentru conturi oprite; limita de încercări în bază.
- **Nefolosit:** `additionalFields` (câmpurile noastre se citesc prin Drizzle) și join-urile Better Auth (`advanced.database.joins` rămâne oprit).
