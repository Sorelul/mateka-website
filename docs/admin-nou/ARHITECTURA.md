# Adminul nou: arhitectură și reguli de lucru

Documentul e contractul pentru toți cei care lucrează la adminul nou (oameni sau agenți). Când ceva de aici nu mai e adevărat, se schimbă aici întâi.

## De ce

Adminul Payload e prea tehnic pentru oamenii din depozit. Construim un admin propriu, separat, pe `admin.matekaprodistribution.ro`, cu interfața din [ecranele aprobate](https://claude.ai/artifact/FbFdqCnXzFtKfXqiBYn9St): liste de lucru („De sunat”, „De trimis oferta”), cuvinte din depozit, nu din programare.

Payload a fost scos din repo în etapa 3 (valul 3, vezi mai jos). Site-ul și adminul folosesc aceeași bază, din `DATABASE_URL`.

## Structura repo-ului

```
apps/site       @mateka/site    site-ul public (Next.js), pe aceeași bază ca adminul
apps/admin      @mateka/admin   adminul nou (Next.js), pe subdomeniul admin.
packages/db     @mateka/db      schema Drizzle, migrările, conexiunea la Postgres
packages/core   @mateka/core    logica: servicii, drepturi, calcule (cherestea, oferte, clienți)
docs/           documentație (asta, deploy pe Plesk)
```

- **npm workspaces.** Un singur `package-lock.json`, la rădăcină. `npm install` / `npm ci` se rulează doar din rădăcină.
- **Pachetele interne sunt cod TypeScript, fără build propriu.** Aplicațiile le compilează prin `transpilePackages: ['@mateka/db', '@mateka/core']`. Fiecare pachet își declară intrările în `exports` din `package.json`.
- **Variabile de mediu:** fiecare aplicație are ale ei, ca pe Plesk (unde se pun din extensia Node.js). Local: `apps/site/.env` pentru site și `.env` la rădăcină pentru admin și `packages/db`; amândouă cu același `DATABASE_URL` (local `mateka_app`). Adminul îl încarcă din `next.config.ts`: `updateInitialEnv(process.env)` și apoi `loadEnvConfig(rădăcină, dev, console, true)`. Un `loadEnvConfig` simplu nu ajunge, pentru că Next a citit deja env-ul aplicației și îl ține în cache.
- **Porturi locale:** site 3000, admin 3001. Postgres din Docker pe 5433: baza `mateka_app` (a site-ului și a adminului). Mai e acolo `mateka`, baza veche a Payload, păstrată doar local: nu o folosește nimic, iar migrările o refuză.

## Tehnologii

| Ce | Cu ce | De ce |
|---|---|---|
| Aplicațiile | Next.js 16, React 19, TypeScript strict | Același lucru ca site-ul; rulează pe Plesk cu extensia Node.js |
| Baza de date | Postgres 17, Drizzle ORM 0.45, drizzle-kit 0.31, driverul `pg` 8 | Schemă scrisă în TS, migrări SQL care se pot citi |
| Login | Better Auth 1.7 (fixat la 1.7.27), adaptorul Drizzle, email + parolă | Sesiuni în baza noastră; fără înregistrare publică; limita de încercări tot în bază |
| Interfața adminului | shadcn/ui (Tailwind 4), lucide, TanStack Table **v9**, react-hook-form, zod 4 | Componente pe care le putem schimba oricât. Atenție: shadcn folosește acum TanStack Table v9 (`useTable`, `tableFeatures`); exemplele vechi v8 (`useReactTable`) nu merg |
| Descrierile de produs | Tiptap 3, cu: îngroșat, cursiv, titlu (h3), listă, link, tabel | Exact ce folosesc azi cele 113 descrieri; HTML curățat la salvare |
| Emailuri | SDK-ul Resend | Direct din servicii, prin coada `outbox` sau pe loc |

## Reguli de cod

- **Drepturile se verifică în servicii, nu doar în interfață.** Fiecare acțiune trece printr-un serviciu din `@mateka/core` cu forma `(ctx, input)`, unde `ctx = { db, actor, now }`. Serviciul cheamă `requirePermission(ctx, modul, acțiune)` înainte de orice: întoarce colegul sau eroarea `forbidden` (`const allowed = requirePermission(…); if (!allowed.ok) return allowed`). Server actions și rutele din admin sunt doar învelișuri subțiri peste servicii: `serviceContext()` (din `apps/admin/src/lib/session.ts`) recitește colegul din bază la fiecare cerere. Modelul de urmat e modulul Furnizori (`@mateka/core/services/suppliers`, `apps/admin/src/app/(admin)/furnizori`).
- **Ce merge și în browser** stă separat de ce e doar pe server: `@mateka/core/permissions`, `/format`, `/search`, `/forms/<modul>` (schema zod și etichetele formularului) nu importă nimic de pe server; `/services/*`, `/storage`, `/outbox`, `/email`, `/users`, `/audit` sunt doar pentru server.
- **Rezultatul unui serviciu:** `{ ok: true, data }` sau `{ ok: false, error: { code, message, fields? } }`, cu `code` din `forbidden | not_found | invalid | conflict`. `message` e în română, pentru om, și spune ce e de făcut.
- **Drepturile:** `can(user, modul, acțiune)` din `@mateka/core/permissions` (mutat din adminul Payload al site-ului). Modulele: `cereri, clienti, produse, categorii, furnizori, setari`, plus `echipa` doar pentru administrator. Presetările de rol (Vânzări, Depozit și catalog, Doar se uită, Administrator, Altfel) sunt definite o singură dată, tot acolo (`permissionsForRole`). Un modul nou (stoc, flotă) = o intrare în listă, plus o intrare în `apps/admin/src/lib/modules.ts` (meniul și pagina „În lucru”).
- **Istoric:** orice schimbare făcută de un om (preț, ofertă trimisă, unire de clienți, drepturi) scrie un rând în `audit_log`, în aceeași tranzacție. La ștergere, `changes` păstrează ce date avea lucrul șters și ce era legat de el (de exemplu id-urile produselor rămase fără furnizor).
- **Tranzacții:** în `db.transaction(async (tx) => …)`, un eșec (`notFound`, `conflict`…) se întoarce doar **înainte de prima scriere**. După o scriere, orice problemă se **aruncă** (`throw`), ca Postgres să anuleze tot; un `return` după o scriere ar salva jumătate de schimbare.
- **Id-uri și versiuni** din adrese și formulare trec prin `idSchema` / `parseId` din `@mateka/core/services/context` (întreg între 1 și 2.147.483.647). Un id ciudat dă `not_found` sau `invalid`, nu eroare 500 din Postgres.
- **Versiunea e obligatorie** la schimbare și la ștergere (`WHERE id = ? AND version = ?`): fără ea, `invalid`; alta decât cea din bază, `conflict`.
- **Unicitatea o ține baza** (index unic, de exemplu `suppliers.name_key`), nu doar serviciul: verificarea din serviciu dă un mesaj frumos, iar eroarea Postgres 23505 pe acel index se traduce în `conflict` cu mesaj pe câmp. Pe alte indexuri unice generate automat (slug), serviciul reîncearcă.
- **Listele nu se taie pe tăcute:** serviciul întoarce `{ items, total, limit }`, iar ecranul spune „se văd primii N” când `total` e mai mare.
- **Bani:** în baza de date, întregi în bani (`..._bani`), cu TVA. Dimensiuni și volume: `numeric` citit ca număr (cm, m, m³). Formatarea („1.450,00 lei”, „0,600 m³”) doar în `@mateka/core/format`.
- **Căutare fără diacritice:** coloane `search_text` scrise cu `normalizeSearch` (ș/ş, ț/ţ, ă, â, î), plus telefoane doar cu cifre. Nu ne bazăm pe extensii Postgres (`unaccent`, `pg_trgm`).
- **Textul din interfață:** română, cuvinte din depozit. Pe ecran nu apar „status”, „slug”, „draft”, „ID”. Un buton dezactivat spune de ce.
- **Comentariile din cod** sunt în română, ca în restul proiectului.
- **Migrări:** doar prin `drizzle-kit generate`, în `packages/db/migrations`. Pe server rulează explicit (`npm run db:migrate`) înainte de build, niciodată la pornirea aplicației. Schimbările sunt întâi aditive (coloană nouă, apoi folosire, apoi ștergerea celei vechi).

## Fișiere

- Un singur folder de stocare, în afara aplicațiilor: `STORAGE_DIR` (pe server, de exemplu `/var/www/vhosts/matekaprodistribution.ro/storage`). Ambele aplicații îl citesc printr-un singur helper din `@mateka/core/storage`.
- `public/` (pozele produselor) le servește site-ul, printr-o rută proprie.
- `private/` (poze și fișiere de la clienți, contracte) le servește doar adminul, după verificarea drepturilor, cu headerele din `fileResponseHeaders` (`Content-Disposition`, `Content-Security-Policy: sandbox`, `X-Content-Type-Options: nosniff`).
- Nume de fișiere aleatorii; la cereri, tipurile permise și limita de 10 MB sunt `QUOTE_ATTACHMENT_*` din `@mateka/core/forms/requests-math` (le folosește și formularul site-ului). Fișierele se scriu cu drepturi `640`.
- **Pentru cine face încărcarea și servirea fișierelor** (cereri, clienți, catalog):
  - limita de mărime se pune **înainte** ca cererea să fie citită în memorie: `client_max_body_size` în nginx (Plesk, „Additional nginx directives”), `experimental.serverActions.bodySizeLimit` în `next.config.ts` pentru server actions, iar într-o rută proprie se verifică `Content-Length` și se oprește citirea peste 10 MB; `checkUpload` e ultima plasă, nu singura;
  - un fișier se servește doar după `files.id`, niciodată după cale sau nume venite din browser, și doar după `requirePermission` pe lucrul de care e legat (cererea, clientul);
  - fișierul se scrie pe disc înainte de tranzacție; dacă tranzacția cade, serviciul îl șterge (`deleteStoredFile`), ca pe disc să nu rămână fișiere fără rând în `files`.

## Site-ul după o modificare în admin

Adminul cheamă `POST /api/revalidate` pe site, cu un secret HMAC, pe adresa internă: `revalidateSite()` din `@mateka/core/outbox`, după ce tranzacția s-a salvat. Corpul e `{ "paths": [...], "tags": [...] }`, cu headerele `x-mateka-timestamp` și `x-mateka-signature: sha256=<HMAC-SHA256(REVALIDATE_SECRET, "<timestamp>.<corp>")>`; site-ul verifică cu `verifyRevalidateSignature` și refuză cererile mai vechi de 5 minute. Dacă apelul eșuează, salvarea nu eșuează: se scrie în log și în coada `outbox`, de unde se încearcă din nou. Paginile site-ului și datele lor se refac oricum la cel mult 5 minute (`revalidate = 300`), ca plasă de siguranță: anunțul ajunge doar la procesul care l-a primit, iar Passenger poate avea mai multe procese sau le poate reporni.

## Pe server (Plesk, extensia Node.js)

Pașii exacți sunt în `docs/deploy-plesk.md`. Pe scurt:

- Repo-ul se aduce cu Git-ul din Plesk într-un folder din afara `httpdocs`. Build-ul se face pe server, din acțiunile de după deploy: `npm ci` (de la rădăcină), apoi `npm run db:migrate`, apoi build-ul celor două aplicații, apoi repornirea lor.
- Fiecare domeniu are aplicația lui în extensia Node.js: rădăcina `apps/site` sau `apps/admin`, fișierul de pornire `server.cjs` (un server Next mic, pe care îl pornește Passenger).
- Site-ul și subdomeniul `admin.` stau în același abonament Plesk, ca să aibă același utilizator de sistem și să vadă același `STORAGE_DIR`.
- Cookie-urile de login sunt doar pe `admin.` (fără `Domain=.matekaprodistribution.ro`), `Secure` când `BETTER_AUTH_URL` e https.
- Primul administrator se face din SSH, cu `npm run admin:create -- --email … --name …` (scrie linkul de setare a parolei).
- La primul deploy, baza de pe server se umple din copia bazei locale (`pg_dump -Fc` local, `pg_restore --no-owner` pe server), iar `STORAGE_DIR` din folderul local `storage/`, **înainte** de primul build al site-ului.

## Etape

0. **Proba pe Plesk.** Repo-ul restructurat, adminul doar „în lucru”. Dacă cele două aplicații pornesc pe server din același repo, mergem mai departe.
1. **Fundația** (un singur lucrător, în ordine): schema completă (cu loc pentru stoc și flotă), login, `requirePermission`, scheletul adminului și meniul, helperele de stocare și istoric, baza de test, un modul simplu (Furnizori) ca model pentru restul.
2. **Module în paralel**, fiecare lucrător în folderele lui:
   - A. Cereri și oferte (cu semnul „Vrea ajutor cu lista” și ce construiește clientul, plus „a confirmat că vrea doar atât”, din formularul site-ului)
   - B. Clienți, cu unirea dublurilor (deține `linkCustomer`)
   - C. Catalog: produse, categorii, mărci, poze, editorul de descrieri (deține căutarea de produse pentru cereri)
   - D. Datele de pe site și Echipa (conturi, linkuri de setare a parolei)
   - E. Site-ul pe baza nouă (fără Payload)
   - F. Copierea datelor din baza Payload și conversia descrierilor în HTML
3. **Verificare și trecere:** la cherestea 22 de produse, „pavele” găsește 41, „bca” 5, toate cele 284 de adrese vechi răspund 200 (lista de acum; prima numărătoare, pe site-ul vechi, avea 191), regulile de drepturi trec testele. Apoi scoatem Payload.
   - **Făcut:** copierea finală (proba de la urmă nu mai găsea nimic nou); valul 3: Payload scos din repo, site-ul pe `DATABASE_URL` (mai jos). Verificat local pe build-ul de producție: toate cele 284 de adrese vechi ajung la 200, cheresteaua are 22 de dimensiuni, `/admin` și `/api/users` dau 404, `/api/media/file/<nume>` trimite cu 301 la `/poze/<id>`.
   - **Rămâne:** primul deploy pe server, cu baza și fișierele copiate de pe calculatorul local (`docs/deploy-plesk.md`, „Primul deploy”).

## Echipa (lane D): reguli pentru serviciul de conturi

- Fiecare acțiune începe cu `requireAdmin(ctx)` și scrie un rând în `audit_log` (`entity: 'user'`), în aceeași tranzacție.
- Refuză (`conflict`, cu mesaj clar) să oprească, să scoată din administratori sau să șteargă **ultimul administrator activ**, și orice astfel de acțiune a unui administrator **asupra propriului cont**. Verificarea se face în tranzacție, cu rândurile blocate (`FOR UPDATE`), ca doi administratori să nu se scoată unul pe altul în aceeași clipă.
- Oprirea unui cont trece prin `deactivateUser` din `@mateka/core/users`: `active = false`, sesiunile șterse și linkurile de parolă nefolosite anulate, toate odată.
- Rolul și bifele se scriu cu `permissionsForRole` (rolul „admin” ține `isAdmin = true`, celelalte `false`). Câmpurile `isAdmin`, `active`, `role`, `permissions` nu se declară niciodată în `additionalFields` din Better Auth (le-ar putea trimite omul singur).
- Linkul „Trimite-i link să-și pună parola” se face cu `createPasswordLink` (`apps/admin/src/lib/auth.ts`); fără Resend, pe server emailul nu pleacă, deci linkul se arată administratorului pe ecran.

## Reguli pentru lucrători

- Fiecare lucrează doar în folderele primite. Ce e în afara lor se cere coordonatorului.
- Migrările și `package-lock.json` le schimbă doar cel care deține fundația; ceilalți cer.
- Nimeni nu face commit sau push; le face coordonatorul, când cere proprietarul.
- Baza locală veche a Payload (`mateka`) nu se atinge: nici migrări, nici scrieri. Build-urile locale ale site-ului merg cu `DATABASE_URL` spre `mateka_app` (sau spre o copie a ei, pentru teste).
- Testele care ating baza folosesc o bază de test separată, creată și ștearsă de test (`mateka_test_…`, vezi `packages/core/test/global-setup.ts`). Toate testele adminului nou: `npm run test:admin`.

## Etapa 2: cine ce deține

Patru lucrători în paralel, în aceeași copie a repo-ului. Fiecare scrie doar în folderele lui; restul îl citește. Migrările, dependențele (`package.json`, `package-lock.json`), `apps/admin/next.config.ts`, `packages/core/package.json` și fișierele altui lucrător le schimbă doar coordonatorul, la cerere.

| Lucrător | Scrie în | Port, build, bază |
|---|---|---|
| B. Clienți | `packages/core/src/services/customers*.ts`, `src/forms/customers*.ts`, `test/customers*`; `apps/admin/src/app/(admin)/clienti/**`, `apps/admin/src/app/fisiere/**`, `apps/admin/test/clienti*` | 3031, `.next-clienti`, `mateka_lane_clienti` |
| C. Catalog | `packages/core/src/services/{products,categories,brands,images,history}*.ts`, `src/forms/{products,categories,brands}*.ts`, testele lor; `apps/admin/src/app/(admin)/{produse,categorii}/**`, `apps/admin/src/app/poze/**`, `apps/admin/src/components/{editor,history}/**`, `apps/admin/test/{produse,categorii}*` | 3032, `.next-catalog`, `mateka_lane_catalog` |
| D. Echipa și date de pe site | `packages/core/src/services/{team,settings,account}*.ts`, `src/forms/{team,settings,account}*.ts`, testele lor, `packages/core/src/users.ts`; `apps/admin/src/app/(admin)/{echipa,date-site,contul-meu}/**`, `apps/admin/test/{echipa,date-site,contul-meu}*` | 3033, `.next-echipa`, `mateka_lane_echipa` |
| F. Copierea din Payload | `apps/site/src/seed/copy/**`, `apps/site/src/seed/copy-to-new-db.ts`, scriptul din `apps/site/package.json`, `docs/admin-nou/copiere.md` | fără server; `mateka_copy_test` |

Contracte între ei (semnătura nu se schimbă fără coordonator):

- `linkCustomer(tx, contact, opts)` în `@mateka/core/services/customers-link` (B): leagă o cerere de client după regulile de azi; rulează în tranzacția celui care cheamă; fără verificare de drepturi (o face serviciul cererii). Întoarce `{ customerId: number | null, review }`: fără telefon valid și fără email nu se creează client, cererea rămâne „de verificat”. Cererile trimit mereu `opts.origin` (`site` sau `telefon`). Ia blocaje pe telefon/email (două cereri simultane cu același număr nou fac un singur client), adaugă la client telefonul sau emailul nou și îi crește versiunea. `searchCustomers(ctx, query)` merge cu „Vede” la clienți sau „Modifică” la cereri. La unire, cererile mutate primesc versiune nouă și rând în istoric. **Ordinea blocajelor:** `linkCustomer` se cheamă înainte de orice blocaj pe o cerere (unirea blochează întâi clienții, apoi cererile; invers ar da deadlock), cu izolare READ COMMITTED; erorile Postgres 40P01 și 23503 devin `conflict` sau se reîncearcă o dată. Cererile fără client (`customerId: null`) le arată modulul Cereri la „De verificat”, nu Clienți.
- `searchProductsForPicker(ctx, query, opts)` în `@mateka/core/services/products-picker` (C): căutarea de produse pentru rândurile unei cereri.
- `/fisiere/[id]` (B) servește fișierele private, după dreptul pe ce le deține (client → `clienti`, cerere → `cereri`). `/poze/[id]` (C) servește pozele publice în admin.
- `HistoryList` din `apps/admin/src/components/history` și `@mateka/core/services/history` (C): „Cine ce a schimbat”, refolosit de toate modulele. Istoricul pentru `site_settings` cere „Vede” la Date de pe site, iar pentru conturi doar administratorul: acolo apar adresele care primesc cererile și drepturile.
- Site-ul citește datele de pe site fără câmpurile interne (adresele care primesc cererile, confirmarea pentru client).
- **Prețurile pe site (E).** Contează `saleMode` al produsului, ales în admin la fiecare produs (și la cherestea): doar la `price` se arată `priceBani` cu `priceUnit`. La „Cere ofertă” `priceBani` e un preț intern, pentru oferte: nu apare în pagină, în JSON-LD sau în datele trimise browserului. Regula veche din `product-labels.ts` (cherestea = fără preț) a dispărut, cu tot cu fișierul. `on_order` fără zile se arată „La comandă”.
- **Categoria `cherestea`.** Site-ul o recunoaște după slug (căutarea pe dimensiuni). Adminul nu lasă slug-ul ei să se schimbe și nu o lasă ștearsă.
- **Pozele:** `alt` gol înseamnă „folosește titlul” (site-ul pune `alt || title`).
- `sanitizeProductHtml` din `@mateka/core/html` (coordonator): orice HTML de descriere trece pe aici.

Fiecare își pornește adminul cu `NEXT_DIST_DIR`, `DATABASE_URL`, `BETTER_AUTH_URL` și `STORAGE_DIR` proprii, pe baza lui (creată și migrată de el, ștearsă la final). Nimeni nu rulează `next build` și nu folosește panoul de browser comun: verificarea vizuală o face coordonatorul.

## Etapa 2, valul 2: Cereri (A) și site-ul pe baza nouă (E)

Valul 1 (B, C, D, F) e gata. Aceleași reguli ca mai sus: fiecare scrie doar în folderele lui.

| Lucrător | Scrie în | Port, build, bază |
|---|---|---|
| A. Cereri și oferte | `packages/core/src/forms/requests*.ts`, `src/services/requests*.ts`, testele lor (`packages/core/test/requests*`); în `packages/core/src/outbox.ts` doar livrarea din coadă; `packages/core/src/services/home.ts`; `apps/admin/src/app/(admin)/cereri/**`, `apps/admin/scripts/outbox-drain.ts`, `apps/admin/test/cereri*` | 3034, `.next-cereri`, `mateka_lane_cereri` |
| E. Site-ul pe baza nouă | `apps/site/**`, fără fișierele Payload de mai jos; `packages/core/src/site/**` (citirile publice) și testele lor (`packages/core/test/site*`) | 3035, `.next-lane-site`, `mateka_lane_site` (copie a `mateka_app`, deci cu datele copiate din Payload) |

*(Istoric, până la valul 3.)* **Payload a rămas instalat până după copierea finală**, pentru că `copy:new-db` rula prin `payload run`. „Site-ul fără Payload” însemna: paginile publice, formularul, sitemap-ul și `lib`-urile lor nu mai importă nimic din Payload. E nu schimbă `src/payload.config.ts`, `src/payload-types.ts`, `src/collections/**`, `src/globals/**`, `src/fields/**`, `src/hooks/**`, `src/endpoints/**`, `src/access/**`, `src/components/admin/**`, `src/app/(payload)/**`, `src/migrations/**`, `src/seed/**`. Un fișier din `src/lib` importat de ele își păstrează exporturile; codul nou intră în fișiere noi. Scoaterea Payload e un pas separat, după val.

Contracte (semnătura nu se schimbă fără coordonator):

- **Baza în site** *(istoric)*: în valul 2, site-ul citea baza nouă din `NEW_DATABASE_URL`, pentru că `DATABASE_URL` era încă baza Payload. În valul 3 variabila a devenit `DATABASE_URL`, iar `apps/site/src/lib/new-db.ts` cheamă `getDb()` din `@mateka/db`, ca adminul.
- **Calculele cererii au un singur loc: `@mateka/core/forms/requests` (A)**, fără importuri de server, ca să meargă și în browser. Acolo stau volumul rândului (cu `pieceVolumeM3` din `forms/products`), eticheta rândului de cherestea, valoarea pe rând, transportul și totalul ofertei, mutate din fostele `quote-offer.ts` și `lumber.ts` ale site-ului. Nimeni nu le scrie a doua oară: în browser se iau din `@mateka/core/forms/requests-math` (fără zod), iar `apps/site/src/lib/lumber.ts` a rămas doar cu afișarea (etichete, secțiunea, volumul scris).
- **Cererea de pe site: o scrie A, o cheamă E.** Funcția e `submitSiteQuote(db, input, options?)` din `@mateka/core/services/requests-site`. E intrare publică: nu are coleg, deci nici `requirePermission`. Forma intrării:

  ```ts
  type SiteQuoteInput = {
    name: string; phone: string; email: string | null
    delivery: DeliveryMode; address: string | null; message: string | null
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
  // Promise<Result<{ requestId: number; summary: string; outboxIds: number[] }>>
  ```

  **Serviciul face:**
  - validează tot și dă mesajele „Mai lipsește: …” de azi;
  - aplică limitele pe IP (`QUOTE_LIMITS`, numărate în `quote_requests` după `ipHash`);
  - refuză rândurile cu produse care nu se văd pe site și le recalculează din bază;
  - cheamă `linkCustomer(tx, …, { origin: 'site' })` primul în tranzacție;
  - scrie fișierul (privat) înainte de tranzacție și îl șterge dacă tranzacția cade;
  - pune `needsHelp`, `projectNote` și `smallOrderConfirmed` în coloanele lor, nu în mesaj;
  - pune în `outbox`, în aceeași tranzacție, anunțul pentru depozit (cu poza și cu linkul `ADMIN_URL/cereri/<id>`) și confirmarea pentru client, în limitele de azi.

  **Prețurile din rânduri:**
  - Rândurile pornesc **fără preț**, și de pe site, și de la telefon.
  - În oferta din admin, lângă fiecare rând, apare prețul de acum din catalog (la „Cere ofertă” e cel intern), ca sugestie. Un buton îl pune pe rând, pe unul sau pe toate.
  - Așa, orice preț dintr-o ofertă trimisă l-a pus un om, iar oferta nu poate pleca cu prețuri pe care nu le-a văzut nimeni.
  - Prețul intern nu apare nicăieri unde îl vede clientul: nici în `summary`, nici în confirmare, nici în răspunsul formularului.

  **Site-ul face:**
  - citește formularul și câmpul-capcană;
  - citește IP-ul și îi face amprenta (HMAC cu `QUOTE_IP_SECRET`, o cheie doar a site-ului);
  - cheamă serviciul, apoi `after(() => deliverOutbox(db, { ids: outboxIds }))`.
- **Coada `outbox`, partea de livrare (A):**
  - `deliverOutbox(db, { ids?, limit? })` ia lucrările scadente fără să le ia de două ori (`FOR UPDATE SKIP LOCKED` sau un împrumut pe `nextAttemptAt`).
  - Le trimite și pune `doneAt`. La eșec crește `attempts` și amână încercarea următoare.
  - Fără `RESEND_API_KEY`, emailul nu se socotește trimis.
  - Același cod îl rulează `npm run outbox:drain` dintr-o sarcină programată în Plesk, la 5 minute. Ea prinde ce n-a plecat pe loc.
- **Oferta trimisă din admin (A):**
  - Pe email pleacă direct, nu prin coadă, ca omul să vadă pe loc dacă a mers.
  - `offerSentAt` și rândul din `quote_offer_sends` se scriu doar când `sendEmail` întoarce `sent: true`.
  - Pe WhatsApp se deschide `wa.me` cu textul ofertei. Trimiterea se scrie când omul apasă „Am trimis”.
- **Adresele din admin:** o cerere se deschide la `/cereri/[id]`. Clienți are deja linkuri acolo.
- **Pozele de pe site (E):**
  - Pozele publice le servește o rută a site-ului, după `files.id`, prin `@mateka/core/storage`.
  - Adresele vechi `/api/media/file/<nume>` sunt o rută care caută fișierul după numele vechi, nu o regulă din `redirects()`. Ruta merge și pentru variantele cu mărime (cât timp a existat Payload, avea întâietate față de `/api/[...slug]` al lui).
- **Anunțul de la admin (E):** `POST /api/revalidate` pe site verifică cu `verifyRevalidateSignature` (`REVALIDATE_SECRET`) și reface căile și etichetele primite. Serviciile catalogului trimit deja `tags: ['catalog']`.

## Etapa 3, valul 3: Payload scos

Un singur lucrător. Copierea finală era făcută, iar ambele baze locale erau salvate în `backup/`.

- **Scos din `apps/site`:** configurația și tipurile Payload, colecțiile, globalele, câmpurile, hook-urile, endpoint-urile, `src/access/`, `src/components/admin/`, `src/app/(payload)/`, migrările Payload, `src/seed/` (inclusiv copierea), `lib`-urile folosite doar de ele (`slugify`, `email-html`, `customers`, `product-labels`, `quote-emails`, `quote-offer`, `revalidate`, `attachments`), testul e2e al adminului vechi și helperele lui. Totul e în istoricul git, la `17281ff`.
- **O singură variabilă pentru bază:** site-ul citește `DATABASE_URL`, prin `getDb()` din `@mateka/db` (`apps/site/src/lib/new-db.ts`). `NEW_DATABASE_URL` și `PAYLOAD_SECRET` nu mai există. `siteDb()` refuză o adresă spre baza veche `mateka` (un `apps/site/.env` rămas de dinainte), cu un mesaj care spune ce e de schimbat.
- **Dependențe:** scoase `payload`, `@payloadcms/*`, `graphql`, `dotenv`, `drizzle-orm` (site-ul nu-l importă direct) și `@testing-library/react`. `jose` a intrat la admin: Better Auth îl cere ca peer, iar cu `legacy-peer-deps=true` (`.npmrc`) nu se instalează singur; până acum îl aducea Payload, în altă versiune. Adminul își declară și ce importă direct: `drizzle-orm` (dependență) și `sharp` (doar pentru teste), la aceleași versiuni ca în `@mateka/core`. `engines.node`: `^22.13.0 || >=24.0.0`, după dependențe.
- **Build-ul site-ului** nu mai are nevoie de `--max-old-space-size=4096` și nici de `build:local` / `start:local`: `npm run build` și `npm start`, de la rădăcină sau din `apps/site`.
- `packages/db/drizzle.config.ts` refuză în continuare o bază numită `mateka` (și scrisă „/mateka/” sau codată) și scrie pe ecran ținta (`gazdă:port/bază`, fără utilizator și parolă) înainte de orice.
- Ce a rămas, intenționat: rutele `/api/media/file/<nume>` (linkurile vechi la poze), tabelele `legacy_copy_*` și coloanele `legacy*` din `files` (registrul copierii), folderele locale `apps/site/media` și `apps/site/uploads` (date vechi, în `.gitignore`), notele „copiat din Payload” din cod și din documentație.

## Etapa 4, valul 4: oferta cu reducere și PDF, stoc, mașini, datele firmei

Fundația (coordonatorul): migrările `0008_stoc-masini-reducere-firma` și `0009_drepturi-stoc-masini`, tabelele din `packages/db/src/schema/{stock,fleet}.ts`, coloanele noi (`quote_request_items.list_unit_price_bani`, `site_settings.company_*`), modulele `stoc` și `flota` (drepturi, presetări, istoric, meniu), `pdfkit` în `@mateka/core` și fonturile Barlow (OFL) în `packages/core/assets/fonts`. Aceleași reguli ca în valurile de dinainte: fiecare scrie doar în folderele lui.

| Lucrător | Scrie în | Port, build, bază |
|---|---|---|
| O. Oferta: reducere și PDF | `packages/core/src/{forms,services}/requests*.ts`, `packages/core/src/pdf/**`, testele lor; `apps/admin/src/app/(admin)/cereri/**`, `apps/admin/test/cereri*` | 3041, `.next-oferta`, `mateka_lane_oferta` |
| S. Stoc | `packages/core/src/{forms,services}/stock*.ts`, testele lor; în `packages/core/src/services/products.ts` doar regulile pentru produsele și lungimile cu mișcări, iar în `products-shared.ts`, `products-picker.ts` și `site/catalog.ts` ascunderea lungimilor scoase; `apps/admin/src/app/(admin)/stoc/**`, `apps/admin/test/stoc*` | 3042, `.next-stoc`, `mateka_lane_stoc` |
| M. Mașini | `packages/core/src/{forms,services}/fleet*.ts`, testele lor; `apps/admin/src/app/(admin)/masini/**`, `apps/admin/test/masini*` | 3043, `.next-masini`, `mateka_lane_masini` |
| L. Datele firmei și paginile legale | `packages/core/src/{forms,services}/settings*.ts`, `packages/core/src/site/settings.ts`, testele lor; `apps/admin/src/app/(admin)/date-site/**`, `apps/admin/test/date-site*`; în `apps/site`: subsolul, pagina de contact, paginile legale noi, sitemap-ul și textul acordului din formularul de cerere | 3044 (admin) și 3045 (site), `.next-firma`, `mateka_lane_firma` |

Contracte:

- **Prețul standard (reducerea) îl scrie un om.** `list_unit_price_bani` e pe aceeași bază ca `unit_price_bani` (m³, bucată sau unitatea produsului) și nu se completează niciodată singur din catalog: prețul de catalog al unui produs „Cere ofertă” e intern și nu apare pe nicio ofertă. Valoarea la prețul standard se calculează cu aceeași funcție ca valoarea rândului. Transportul nu are reducere.
- **PDF-ul ofertei** (`@mateka/core/pdf/offer`) se face din instantaneul trimiterii (`quote_offer_sends.content`), cu firma (`content.company`, inclusiv capitalul social) și clientul (`content.client`) din el; trimiterile vechi, fără reducere, firmă sau client, se văd la fel ca înainte. Aceeași ofertă dă exact aceiași octeți în aceeași zi (data din PDF e ziua din București, fără nimic aleator), ca reîncercarea emailului cu aceeași cheie de idempotență să trimită același atașament. Cheia nu ține cont de firmă și de client, ca o reîncercare să nu trimită de două ori. **Limita:** o reîncercare după miezul nopții sau după ce s-au schimbat datele firmei sau ale clientului dă alt PDF cu aceeași cheie; Resend răspunde 409, iar colegul vede `EMAIL_SENT_EARLIER` (întreabă clientul, trimite pe WhatsApp sau a doua zi). Cheia expiră după 24 de ore.
- **Fontul PDF-ului** (Barlow, OFL) stă în `packages/core/assets/fonts`; `pdf/fonts.ts` îl găsește după numele pachetului, pornind de la `process.cwd()` (`server.cjs` pornește din `apps/admin`). `pdfkit` e în `serverExternalPackages` la admin.
- **Acasă („De făcut azi”)** o leagă coordonatorul: S exportă `stockTodo(ctx)` din `@mateka/core/services/stock-home`, M exportă `fleetTodo(ctx)` din `@mateka/core/services/fleet-home`. Fiecare întoarce `null` când colegul nu are „Vede” la modul.
- **Stocul v1 nu atinge site-ul**: disponibilitatea de pe site rămâne cea aleasă la produs, iar o cerere „A cumpărat” nu scade singură din stoc.
- **Ziua de azi** pentru termene (acte, valabilitate) e ziua din București, nu din UTC.
- **Stocul, la trimiterea unui formular:** fiecare formular trimite un număr (`submission_id`, migrarea `0010`); o reîncercare cu același număr nu mai scrie nimic. Inventarul trimite și cât arăta ecranul; dacă stocul s-a schimbat între timp, nu scrie nimic și spune ce scrie acum. O mișcare de dinaintea unui inventar nu se mai anulează: se numără din nou.
- **Ștergerea datelor vechi** (`@mateka/core/retention`, `npm run retention:cleanup`, zilnic din Plesk; vezi `docs/deploy-plesk.md`): clientul și cererile lui la 3 ani după ultima activitate (cerere, ofertă trimisă, pas schimbat, notiță, fișier), cererile fără client la fel; clienții cu fișiere (contracte, facturi) nu se șterg singuri; amprenta IP după 30 de zile; coada de emailuri și istoricul lucrurilor șterse de mână după 30 de zile. Fără coleg și fără drepturi (e o sarcină a sistemului); scrie doar numere.
- **Capitalul social** (`site_settings.company_share_capital`, migrarea `0011`) apare pe site și pe ofertă doar dacă e completat.

**Făcut (30 noiembrie 2026):** cele patru părți, revizuite de Fable, cu reparațiile aplicate și verificate în browser pe `127.0.0.1` (intrare, ieșire dintr-o cerere, inventar, anulare, stoc minim și alerta de pe Acasă, o mașină cu ITP și alerta ei, reducerea pe ofertă, PDF-ul, previzualizarea emailului și a textului de WhatsApp, datele firmei în admin și pe site, pagina de confidențialitate). Textele legale sunt ciorne pentru proprietar.
