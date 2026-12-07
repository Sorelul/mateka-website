# Mateka Pro Distribution · site

Site-ul depozitului de cherestea și materiale de construcții din Tulcea: catalog, lista de cherestea cu calcul de m³ și cereri de ofertă. Next.js 16 + Postgres, pe aceeași bază ca adminul (`apps/admin`), prin `@mateka/db` și `@mateka/core`. Datele (produse, poze, telefoane, program) se schimbă din admin.

## Cerințe

- Node.js `^22.13.0` sau `>=24` (din dependențe; `engines` în `package.json`)
- Docker (pentru Postgres local)

## Pornire locală

Site-ul e în `apps/site` dintr-un repo cu npm workspaces (vezi `README.md` de la rădăcină). `npm install` se rulează doar din rădăcină; comenzile de mai jos, din `apps/site` (sau din rădăcină cu `-w @mateka/site`).

```bash
cp .env.example .env          # apoi completează DATABASE_URL (local: mateka_app) și STORAGE_DIR
npm install                   # din rădăcina repo-ului
npm run db:up                 # Postgres 17 pe portul 5433
npm run db:migrate            # din rădăcina repo-ului: tabelele bazei (packages/db)
npm run dev                   # http://localhost:3000
```

O bază nouă, doar migrată, e goală: site-ul pornește, dar fără produse. Datele vin dintr-o copie a bazei (`pg_restore`, ca în `docs/deploy-plesk.md`, „Primul deploy”), iar pozele din folderul `storage/` (`STORAGE_DIR`).

Build și pornire de producție, local: `npm run build` și `npm start`, cu `DATABASE_URL` spre `mateka_app`. Baza veche a Payload (`mateka`), dacă o mai ai local, nu se folosește.

## Pagini

| URL | Ce e |
|---|---|
| `/` | Prima pagină |
| `/catalog` | Căutarea în tot catalogul (`?q=…`) și categoriile; antetul site-ului caută tot aici |
| `/catalog/<categorie>`, `/catalog/<părinte>/<copil>` | Categoriile, cu căutare, subcategorii și filtre; aceleași adrese ca pe site-ul vechi. La cherestea: căutare după tip, grosime, lățime, lungime |
| `/produs/<slug>` | Pagina de produs; slug-urile vechi rămân, cele 53 de cherestea vechi redirecționează spre cele 22 noi (`product_slug_redirects`) |
| `/oferta` | Cererea de ofertă: cherestea pe dimensiuni + produse adăugate din catalog + poză cu lista |
| `/contact`, `/sitemap.xml`, `/robots.txt` | |
| `/poze/<id>` | Pozele publice, după `files.id`, din `STORAGE_DIR` |
| `/api/media/file/<nume>` | Adresele vechi ale pozelor: trimit (301) la `/poze/<id>` |
| `/api/revalidate` | Anunțul semnat al adminului după o schimbare |

Adminul nu mai e pe site: `/admin` dă pagina 404. Adminul e pe `admin.matekaprodistribution.ro` (`apps/admin`).

## Ce e unde

| Cale | Ce face |
|---|---|
| `src/app/(frontend)/` | Site-ul public (Tailwind + shadcn, direcția vizuală „Atelier”) |
| `src/app/(frontend)/oferta/` | Cererea de ofertă: formularul și server action-ul subțire peste `submitSiteQuote` (`@mateka/core/services/requests-site`), care verifică, recalculează din bază și salvează cererea |
| `src/lib/new-db.ts`, `src/lib/catalog.ts`, `src/lib/site.ts` | Citirile din bază (`DATABASE_URL`, prin `getDb()` și `@mateka/core/site/*`), în cache-ul Next cu etichetele `catalog` și `site-settings` |
| `src/app/poze/[id]`, `src/app/api/media/file/[name]` | Pozele publice după `files.id` (din `STORAGE_DIR`) și adresele vechi, care trimit (301) la ele |
| `src/app/api/revalidate` | Anunțul semnat al adminului după o schimbare (`REVALIDATE_SECRET`) |
| `src/lib/quote-list.ts` | Produsele adăugate în cerere, ținute în browser (doar id + cantitate contează; serverul caută restul) |
| `src/lib/lumber.ts`, `src/lib/lumber-catalog.ts` | Cheresteaua pe site: tipuri, etichete, formatare (2,5 × 15 cm, 0,300 m³). Calculele (volume, totaluri) sunt în `@mateka/core/forms/requests-math` |
| `src/components/catalog/`, `src/lib/catalog-items.ts`, `src/lib/catalog-mapping.ts`, `src/lib/search.ts`, `src/lib/catalog-filters.ts` | Listările: cardurile, căutarea (fără diacritice, cu dimensiuni și plurale), filtrele care apar singure din date |
| `src/lib/analytics.ts`, `src/lib/consent.ts`, `src/components/site/Analytics.tsx`, `CookieBanner.tsx` | Statisticile și acordul pentru cookie-uri |
| `src/lib/structured-data.ts` | Datele structurate pentru Google (firma, breadcrumbs, produsele cu preț) |
| `src/lib/client-ip.ts` | Amprenta IP-ului pentru limita de cereri (`QUOTE_IP_SECRET`) |

## Emailuri

La fiecare cerere de ofertă nouă pleacă două emailuri, după ce clientul a primit deja răspunsul pe site:

- **către depozit:** datele clientului, lista cu m³, poza atașată și linkul spre cerere în admin (`ADMIN_URL/cereri/<id>`). Adresele se setează în admin, la *Date de pe site* (dacă lista e goală, se folosește emailul de contact). Un „Reply” ajunge la client, dacă și-a lăsat emailul.
- **către client** (doar dacă și-a lăsat emailul): confirmarea, cu ce a cerut și când îl sunați. Se poate opri din aceeași pagină a adminului.

Emailurile pleacă prin [Resend](https://resend.com). Pentru producție:

1. Cont Resend și domeniul `matekaprodistribution.ro` verificat (Resend dă câteva înregistrări DNS de adăugat).
2. În `.env`: `RESEND_API_KEY`, iar opțional `EMAIL_FROM_ADDRESS` și `EMAIL_FROM_NAME` (implicit `cereri@matekaprodistribution.ro`, „Mateka Pro Distribution”). Adresa „de la” nu trebuie să fie o căsuță reală.

Emailurile cererilor de pe site se pun în coada `outbox`, în aceeași tranzacție cu cererea, și pleacă imediat după răspuns (`deliverOutbox`); ce nu pleacă atunci reîncearcă `npm run outbox:drain`. Fără cheie (local), emailurile nu pleacă și rămân în coadă. Șabloanele sunt în `@mateka/core/services/requests-emails`.

Planul gratuit Resend are 100 de emailuri pe zi (fiecare destinatar se numără separat, ziua e în UTC). Dacă depozitul primește mai multe cereri, e nevoie de un plan plătit.

## Oferte, clienți, conturi

Le face adminul (`apps/admin`, vezi [README-ul lui](../admin/README.md)): oferta pe cerere (prețurile pe rânduri, transportul, trimiterea pe email sau WhatsApp), clienții (cu unirea dublurilor), echipa și drepturile.

Fiecare cerere de pe site se leagă singură de un client (`linkCustomer` din `@mateka/core/services/customers-link`):

| Ce se potrivește | Ce se întâmplă |
|---|---|
| Telefonul (oricum ar fi scris: 0722…, +40 722…) | aceeași persoană: cererea se leagă de client, iar un email nou se adaugă la el |
| Doar emailul | se leagă, dar cererea apare „de verificat” (adresele se împart în familie sau la birou) |
| Telefonul la un client, emailul la altul | se leagă de cel cu telefonul, „de verificat” |
| Nimic | client nou, creat din cerere |

IP-ul și numele nu se folosesc: pe rețelele mobile mulți oameni au același IP, iar numele au greșeli și omonime.

## Pagini de eroare și iconițe

- **Adresele inexistente:** primesc pagina 404 a site-ului, cu căutare, categorii și telefon, și se raportează în statistici ca `page_not_found` (așa se văd linkurile stricate). Asta include și adresele care nu se potrivesc cu nicio rută, prin `src/app/(frontend)/[...rest]`.
- **Erorile de server:** arată „Ceva n-a mers”, cu „Încearcă din nou”, și se raportează ca `page_error`.
- **Iconițe:** favicon-ul (`public/favicon.svg`) e o pânză de fierăstrău, ca în logo. `/apple-touch-icon.png` se desenează din același fișier.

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

Bannerul are linkul „Ce cookie-uri folosim”, spre secțiunea despre cookie-uri din pagina de confidențialitate.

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

1. Trimite o cerere de pe wifi și una de pe date mobile. În baza de date, cele două cereri trebuie să aibă amprente de IP diferite.
2. Trimite o cerere cu un `X-Forwarded-For` inventat (de exemplu `curl -H "X-Forwarded-For: 1.2.3.4"`). Amprenta trebuie să rămână cea a IP-ului tău.
3. În log nu trebuie să apară avertismentul „Cererile de ofertă nu au limită pe IP”. Dacă apare, proxy-ul nu dă IP-ul real, iar limita pe IP e oprită, ca să nu blocheze toți clienții.

Local, limita se aplică și pe `localhost`.

## Reguli de business

- **Prețul pe site:** doar la produsele cu „Preț afișat” (`saleMode = 'price'`), inclusiv cheresteaua, dacă așa e ales în admin. La „Cere ofertă” prețul din admin e intern (punct de plecare pentru ofertă): nu se citește deloc în paginile publice, deci nu apare nici în HTML, nici în JSON-LD, nici în datele trimise browserului. Categoria de cherestea e recunoscută după slug-ul `cherestea`.
- **Un produs de cherestea = tip + secțiune**, cu lungimile disponibile (ex.: „Scândură 2,5 × 15 cm”, 2/3/4/5 m). Lista oferă doar combinațiile care există.
- **Cererile de ofertă** nu sunt accesibile prin API public; se creează doar din server action.
- **Cereri care par incomplete:** dacă în cerere sunt cel mult 3 bucăți de cherestea și nimic altceva (fără produse, poză sau descriere), formularul întreabă „Doar atât îți trebuie?” înainte de trimitere, cu trei răspunsuri: „Da, doar atât”, „Nu, mai adaug” și „Nu știu cât îmi trebuie”. Ultimul deschide „Spune-ne ce construiești”, care e și la pasul 1, pentru oricine. O cerere poate avea doar descrierea, fără listă. În cerere ajung „Vrea ajutor cu lista” cu ce construiește clientul (`needsHelp`, `projectNote`) și „a confirmat că vrea doar atât” (`smallOrderConfirmed`). În statistici: evenimentul `quote_check` cu `choice` = `doar_atat`, `mai_adaug` sau `ajutor`.
- **Pozele trimise de clienți** stau în `STORAGE_DIR`, la fișierele private (le vede doar adminul), nu la cele publice.

## Baza de date

Schema și migrările sunt în `packages/db` (Drizzle), comune cu adminul. Migrările se fac cu `npm run db:generate` și se aplică explicit cu `npm run db:migrate`, de la rădăcină; site-ul nu rulează migrări la build sau la pornire. Detalii: [docs/admin-nou/schema.md](../../docs/admin-nou/schema.md).

## Teste

```bash
npm run test:int   # Vitest: maparea catalogului și anunțul de la admin (/api/revalidate), fără bază
npm run test:e2e   # Playwright: prima pagină + calculul de volum din listă (pornește `npm run dev`)
```
