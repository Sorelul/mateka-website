# Adminul nou: arhitectură și reguli de lucru

Documentul e contractul pentru toți cei care lucrează la adminul nou (oameni sau agenți). Când ceva de aici nu mai e adevărat, se schimbă aici întâi.

## De ce

Adminul Payload e prea tehnic pentru oamenii din depozit. Construim un admin propriu, separat, pe `admin.matekaprodistribution.ro`, cu interfața din [ecranele aprobate](https://claude.ai/artifact/FbFdqCnXzFtKfXqiBYn9St): liste de lucru („De sunat”, „De trimis oferta”), cuvinte din depozit, nu din programare. La final scoatem Payload din site.

Până la mutarea site-ului pe baza nouă, Payload rămâne instalat și site-ul merge ca acum.

## Structura repo-ului

```
apps/site       @mateka/site    site-ul public (Next.js; azi încă cu Payload)
apps/admin      @mateka/admin   adminul nou (Next.js), pe subdomeniul admin.
packages/db     @mateka/db      schema Drizzle, migrările, conexiunea la Postgres
packages/core   @mateka/core    logica: servicii, drepturi, calcule (cherestea, oferte, clienți)
docs/           documentație (asta, deploy pe Plesk)
```

- **npm workspaces.** Un singur `package-lock.json`, la rădăcină. `npm install` / `npm ci` se rulează doar din rădăcină.
- **Pachetele interne sunt cod TypeScript, fără build propriu.** Aplicațiile le compilează prin `transpilePackages: ['@mateka/db', '@mateka/core']`. Fiecare pachet își declară intrările în `exports` din `package.json`.
- **Variabile de mediu:** fiecare aplicație are ale ei, ca pe Plesk (unde se pun din extensia Node.js). Local: `apps/site/.env` (baza Payload, până la mutare) și `.env` la rădăcină pentru adminul nou și `packages/db`. Adminul îl încarcă din `next.config.ts`: `updateInitialEnv(process.env)` și apoi `loadEnvConfig(rădăcină, dev, console, true)`. Un `loadEnvConfig` simplu nu ajunge, pentru că Next a citit deja env-ul aplicației și îl ține în cache.
- **Porturi locale:** site 3000, admin 3001. Postgres din Docker pe 5433: baza Payload `mateka`, baza nouă `mateka_app`.

## Tehnologii

| Ce | Cu ce | De ce |
|---|---|---|
| Aplicațiile | Next.js 16, React 19, TypeScript strict | Același lucru ca site-ul; rulează pe Plesk cu extensia Node.js |
| Baza de date | Postgres 17, Drizzle ORM 0.45, drizzle-kit 0.31, driverul `pg` 8 | Schemă scrisă în TS, migrări SQL care se pot citi |
| Login | Better Auth 1.7, adaptorul Drizzle, email + parolă | Sesiuni în baza noastră; fără înregistrare publică |
| Interfața adminului | shadcn/ui (Tailwind 4), lucide, TanStack Table **v9**, react-hook-form, zod 4 | Componente pe care le putem schimba oricât. Atenție: shadcn folosește acum TanStack Table v9 (`useTable`, `tableFeatures`); exemplele vechi v8 (`useReactTable`) nu merg |
| Descrierile de produs | Tiptap 3, cu: îngroșat, cursiv, titlu (h3), listă, link, tabel | Exact ce folosesc azi cele 113 descrieri; HTML curățat la salvare |
| Emailuri | SDK-ul Resend | Fără Payload la mijloc |

## Reguli de cod

- **Drepturile se verifică în servicii, nu doar în interfață.** Fiecare acțiune trece printr-un serviciu din `@mateka/core` cu forma `(ctx, input)`, unde `ctx = { db, actor, now }`. Serviciul cheamă `requirePermission(ctx, modul, acțiune)` înainte de orice. Server actions și rutele din admin sunt doar învelișuri subțiri peste servicii.
- **Rezultatul unui serviciu:** `{ ok: true, data }` sau `{ ok: false, error: { code, message, fields? } }`, cu `code` din `forbidden | not_found | invalid | conflict`. `message` e în română, pentru om, și spune ce e de făcut.
- **Drepturile:** `can(user, modul, acțiune)` din `@mateka/core/permissions` (mutat din `apps/site/src/access/permissions.ts`). Modulele: `cereri, clienti, produse, categorii, furnizori, setari`, plus `echipa` doar pentru administrator. Un modul nou (stoc, flotă) = o intrare în listă.
- **Istoric:** orice schimbare făcută de un om (preț, ofertă trimisă, unire de clienți, drepturi) scrie un rând în `audit_log`, în aceeași tranzacție.
- **Bani:** în baza de date, întregi în bani (`..._bani`), cu TVA. Dimensiuni și volume: `numeric` citit ca număr (cm, m, m³). Formatarea („1.450,00 lei”, „0,600 m³”) doar în `@mateka/core/format`.
- **Căutare fără diacritice:** coloane `search_text` scrise cu `normalizeSearch` (ș/ş, ț/ţ, ă, â, î), plus telefoane doar cu cifre. Nu ne bazăm pe extensii Postgres (`unaccent`, `pg_trgm`).
- **Textul din interfață:** română, cuvinte din depozit. Pe ecran nu apar „status”, „slug”, „draft”, „ID”. Un buton dezactivat spune de ce.
- **Comentariile din cod** sunt în română, ca în restul proiectului.
- **Migrări:** doar prin `drizzle-kit generate`, în `packages/db/migrations`. Pe server rulează explicit (`npm run db:migrate`) înainte de build, niciodată la pornirea aplicației. Schimbările sunt întâi aditive (coloană nouă, apoi folosire, apoi ștergerea celei vechi).

## Fișiere

- Un singur folder de stocare, în afara aplicațiilor: `STORAGE_DIR` (pe server, de exemplu `/var/www/vhosts/matekaprodistribution.ro/storage`). Ambele aplicații îl citesc printr-un singur helper din `@mateka/core/storage`.
- `public/` (pozele produselor) le servește site-ul, printr-o rută proprie.
- `private/` (poze și fișiere de la clienți, contracte) le servește doar adminul, după verificarea drepturilor, cu `Content-Disposition` și `X-Content-Type-Options: nosniff`.
- Nume de fișiere aleatorii; tipurile permise și limita de 10 MB rămân cele de acum (`apps/site/src/lib/attachments.ts`).

## Site-ul după o modificare în admin

Adminul cheamă `POST /api/revalidate` pe site, cu un secret HMAC, pe adresa internă. Dacă apelul eșuează, salvarea nu eșuează: se scrie în log și se încearcă din nou. Paginile site-ului rămân oricum cu `revalidate = 3600`, ca plasă de siguranță.

## Pe server (Plesk, extensia Node.js)

Pașii exacți sunt în `docs/deploy-plesk.md`. Pe scurt:

- Repo-ul se aduce cu Git-ul din Plesk într-un folder din afara `httpdocs`. Build-ul se face pe server, din acțiunile de după deploy: `npm ci` (de la rădăcină), apoi `npm run db:migrate`, apoi build-ul celor două aplicații, apoi repornirea lor.
- Fiecare domeniu are aplicația lui în extensia Node.js: rădăcina `apps/site` sau `apps/admin`, fișierul de pornire `server.cjs` (un server Next mic, pe care îl pornește Passenger).
- Site-ul și subdomeniul `admin.` stau în același abonament Plesk, ca să aibă același utilizator de sistem și să vadă același `STORAGE_DIR`.
- Cookie-urile de login sunt doar pe `admin.` (fără `Domain=.matekaprodistribution.ro`).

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
3. **Verificare și trecere:** la cherestea 22 de produse, „pavele” găsește 41, „bca” 5, toate cele 191 de adrese vechi răspund 200, regulile de drepturi trec testele. Apoi scoatem Payload.

## Reguli pentru lucrători

- Fiecare lucrează doar în folderele primite. Ce e în afara lor se cere coordonatorului.
- Migrările și `package-lock.json` le schimbă doar cel care deține fundația; ceilalți cer.
- Nimeni nu face commit sau push; le face coordonatorul, când cere proprietarul.
- Pe baza locală Payload (`mateka`) nu se răspunde niciodată „da” la întrebarea „data loss will occur, proceed?”. Build-urile locale ale site-ului merg cu `SKIP_PROD_MIGRATIONS=1`.
- Testele care ating baza folosesc o bază de test separată, creată și ștearsă de test.
