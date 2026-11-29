# Mateka Pro Distribution · site

Site-ul depozitului de cherestea și materiale de construcții din Tulcea: catalog, lista de cherestea cu calcul de m³ și cereri de ofertă. Next.js 16 + Payload CMS 3 + Postgres.

## Cerințe

- Node.js `^22.23.5`, `^24.22.3` sau `>=26.13.1` (cerința Payload 3.94)
- Docker (pentru Postgres local)

## Pornire locală

Site-ul e în `apps/site` dintr-un repo cu npm workspaces (vezi `README.md` de la rădăcină). `npm install` se rulează doar din rădăcină; comenzile de mai jos, din `apps/site` (sau din rădăcină cu `-w @mateka/site`).

```bash
cp .env.example .env          # apoi completează PAYLOAD_SECRET
npm install                   # din rădăcina repo-ului
npm run db:up                 # Postgres 17 pe portul 5433
npm run seed                  # categorii, branduri, cherestea, date de contact
npm run import:old-site       # celelalte 113 produse + imagini de pe site-ul vechi (câteva minute)
npm run dev                   # http://localhost:3000  ·  admin: /admin
```

Importul citește API-ul public al site-ului vechi. Se poate rula din nou: produsele care există deja se sar, ca să nu se piardă ce s-a schimbat în admin (`IMPORT_UPDATE=1` le rescrie, fără preț și mod de vânzare), iar imaginile nu se dublează. Pentru test: `IMPORT_DRY_RUN=1` (doar listează titlurile) sau `IMPORT_ONLY=slug-1,slug-2`.

## Pagini

| URL | Ce e |
|---|---|
| `/` | Prima pagină |
| `/catalog` | Căutarea în tot catalogul (`?q=…`) și categoriile; antetul site-ului caută tot aici |
| `/catalog/<categorie>`, `/catalog/<părinte>/<copil>` | Categoriile, cu căutare, subcategorii și filtre; aceleași adrese ca pe site-ul vechi. La cherestea: căutare după tip, grosime, lățime, lungime |
| `/produs/<slug>` | Pagina de produs; slug-urile vechi rămân, cele 53 de cherestea vechi redirecționează spre cele 22 noi (`legacySlugs`) |
| `/oferta` | Cererea de ofertă: cherestea pe dimensiuni + produse adăugate din catalog + poză cu lista |
| `/contact`, `/sitemap.xml`, `/robots.txt` | |

La prima intrare în `/admin` îți creezi contul. Primul cont e administrator; pe ceilalți îi adaugi tu (vezi „Utilizatori și drepturi”).

## Ce e unde

| Cale | Ce face |
|---|---|
| `src/collections/` | Produse, categorii, branduri, furnizori, cereri de ofertă, atașamente, imagini, utilizatori |
| `src/globals/SiteSettings.ts` | Telefoane, adresă, program, termene: editabile din admin, câmpurile goale nu apar pe site |
| `src/app/(frontend)/` | Site-ul public (Tailwind + shadcn, direcția vizuală „Atelier”) |
| `src/app/(frontend)/oferta/` | Cererea de ofertă: formularul și server action-ul subțire peste `submitSiteQuote` (`@mateka/core/services/requests-site`), care verifică, recalculează din bază și salvează cererea în baza nouă |
| `src/lib/new-db.ts`, `src/lib/catalog.ts`, `src/lib/site.ts` | Citirile din baza nouă (`NEW_DATABASE_URL`, `@mateka/core/site/*`), în cache-ul Next cu etichetele `catalog` și `site-settings` |
| `src/app/poze/[id]`, `src/app/api/media/file/[name]` | Pozele publice după `files.id` (din `STORAGE_DIR`) și adresele vechi din Payload, care trimit (301) la ele |
| `src/app/api/revalidate` | Anunțul semnat al adminului după o schimbare (`REVALIDATE_SECRET`) |
| `src/lib/quote-list.ts` | Produsele adăugate în cerere, ținute în browser (doar id + cantitate contează; serverul caută restul) |
| `src/seed/import-old-site.ts` | Importul de pe site-ul vechi |
| `src/lib/lumber.ts` | Tipuri de cherestea, formatare (2,5 × 15 cm, 0,300 m³), calcul volum |
| `src/lib/quote-offer.ts` | Oferta: valoarea pe rând, totalul, ce lipsește, textul pentru email și WhatsApp |
| `src/hooks/computeQuoteRequest.ts` | La salvarea unei cereri: completează rândurile adăugate de mână și recalculează volumele și totalurile |
| `src/endpoints/quoteOffer.ts`, `src/components/admin/QuoteOfferPanel.tsx` | Panoul „Trimite oferta” din admin și endpoint-ul lui |
| `src/lib/email-html.ts` | Piesele de HTML comune tuturor emailurilor |
| `src/components/catalog/`, `src/lib/catalog-items.ts`, `src/lib/catalog-mapping.ts`, `src/lib/search.ts`, `src/lib/catalog-filters.ts` | Listările: cardurile, căutarea (fără diacritice, cu dimensiuni și plurale), filtrele care apar singure din date |
| `src/lib/analytics.ts`, `src/lib/consent.ts`, `src/components/site/Analytics.tsx`, `CookieBanner.tsx` | Statisticile și acordul pentru cookie-uri |
| `src/lib/structured-data.ts` | Datele structurate pentru Google (firma, breadcrumbs, produsele cu preț) |
| `src/components/admin/` | Adminul: navigarea cu iconițe, cifrele de pe panou, logo-ul, panoul de ofertă, rezumatele clientului |
| `src/collections/Customers.ts`, `src/lib/customers.ts`, `src/hooks/linkQuoteCustomer.ts` | Clienții și recunoașterea lor din cereri |
| `src/access/permissions.ts`, `src/access/index.ts`, `src/collections/Users.ts` | Cine ce poate face în admin: modulele, verificarea `can()` și legătura cu Payload |
| `src/seed/` | Datele preluate de pe site-ul vechi |

## Emailuri

La fiecare cerere de ofertă nouă pleacă două emailuri, după ce clientul a primit deja răspunsul pe site:

- **către depozit:** datele clientului, lista cu m³, poza atașată și link spre cerere în admin. Adresele se setează în admin, la *Setări site → Notificări* (dacă lista e goală, se folosește emailul de contact). Un „Reply” ajunge la client, dacă și-a lăsat emailul.
- **către client** (doar dacă și-a lăsat emailul): confirmarea, cu ce a cerut și când îl sunați. Se poate opri din aceeași pagină de setări.

Emailurile pleacă prin [Resend](https://resend.com). Pentru producție:

1. Cont Resend și domeniul `matekaprodistribution.ro` verificat (Resend dă câteva înregistrări DNS de adăugat).
2. În `.env`: `RESEND_API_KEY`, iar opțional `EMAIL_FROM_ADDRESS` și `EMAIL_FROM_NAME` (implicit `cereri@matekaprodistribution.ro`, „Mateka Pro Distribution”). Adresa „de la” nu trebuie să fie o căsuță reală.

Emailurile cererilor de pe site se pun în coada `outbox`, în aceeași tranzacție cu cererea, și pleacă imediat după răspuns (`deliverOutbox`); ce nu pleacă atunci reîncearcă `npm run outbox:drain`. Fără cheie (local), emailurile nu pleacă și rămân în coadă. Șabloanele sunt în `@mateka/core/services/requests-emails`.

Planul gratuit Resend are 100 de emailuri pe zi (fiecare destinatar se numără separat, ziua e în UTC). Dacă depozitul primește mai multe cereri, e nevoie de un plan plătit.

## Oferte din admin

Oferta se face direct pe cererea din admin:

1. Pune prețul pe fiecare rând (cu TVA). La cherestea, alegi dacă e pe m³ sau pe bucată. Produsele cu preț în catalog vin deja cu el, dar se poate schimba. La livrare, completează și transportul (0 dacă e gratuit).
2. Salvează. Valoarea pe rând și totalul se calculează singure, din volumele rotunjite, ca să le poată reface și clientul.
3. Din panoul „Trimite oferta”, mai jos pe pagină:
   - „Vezi oferta” arată emailul exact cum îl primește clientul.
   - „Trimite pe email” îl trimite. Un „Reply” de la client ajunge la emailul de contact din setări.
   - „Deschide în WhatsApp” deschide chatul clientului cu textul gata scris.

După trimitere, cererea trece singură pe „Ofertă trimisă”, cu data, canalul și data până la care e valabilă oferta.

La cererile care au doar poză, adaugi rândurile de mână: tip, produs, lungime, bucăți și preț. Descrierea și dimensiunile se completează la salvare, din produs.

Panoul lucrează doar cu ce e salvat: cu modificări nesalvate, butoanele sunt oprite. O a doua trimitere pe email în 10 minute cere confirmare. Fără `RESEND_API_KEY`, local, emailul doar se scrie în consolă. În producție, fără cheie, trimiterea pe email e refuzată, ca să nu apară ca trimisă o ofertă care n-a plecat. Transportul intră în total doar la livrare.

Ca un „Reply” la ofertă să ajungă la cineva, completează emailul de contact în *Setări site*.

**La staging:**

1. Trimite o ofertă reală pe o adresă de test și verifică emailul primit.
2. Pune temporar o cheie Resend greșită, trimite încă o ofertă și verifică că cererea nu trece pe „Ofertă trimisă”.

## Clienți

Fiecare cerere de ofertă se leagă singură de un client (*Vânzări → Clienți*), ca să vezi dacă omul a mai cerut și ce:

| Ce se potrivește | Ce se întâmplă |
|---|---|
| Telefonul (oricum ar fi scris: 0722…, +40 722…) | aceeași persoană: cererea se leagă de client, iar un email nou se adaugă la el |
| Doar emailul | se leagă, dar cererea apare „de verificat” (adresele se împart în familie sau la birou) |
| Telefonul la un client, emailul la altul | se leagă de cel cu telefonul, „de verificat” |
| Nimic | client nou, creat din cerere |

IP-ul și numele nu se folosesc: pe rețelele mobile mulți oameni au același IP, iar numele au greșeli și omonime. Legătura se poate schimba din câmpul „Client” al cererii; când o schimbi de mână, marcajul dispare.

Pagina clientului are tab-urile Detalii (tip, firmă, CUI, telefoane, emailuri, adresă, etichete) · Cereri · Note (cu autor și dată, completate singure) · Fișiere. Fișierele sunt private, în `uploads/customer-files`. În dreapta stă rezumatul: câte cereri, prima și ultima, oferte trimise, câștigate și valoarea lor. Pe cerere apare „A 3-a cerere din 5”, cu link spre client.

Numerele (cereri, ultima cerere, a câta cerere) se calculează la citire, nu se țin în câmpuri care s-ar strica la ștergeri sau mutări.

Cererile fără client (de dinainte sau dintr-un import) se leagă cu:

```bash
npm run customers:link
```

**Clienții dublați** se unesc din pagina clientului păstrat („Client dublat?” în dreapta). Panoul arată clienții cu același nume și caută după nume, telefon sau email. La unire, totul se face într-o singură tranzacție:

- cererile, telefoanele, emailurile, etichetele, notele și fișierele dublurii trec la clientul păstrat;
- firma, CUI-ul și adresa se completează unde lipsesc;
- se adaugă o notă despre unire;
- dublura se șterge.

Urmează, separat: cât timp se păstrează datele (întrebare pentru proprietar). Un client șters se recreează la următoarea salvare a unei cereri a lui, dacă cererea mai există.

## Utilizatori și drepturi

Conturile se fac din *Administrare → Utilizatori*, doar de un administrator. Pe fiecare cont bifezi, pe fiecare modul, ce poate face omul: **Vede**, **Adaugă**, **Modifică**, **Șterge**.

| Modul | Ce cuprinde |
|---|---|
| Cereri de ofertă | Cererile și fișierele trimise de clienți. „Modifică” înseamnă și trimiterea ofertei. |
| Clienți | Clienții, notele și fișierele lor. Unirea a doi clienți dublați cere „Modifică” și „Șterge”. |
| Produse | Produsele și pozele lor |
| Categorii și mărci | |
| Furnizori | |
| Setări site | Doar „Vede” și „Modifică”: telefoane, program, adresa, cine primește cererile pe email |

- **Fără „Vede”, modulul nu există pentru om:** nu apare în meniu, iar adresa lui dă 404. Cifrele de pe panou și numărul cererilor noi le vede doar cine vede cererile. Rezumatul clientului îl vede doar cine vede și cererile.
- **Administrator** (bifa din dreapta): poate tot, inclusiv conturile celorlalți. Primul cont creat e administrator. Nu poți scoate, dezactiva sau șterge ultimul administrator activ și nici nu-ți poți șterge propriul cont.
- **Cont activ:** debifează-l când cineva pleacă. Nu mai poate intra, nici cu o sesiune deja deschisă, dar notele scrise de el rămân cu numele lui.
- **Fiecare își schimbă singur** numele, emailul și parola, din „Contul meu”. Drepturile și le vede, dar nu și le poate schimba.
- **Schimbările de drepturi se aplică imediat,** fără delogare.
- **Site-ul public nu e afectat:** pozele produselor rămân publice, iar cererile de pe site se salvează ca înainte.

Logica stă în `src/access/permissions.ts`, fără nimic legat de Payload, ca să rămână la fel și cu alt backend. Un modul nou (stoc, flotă) înseamnă o intrare în `MODULES`, regulile pe colecția lui și o migrare.

Limite de știut: cine vede cererile dar nu și clienții vede la cerere doar numărul clientului, nu fișa lui. La fel, cine lucrează la produse fără „Vede” la furnizori vede furnizorul produsului doar ca număr.

## Pagini de eroare și iconițe

- **Adresele inexistente:** primesc pagina 404 a site-ului, cu căutare, categorii și telefon, și se raportează în statistici ca `page_not_found` (așa se văd linkurile stricate). Asta include și adresele care nu se potrivesc cu nicio rută, prin `src/app/(frontend)/[...rest]`.
- **Erorile de server:** arată „Ceva n-a mers”, cu „Încearcă din nou”, și se raportează ca `page_error`.
- **Iconițe:** favicon-ul (`public/favicon.svg`) e o pânză de fierăstrău, ca în logo, și îl folosește și adminul. `/apple-touch-icon.png` se desenează din același fișier.

## Statistici (GA4 + Microsoft Clarity)

Scripturile se încarcă doar dacă au ID în `.env` (`NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_CLARITY_ID`) și doar după ce vizitatorul apasă „Accept” în bannerul de cookie-uri. „Refuz” e la fel de vizibil, iar alegerea se schimbă din „Setări cookie-uri”, jos în pagină. GA4 pornește cu reclamele refuzate (Consent Mode v2).

Evenimentele trimise, ca să se vadă ce caută și ce vor oamenii:

| Eveniment | Când | Parametri |
|---|---|---|
| `search` | o căutare în catalog (după o pauză în scris) | `search_term`, `results_count` (0 = n-a găsit nimic), `search_scope` |
| `catalog_filter`, `lumber_filter` | un filtru bifat | `filter`, `value` |
| `add_to_quote` | un produs pus în cerere din listare | `item_id`, `item_name`, `item_category`, `source` |
| `generate_lead` | cererea de ofertă trimisă | `form`, `summary` |
| `quote_error` | formularul a refuzat cererea | `message` |
| `contact_click` | clic pe telefon sau WhatsApp, oriunde pe site | `method`, `page` |

În GA4, după lansare:

1. Marchează `generate_lead` și `contact_click` ca „key events”.
2. Înregistrează ca dimensiuni personalizate (Admin → Custom definitions): `search_term`, `search_scope`, `item_name`, `method`, `source`. Înregistrează `results_count` ca metrică personalizată.

În Clarity, aceleași evenimente filtrează înregistrările (de exemplu: sesiunile cu o căutare fără rezultate).

Banner-ul trebuie să trimită spre politica de cookie-uri când există pagina (e pe lista dinaintea lansării).

ID-urile `NEXT_PUBLIC_*` intră în cod la build: pe Plesk trebuie puse în variabilele de mediu înainte de `npm run build`, nu doar înainte de pornire. Formularul de ofertă e mascat în Clarity (`data-clarity-mask`), ca înregistrările să nu arate numele, telefonul sau adresa clientului.

## SEO

- **Date structurate:**
  - firma (HardwareStore: adresă, telefoane) pe prima pagină și pe Contact;
  - breadcrumbs pe catalog și produse;
  - Product cu ofertă doar la produsele cu preț afișat, ca Google să nu raporteze erori pentru cele „la cerere”.
- **Imagini la share:** fiecare categorie și produs are imaginea lui, iar restul paginilor au poza depozitului.
- **`robots.txt`:** blochează `/admin` și `/api`, dar lasă `/api/media/file/` (adresele vechi ale pozelor, care trimit la `/poze/<id>`).
- **Căutările (`?q=`):** au canonical spre pagina fără parametri.
- **La lansare:** verifică domeniul în Google Search Console, trimite `/sitemap.xml` și verifică paginile cu Rich Results Test.

## Limite anti-spam

Ca formularul de ofertă să nu poată fi folosit pentru spam (`QUOTE_LIMITS` din `@mateka/core/forms/requests`, aplicate de serviciul cererilor):

- **Pe IP:** cel mult 10 cereri pe oră și 20 pe zi. Peste, formularul arată o eroare și nu salvează nimic.
- **Confirmarea către client:** cel mult 2 pe zi la aceeași adresă, 10 pe oră și 30 pe zi în total. Peste, cererea se salvează și depozitul e anunțat; doar confirmarea nu mai pleacă, iar în log apare un avertisment.

Pe cerere se salvează amprenta IP-ului (HMAC cu `QUOTE_IP_SECRET`, `src/lib/client-ip.ts`), nu IP-ul în clar. Fără `QUOTE_IP_SECRET`, limita merge cu o cheie aleatoare a procesului (se pierde la repornire), iar în producție fiecare cerere scrie o eroare în log. Trebuie menționată în politica de confidențialitate.

IP-ul se citește din `X-Forwarded-For`, ultima valoare (cea pusă de nginx pe Plesk). Altfel se setează `CLIENT_IP_HEADER` în `.env`, de exemplu `cf-connecting-ip` dacă site-ul ajunge în spatele Cloudflare. **La primul deploy (staging):**

1. Trimite o cerere de pe wifi și una de pe date mobile. În baza de date, cele două cereri trebuie să aibă `source.ipHash` diferit.
2. Trimite o cerere cu un `X-Forwarded-For` inventat (de exemplu `curl -H "X-Forwarded-For: 1.2.3.4"`). Amprenta trebuie să rămână cea a IP-ului tău.
3. În log nu trebuie să apară avertismentul „Cererile de ofertă nu au limită pe IP”. Dacă apare, proxy-ul nu dă IP-ul real, iar limita pe IP e oprită, ca să nu blocheze toți clienții.

Local, limita se aplică și pe `localhost`. După multe cereri de test, șterge-le din admin ca să o resetezi.

## Reguli de business

- **Prețul pe site:** doar la produsele cu „Preț afișat” (`saleMode = 'price'`), inclusiv cheresteaua, dacă așa e ales în admin. La „Cere ofertă” prețul din admin e intern (punct de plecare pentru ofertă): nu se citește deloc în paginile publice, deci nu apare nici în HTML, nici în JSON-LD, nici în datele trimise browserului. Categoria de cherestea e recunoscută după slug-ul `cherestea`.
- **Un produs de cherestea = tip + secțiune**, cu lungimile disponibile (ex.: „Scândură 2,5 × 15 cm”, 2/3/4/5 m). Lista oferă doar combinațiile care există.
- **Cererile de ofertă** nu sunt accesibile prin API public; se creează doar din server action.
- **Cereri care par incomplete:** dacă în cerere sunt cel mult 3 bucăți de cherestea și nimic altceva (fără produse, poză sau descriere), formularul întreabă „Doar atât îți trebuie?” înainte de trimitere, cu trei răspunsuri: „Da, doar atât”, „Nu, mai adaug” și „Nu știu cât îmi trebuie”. Ultimul deschide „Spune-ne ce construiești”, care e și la pasul 1, pentru oricine. O cerere poate avea doar descrierea, fără listă. Până la adminul nou, descrierea ajunge la începutul mesajului („Vrea ajutor cu lista. Ce construiește: …”, apare și în subiectul emailului către depozit), iar confirmarea ca „A confirmat în formular că vrea doar atât.” În statistici: evenimentul `quote_check` cu `choice` = `doar_atat`, `mai_adaug` sau `ajutor`.
- **Pozele trimise de clienți** stau în `quote-attachments` (privat, în `uploads/`), nu în `media` (public).
- **Importuri de la furnizori** (etapa 2): cheia unică e `supplier + supplierSku`; câmpurile din „Câmpuri blocate la import” nu se suprascriu.

## Baza de date și migrări

În dezvoltare, Payload sincronizează schema automat (push). Migrările din `src/migrations/` sunt pentru server: acolo, cele care n-au rulat încă rulează la pornire (`prodMigrations` în `payload.config.ts`), deci o bază nouă (staging, producție) se creează singură, cu toate tabelele.

După fiecare schimbare de schemă (câmp nou, colecție nouă), înainte de deploy:

```bash
npm run payload migrate:create nume-scurt
```

Prima migrare, `20261128_230729_initial`, creează tot. A doua, `20261129_092425_user_roles`, adaugă drepturile și îi face administratori pe utilizatorii care există deja. Câteva reguli:

- **Pe baza locală nu rula `migrate`:** ea e făcută prin push, iar comanda ar încerca să creeze din nou tabelele.
- **Build și pornire de producție pe calculatorul tău:** folosește `npm run build:local` și `npm run start:local`. Ele sar migrările (`SKIP_PROD_MIGRATIONS=1`). Un `npm run build` simplu ar încerca să ruleze migrările pe baza locală, iar Payload s-ar opri cu întrebarea „data loss will occur, proceed?”. Răspunsul e mereu **nu**. `npm run build` și `npm start` sunt pentru server.
- **Datele de pe site-ul vechi:** pe server se aduc după prima pornire, cu `npm run seed` și `npm run import:old-site`.

## Teste

```bash
npm run test:e2e   # Playwright: prima pagină + calculul de volum din listă
```
