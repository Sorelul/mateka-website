# Deploy pe Plesk

Ghid pas cu pas pentru cele două aplicații din repo: site-ul (`apps/site`) pe domeniul principal și adminul nou (`apps/admin`) pe `admin.`. Amândouă rulează din aceeași copie a repo-ului, cu extensia Node.js din Plesk (Passenger).

Ce scrie „de verificat pe server” n-a putut fi încercat de pe calculatorul local. Dacă pe server e altfel, se corectează aici.

În exemple, `<domeniu>` e domeniul abonamentului (de exemplu `matekaprodistribution.ro`).

## Ordinea

Pe domeniu e acum site-ul vechi, un WordPress, chiar pe serverul acesta. Domeniul, DNS-ul și mailul rămân unde sunt. Se schimbă doar ce arată domeniul: întâi WordPress-ul, apoi site-ul nou.

1. **Pregătirile**: „Înainte de server”, „Backup la WordPress” și „Lista adreselor vechi”, la „Mutarea de pe WordPress” (la sfârșit).
2. **Proba** pe subdomenii de test: „Proba (etapa 0)”.
3. **Adminul live**: secțiunile 1–5, cu extensia Node.js pornită doar pe `admin.` („Adminul live, cât încă merge WordPress”). Pe domeniu rămâne WordPress.
4. **Mutarea site-ului**, într-o seară: „Seara mutării”.

## Ce trebuie să existe

- Extensiile **Git** și **Node.js** în Plesk. Există, iar abonamentul are voie la Git, Node.js și sarcini programate (văzut în Plesk pe 10 decembrie 2026).
- Node.js instalat din Plesk: pe ramura 22, cel puțin `22.13.0`; altfel 24 sau mai nou (`engines` din `package.json`; cerința vine din dependențe: `sanitize-html` cere 22.12, uneltele de lint 22.13, iar Vitest și jsdom nu merg pe 23). Pe server e instalat `22.23.5`, în `/opt/plesk/node/22/bin/node` (**Node.js** → **Node versions**, 10 decembrie 2026): se folosește acesta. 23 nu merge, iar 24 nu e nevoie să fie instalat.
- O bază Postgres (local îi spunem `mateka_app`), cu utilizatorul ei. Din Plesk: **Databases** → **Add Database**, iar la **Database server** se alege `localhost:5432 (PostgreSQL, v16.16)`: implicit Plesk propune MariaDB. Din ea citesc și scriu și site-ul, și adminul, amândouă prin `DATABASE_URL`. Utilizatorul trebuie să poată crea tabele și scheme în ea (migrările fac schema `drizzle`). Plesk **nu** îl face proprietarul bazei (văzut pe 10 decembrie 2026: copia s-a oprit la `CREATE SCHEMA drizzle` cu `permission denied for database`). Deci, după **Add Database**, din terminalul de root (Tools & Settings → **SSH Terminal**): `sudo -u postgres psql -d template1 -c 'ALTER DATABASE <nume_baza> OWNER TO <utilizator_baza>;'`. Cu `-d template1`, nu cu baza implicită `postgres`, nu se cere parolă și nu se schimbă nimic în configurare. Regula pusă de Plesk în `pg_hba.conf` (`local samegroup all password`) cere parolă doar când baza are numele unui rol din care face parte utilizatorul. Altfel se aplică regula Ubuntu `local all postgres peer`. Tot din root, copia se poate pune fără parola bazei: `sudo -u postgres psql -q -d <nume_baza> -v ON_ERROR_STOP=1 --single-transaction -c 'SET ROLE <utilizator_baza>' -f - < mateka_app.sql`. Tabelele ies tot ale utilizatorului bazei.
- Postgres-ul serverului e **16.16** (Tools & Settings → **Database Servers**, 10 decembrie 2026), mai vechi decât baza locală (17). Copia bazei se face deci ca text SQL: la „Primul deploy”, varianta „Dacă Postgres-ul serverului e mai vechi de 17”. De încercat întâi local, cu un Postgres 16 în Docker.
- **Înainte de primul build al site-ului**, baza trebuie umplută cu copia bazei locale și folderul de fișiere (`STORAGE_DIR`) cu fișierele locale (pașii sunt la „Primul deploy”). Site-ul își pregătește paginile din bază la build: pe o bază goală, build-ul iese cu un catalog gol, care rămâne până la următorul anunț de la admin sau cel mult 5 minute.
- Utilizatorul de sistem al abonamentului (`matekauser`, folosit și de `soft.<domeniu>`) are acces la shell (`/bin/bash`, nu „chrooted”), ca acțiunile de deploy să vadă `/opt/plesk/node`. Era **Forbidden** și a fost pus pe `/bin/bash` pe 10 decembrie 2026 (domeniul → **Hosting Settings** → **SSH access**). De atunci, pașii „din SSH” se pot face și din browser: domeniul → **Dashboard** → **SSH Terminal**. Tot atunci, din terminal: utilizatorul vede `/opt/plesk/node/22/bin/node` (`v22.23.5`, cu npm `10.9.9`), iar `psql`, `pg_dump` și `pg_restore` sunt în `/usr/bin`, versiunea 16.16.

## 1. Subdomeniul `admin.`

Websites & Domains → **Add Subdomain** → `admin`, în **același abonament** cu site-ul. Așa ambele aplicații au același utilizator de sistem și văd aceleași fișiere. Rădăcina documentului o setăm la pasul 4.

DNS-ul domeniului e chiar în Plesk-ul acesta, deci subdomeniul apare singur în DNS. Certificatul: **SSL/TLS Certificates** → Let's Encrypt, pentru `admin.<domeniu>`. Adminul pornește doar pe https.

## 2. Repo-ul, cu extensia Git

Pe domeniul principal: **Git** → **Add Repository**.

- **Remote repository URL:** adresa repo-ului (dacă e privat, Plesk arată o cheie SSH publică: se adaugă în GitHub ca „Deploy key”, doar citire).
- **Deployment path:** un folder în afara `httpdocs`, de exemplu `mateka` (adică `/var/www/vhosts/<domeniu>/mateka`).
- **Deployment mode:** manual la început; automat după ce proba merge.

Fișierele care nu sunt în git (`node_modules`, build-urile, `.env` de la rădăcină, `apps/site/.env`) rămân pe loc la fiecare deploy. De verificat pe server, la al doilea deploy. Pozele și fișierele de la clienți nu stau în copia repo-ului, ci în `STORAGE_DIR`.

## 3. Acțiunile de după deploy

În setările repo-ului: **Enable additional deployment actions**, cu:

```bash
set -e
export PATH=/opt/plesk/node/22/bin:$PATH
npm ci --include=dev
npm run db:migrate
npm run build -w @mateka/site
npm run build -w @mateka/admin
mkdir -p apps/site/tmp apps/admin/tmp
touch apps/site/tmp/restart.txt apps/admin/tmp/restart.txt
```

- `set -e` oprește totul la prima comandă care dă eroare: aplicațiile se repornesc (`touch …/restart.txt`) doar dacă migrările și ambele build-uri au mers. De verificat pe server cum rulează Plesk blocul: dacă fiecare linie merge separat, `set -e` nu ajută, iar comenzile se leagă într-una singură, cu `&&` între ele.
- A doua linie pune Node-ul din Plesk înaintea celui de sistem. Verifică numele folderului (`ls /opt/plesk/node/`) și folosește aceeași ramură (22 sau 24) ca în extensia Node.js.
- `npm ci` rulează o singură dată, de la rădăcină, pentru toate aplicațiile. `--include=dev` e necesar: build-ul are nevoie de TypeScript și Tailwind. `npm ci` șterge și pune din nou `node_modules` sub aplicațiile care rulează, deci câteva minute, cât ține deploy-ul, site-ul și adminul pot da erori: deploy-urile se fac în afara programului.
- `npm run db:migrate` aplică migrările bazei, comună pentru site și admin (`packages/db/migrations`, cu drizzle-kit). Rulează doar aici, explicit, niciodată la pornirea aplicației. Are nevoie de `DATABASE_URL`, din `.env`-ul de la rădăcină (mai jos).
- `touch .../tmp/restart.txt` îi spune lui Passenger să repornească aplicația la următoarea cerere.
- Comenzile ar trebui să ruleze din folderul de deploy (`mateka`). De verificat pe server: dacă `npm ci` nu găsește `package.json`, adaugă la început `cd /var/www/vhosts/<domeniu>/mateka`.

### Cele două fișiere `.env` de pe server

Variabilele puse în extensia Node.js ajung la aplicația pornită, dar, după știința noastră, **nu** și în shell-ul acțiunilor de deploy, în SSH sau în sarcinile programate. De verificat pe server. De aceea pe server stau, o dată pentru totdeauna, două fișiere `.env`, cu **aceleași valori ca în extensie**. Se fac înainte de primul deploy (secțiunea 5), din File Manager sau SSH:

- **`mateka/.env`** (la rădăcina copiei, lângă `package.json`; model: `.env.example`): **toate** variabilele adminului, nu doar `DATABASE_URL`. Îl citesc `npm run db:migrate`, build-ul adminului (`next.config.ts` al lui), sarcina programată `npm run outbox:drain` (emailurile: `RESEND_API_KEY`, `EMAIL_FROM_*`, `STORAGE_DIR`, `SITE_REVALIDATE_URL`, `REVALIDATE_SECRET`) și `npm run admin:create` (`BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`).
- **`mateka/apps/site/.env`** (model: `apps/site/.env.example`): **toate** variabilele site-ului. Build-ul site-ului nu citește `.env`-ul de la rădăcină și nici extensia. La build are nevoie de `DATABASE_URL` (paginile se pregătesc din bază; fără ea, build-ul se oprește) și de toate `NEXT_PUBLIC_*`, care intră în cod la build. Fără `NEXT_PUBLIC_SERVER_URL`, în sitemap, `robots.txt`, linkurile canonice, imaginile de share și datele structurate rămâne `http://localhost:3000`, până la următorul build.
- Amândouă cu drepturi `600` (`chmod 600 mateka/.env mateka/apps/site/.env`): le citește doar utilizatorul abonamentului.
- Nu sunt în git, deci deploy-ul nu le atinge. Când schimbi o valoare în extensie, o schimbi și aici.

La pornire, valorile din extensie au prioritate față de cele din `.env`.

Build-ul site-ului merge cu memoria implicită a Node (local trece și cu 1 GB). Dacă totuși se oprește cu „Killed” sau „heap out of memory”, serverul are prea puțină memorie liberă. De verificat pe server.

## 4. Extensia Node.js, pentru fiecare domeniu

**Pe domeniul principal, extensia se pornește abia în seara mutării** (vezi „Seara mutării”, la „Mutarea de pe WordPress”). Câmpul **Document root** schimbă pe loc ce arată domeniul: dacă îl schimbi mai devreme, WordPress-ul dispare de pe site. Până atunci, pe producție se pornește doar `admin.` (mai jos). Pe probă, `staging.` se pornește de la început.

Pe domeniul principal (site-ul):

| Câmp | Valoare |
|---|---|
| Node.js version | aceeași ramură ca în acțiunile de deploy |
| Package manager | npm |
| Document root | `/mateka/apps/site/public` |
| Application mode | production |
| Application root | `/mateka/apps/site` |
| Application startup file | `server.cjs` |

**Custom environment variables** (ce înseamnă fiecare scrie în `apps/site/.env.example`):

| Variabilă | Valoare |
|---|---|
| `DATABASE_URL` | baza, aceeași ca `DATABASE_URL` de la admin |
| `STORAGE_DIR` | același folder ca la admin. Fără el, pozele de pe site nu se văd (în log apare eroarea) |
| `REVALIDATE_SECRET` | același secret ca la admin. Fără el, site-ul refuză anunțurile de la admin |
| `QUOTE_IP_SECRET` | un șir aleator, doar al site-ului, pentru limita de cereri pe IP din formular. Fără el, limita merge doar până la repornirea aplicației și în log apare o eroare la fiecare cerere |
| `ADMIN_URL` | `https://admin.<domeniu>`: linkul spre cerere din emailul pentru depozit |
| `NEXT_PUBLIC_SERVER_URL` | `https://<domeniu>` |
| `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` | ca la admin |
| `CLIENT_IP_HEADER` | ca la admin (vezi „IP-ul vizitatorului”); aici pentru limita formularului |
| `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_CLARITY_ID` | dacă sunt folosite |

**Un singur proces pentru site.** Site-ul ține în memorie ce pagini a anunțat adminul că s-au schimbat. Dacă Passenger pornește mai multe procese, sau oprește procesul când nu are vizitatori, celelalte (sau cel nou) pot arăta pagina veche cel mult 5 minute. Ca să fie de obicei un singur proces, mereu pornit: pe domeniul principal, **Apache & nginx Settings** → **Additional nginx directives**:
```nginx
passenger_min_instances 1;
```
De verificat pe server, cu `passenger-status`, câte procese are site-ul. Plesk poate să nu lase directiva aici; atunci rămâne plasa de 5 minute. Domeniul are nginx în fața lui Apache (**Proxy mode** bifat la **Apache & nginx Settings**), deci de verificat pe probă, cu același mod, că directiva e primită și are efect. Dacă nu, varianta pentru Apache e `PassengerMinInstances 1`, la **Additional directives for HTTP** și **for HTTPS**.

Pe `admin.<domeniu>`:

| Câmp | Valoare |
|---|---|
| Node.js version | aceeași ca la site |
| Document root | `/mateka/apps/admin/public` |
| Application mode | production |
| Application root | `/mateka/apps/admin` |
| Application startup file | `server.cjs` |

**Custom environment variables** (ce înseamnă fiecare scrie în `.env.example` de la rădăcină):

| Variabilă | Valoare |
|---|---|
| `DATABASE_URL` | baza, aceeași ca la site |
| `BETTER_AUTH_SECRET` | un șir aleator de cel puțin 32 de caractere, doar al adminului: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Lipsă sau mai scurt, adminul nu pornește |
| `BETTER_AUTH_URL` | `https://admin.<domeniu>`, exact cum apare în browser. Pe https, cookie-urile de login sunt `Secure`; pe http adminul nu pornește |
| `STORAGE_DIR` | `/var/www/vhosts/<domeniu>/storage` (cale absolută, în afara copiei repo-ului; folderul se creează o dată, cu proprietarul abonamentului) |
| `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` | ca la site. **Fără cheie, pe server emailurile nu pleacă deloc**: în log apar doar destinatarul, subiectul și un avertisment, nu și linkul (logurile le pot citi și alții). Deci „Am uitat parola” și linkurile pentru colegi noi au nevoie de Resend; primul administrator își ia linkul din terminal, de la `npm run admin:create` |
| `SITE_REVALIDATE_URL`, `REVALIDATE_SECRET` | `https://<domeniu>/api/revalidate` și secretul comun cu site-ul (un șir aleator, același în ambele locuri). **Cât timp pe domeniu e încă WordPress, `SITE_REVALIDATE_URL` rămâne gol**, aici și în `mateka/.env`. Fără el, adminul nu anunță site-ul deloc (nici nu pune anunțurile în coadă). Altfel anunțurile ar ajunge la WordPress, care nu le știe, și s-ar tot reîncerca. Nu se pierde nimic: în seara mutării site-ul se construiește din nou, cu datele de atunci |
| `SITE_URL` | `https://<domeniu>`: butoanele „Vezi pe site” și linkurile din emailurile cu oferta |
| `CLIENT_IP_HEADER` | headerul cu IP-ul vizitatorului, pentru limita de încercări la login. Recomandat: `x-real-ip` (vezi mai jos). Implicit `x-forwarded-for` |
| `TRUSTED_PROXIES` | adresele proxy-urilor noastre, separate prin virgulă (pe lângă `127.0.0.1` și `::1`), de exemplu IP-ul serverului, dacă apare la sfârșitul lui `x-forwarded-for` |

Limita de încercări la login se ține în bază (tabelul `rate_limits`), pentru că Passenger poate porni mai multe procese.

### IP-ul vizitatorului (limita de încercări la login)

Limita se ține pe IP: 10 intrări pe minut și 3 cereri „Am uitat parola” la 5 minute, de pe același IP. Adminul stă în spatele nginx (și Passenger), deci IP-ul vine dintr-un header pus de nginx. Dacă adminul nu-l găsește, pune toate încercările într-o singură găleată comună (oricine poate bloca login-ul tuturor) și scrie un avertisment în log.

Cel mai sigur e un header pe care nginx îl scrie de la zero, ca vizitatorul să nu-l poată falsifica:

1. Pe `admin.<domeniu>`: **Apache & nginx Settings** → **Additional nginx directives**:
   ```nginx
   proxy_set_header X-Real-IP $remote_addr;
   ```
   De verificat pe server: Plesk poate să-l pună deja; o linie în plus nu strică.
2. În extensia Node.js: `CLIENT_IP_HEADER=x-real-ip`.

Fără pașii de mai sus merge și `x-forwarded-for` (implicit): adminul ia ultima adresă din listă care nu e a unui proxy de-al nostru (`127.0.0.1`, `::1` și ce e în `TRUSTED_PROXIES`), deci ce scrie vizitatorul în fața listei nu contează.

**Verificare după primul deploy** (și după orice schimbare la nginx):

- intră o dată în admin, apoi caută în logul aplicației (Passenger, vezi „Dacă ceva nu merge”) textul `could not determine a client IP`. Dacă apare, IP-ul nu ajunge la admin: verifică pasul 1 și `CLIENT_IP_HEADER`;
- în baza nouă, `SELECT key FROM rate_limits;` trebuie să arate IP-ul tău real (de exemplu `86.12.34.56|/sign-in/email`), nu `no-trusted-ip|…`. Dacă apare IP-ul serverului, pune-l în `TRUSTED_PROXIES`.

Pentru ambele:

- **Nu apăsa „NPM install” din extensie.** Ar instala separat în `apps/site` sau `apps/admin`. Dependențele se instalează doar de la rădăcină, cu `npm ci`, din acțiunile de deploy.
- `server.cjs` e un server Next mic, pentru că Passenger pornește un fișier și nu poate da argumente la `next start`. Portul îl alege Passenger.
- Pozele și fișierele de la clienți stau în `STORAGE_DIR` și intră în backup împreună cu baza.

### Emailurile care n-au plecat pe loc (sarcină programată)

Emailurile pentru o cerere nouă (anunțul pentru depozit, confirmarea pentru client) și anunțurile către site trec prin coada `outbox`. Pleacă imediat, iar ce nu merge (Resend nu răspunde, lipsește cheia) se reîncearcă de aici. O dată, pe domeniul principal: **Scheduled Tasks** → **Add Task** → **Run a command**, la fiecare 5 minute (`*/5 * * * *`):

```bash
cd /var/www/vhosts/<domeniu>/mateka && NODE_ENV=production PATH=/opt/plesk/node/22/bin:$PATH npm run outbox:drain
```

`NODE_ENV=production` e obligatoriu în comandă: fără el, dacă lipsește cheia Resend, scriptul scrie în ieșirea sarcinii tot textul emailurilor (nume, telefoane, liste). Cu el, scrie doar destinatarul, subiectul și un avertisment. Nu-l pune în `.env`: fișierul îl citește și adminul, la build și la `next dev`.

Sarcina citește `mateka/.env` de la rădăcină (nu vede variabilele din extensie), deci acolo trebuie să fie și `RESEND_API_KEY`, `EMAIL_FROM_*`, `STORAGE_DIR` (pentru poza atașată), `SITE_REVALIDATE_URL` și `REVALIDATE_SECRET`. Două rulări în același timp nu trimit nimic de două ori. Scrie la fiecare rulare câte a trimis; „Așteaptă cheia Resend” înseamnă că lipsește `RESEND_API_KEY`.

### Ștergerea datelor vechi (sarcină programată, zilnic)

Pagina de confidențialitate promite că datele se șterg singure: un client și cererile lui la 3 ani după ultima activitate (cerere, ofertă, notiță, fișier), cererile fără client la fel, amprenta IP după 30 de zile, coada de emailuri trimise și istoricul lucrurilor șterse de mână după 30 de zile. Clienții care au fișiere încărcate (contracte, facturi) nu se șterg singuri. **Sarcina trebuie să existe înainte ca pagina să fie publică.** O dată, pe domeniul principal: **Scheduled Tasks** → **Add Task** → **Run a command**, zilnic la 03:30 (`30 3 * * *`):

```bash
cd /var/www/vhosts/<domeniu>/mateka && NODE_ENV=production PATH=/opt/plesk/node/22/bin:$PATH npm run retention:cleanup
```

Citește `mateka/.env` (`DATABASE_URL`, `STORAGE_DIR`). Scrie doar numere (câți clienți, cereri, fișiere), niciodată nume sau telefoane. Iese cu eroare (sarcina apare roșie în Plesk) dacă `STORAGE_DIR` lipsește sau nu e un folder, sau dacă un fișier n-a putut fi șters de pe disc. Ca probă, fără să șteargă nimic: `npm run retention:cleanup -- --dry-run`.

## 5. Primul deploy

Ordinea contează: **întâi baza și fișierele, apoi cele două `.env`, apoi primul „Deploy now”.** Acțiunile de deploy rulează `npm run db:migrate`, care pe o bază goală face tabelele, goale; peste ele copia nu se mai poate pune (vezi „Dacă deploy-ul a rulat deja”, mai jos).

### Baza și fișierele (o singură dată, înainte de primul deploy)

Pe server ajung exact datele de pe calculatorul local: baza `mateka_app` (catalogul, datele de pe site, clienții, conturile colegilor și istoricul) și folderul `storage/` de la rădăcina repo-ului (pozele și fișierele clienților). Baza se copiază cu `pg_dump -Fc` și se pune pe server cu `pg_restore --no-owner`. Pe serverul nostru, cu Postgres 16, se folosește varianta text, de la „Dacă Postgres-ul serverului e mai vechi de 17” (mai jos).

Ambele fișiere au date de clienți (nume, telefoane), iar copia bazei are și conturile colegilor. Local stau doar în `backup/` (e în `.gitignore`); pe server, doar în folderul abonamentului, nu în `httpdocs`, cu drepturi `600`, și se șterg după verificare.

**Pe calculatorul local**, din rădăcina repo-ului, cu Postgres-ul din Docker pornit (`npm run db:up`). Comenzile sunt pentru PowerShell. În Git Bash, rulează întâi `export MSYS_NO_PATHCONV=1`: altfel Git Bash transformă căile care încep cu `/` (de exemplu `/tmp/mateka_app.dump`) în căi Windows.

1. Baza locală e la zi și nu are nimic de test. Tot ce e în ea ajunge pe server:

   ```bash
   npm run db:migrate
   docker compose exec -T postgres psql -U mateka -d mateka_app -c "SELECT email, is_admin, active FROM users ORDER BY email;"
   docker compose exec -T postgres psql -U mateka -d mateka_app -c "SELECT (SELECT count(*) FROM accounts WHERE password IS NOT NULL) AS conturi_cu_parola, (SELECT count(*) FROM customers) AS clienti, (SELECT count(*) FROM sessions) AS sesiuni, (SELECT count(*) FROM verifications) AS linkuri_parola;"
   docker compose exec -T postgres psql -U mateka -d mateka_app -c "SELECT (SELECT count(*) FROM products) AS produse, (SELECT count(*) FROM categories) AS categorii, (SELECT count(*) FROM files) AS fisiere, (SELECT count(*) FROM quote_requests) AS cereri, (SELECT count(*) FROM outbox WHERE done_at IS NULL) AS emailuri_netrimise, (SELECT count(*) FROM drizzle.__drizzle_migrations) AS migrari;"
   ```

   **Oprește-te dacă ceva nu e cum te aștepți**:
   - în `users` sunt doar colegii reali: niciun cont de test, nicio adresă `@example.com` sau făcută la încercări;
   - `conturi_cu_parola`: conturile copiate din Payload n-au parolă, deci orice cont numărat aici e făcut local, iar parola lui (criptată) ar ajunge pe server. Un astfel de cont se șterge din adminul local (Echipa) sau primește întâi o parolă nouă, puternică;
   - `clienti` și `cereri`: doar clienți și cereri reale, niciunul de test (se văd în adminul local, la Clienți și Cereri);
   - `emailuri_netrimise` trebuie să fie 0: pe server, sarcina programată (`outbox:drain`) le-ar trimite.

   Notează numerele de produse, categorii, fișiere, cereri și migrări: le compari pe server.

2. Golește ce nu trebuie să ajungă pe server: sesiunile de login, linkurile de parolă și limitele de încercări. Nimic de acolo nu trebuie păstrat (te scoate doar din adminul local):

   ```bash
   docker compose exec -T postgres psql -U mateka -d mateka_app -c "TRUNCATE sessions, verifications, rate_limits;"
   ```

3. Copia bazei. Se face în containerul Postgres și se scoate de acolo ca fișier (o redirecționare `>` din PowerShell ar strica fișierul, care e binar):

   ```bash
   New-Item -ItemType Directory -Force backup | Out-Null      # în Git Bash: mkdir -p backup
   docker compose exec -T postgres pg_dump -U mateka -d mateka_app -Fc -f /tmp/mateka_app.dump
   docker compose exec -T postgres sh -c "pg_restore --list /tmp/mateka_app.dump > /dev/null && echo Copia se poate citi."
   docker compose cp postgres:/tmp/mateka_app.dump backup/mateka_app.dump
   docker compose exec -T postgres rm /tmp/mateka_app.dump
   ```

4. Fișierele, într-o arhivă (`tar` există și în Windows 10/11):

   ```bash
   tar -czf backup/storage.tgz storage
   ```

   Numărul fișierelor, pentru comparat pe server: `(Get-ChildItem storage -Recurse -File).Count` în PowerShell sau `find storage -type f | wc -l` în Git Bash.

5. Urcă `backup/mateka_app.dump` și `backup/storage.tgz` pe server, în folderul abonamentului (`/var/www/vhosts/<domeniu>/`): cu File Manager din Plesk sau cu `scp`.

**Pe server**, din SSH, ca utilizatorul abonamentului (nu ca root, ca fișierele să fie ale lui):

6. Imediat după urcare, doar utilizatorul abonamentului le poate citi:

   ```bash
   cd /var/www/vhosts/<domeniu>
   chmod 600 mateka_app.dump storage.tgz
   ```

7. Baza din Plesk (**Databases** → **Add Database**) trebuie să fie goală, deci încă fără niciun deploy. Pune copia în ea, cu gazda, utilizatorul și numele bazei din `DATABASE_URL`. Comanda cere parola utilizatorului bazei:

   ```bash
   pg_restore --version
   pg_restore --no-owner --no-privileges --single-transaction -h localhost -U <utilizator_baza> -d <nume_baza> mateka_app.dump
   ```

   - `pg_restore --version` trebuie să arate cel puțin 17 (copia e făcută cu Postgres 17). Dacă `pg_restore` nu e găsit sau e mai vechi, caută-l în `/usr/lib/postgresql/*/bin/` sau `/usr/pgsql-*/bin/`. Dacă Postgres-ul serverului e mai vechi de 17, vezi mai jos. De verificat pe server.
   - `--no-owner` și `--no-privileges`: tabelele devin ale utilizatorului de pe server. Local totul e al lui `mateka`, care pe server nu există.
   - `--single-transaction`: la prima eroare nu rămâne nimic scris. Baza rămâne goală și poți relua după ce rezolvi problema.

8. Verifică numerele, aceleași ca la pasul 1:

   ```bash
   psql -h localhost -U <utilizator_baza> -d <nume_baza> -c "SELECT (SELECT count(*) FROM products) AS produse, (SELECT count(*) FROM categories) AS categorii, (SELECT count(*) FROM files) AS fisiere, (SELECT count(*) FROM quote_requests) AS cereri, (SELECT count(*) FROM outbox WHERE done_at IS NULL) AS emailuri_netrimise, (SELECT count(*) FROM drizzle.__drizzle_migrations) AS migrari;"
   ```

9. Fișierele, în `STORAGE_DIR` (aici `/var/www/vhosts/<domeniu>/storage`, aceeași cale ca în extensia Node.js la ambele domenii):

   ```bash
   cd /var/www/vhosts/<domeniu>
   ls -A storage                   # nu trebuie să existe încă sau trebuie să fie gol
   tar -xzf storage.tgz            # face storage/public și storage/private
   find storage -type d -exec chmod 750 {} +
   find storage -type f -exec chmod 640 {} +
   find storage -type f | wc -l    # același număr ca local
   ```

10. Migrările: `npm run db:migrate` îl rulează primul deploy, din acțiunile de deploy (mai jos). Pe copia pusă acum nu are nimic de făcut, pentru că ea are deja tabelul cu migrările aplicate (`migrari` de la pasul 8). În logul de deploy, pasul lui trebuie să se termine fără erori.

11. După ce adminul merge și arată datele (clienții, produsele, pozele): `rm mateka_app.dump storage.tgz` din `/var/www/vhosts/<domeniu>`. Copiile rămân local, în `backup/`.

**Dacă deploy-ul a rulat deja** pe baza goală, `pg_restore` se oprește cu „already exists” și, datorită `--single-transaction`, nu scrie nimic. Verifică întâi că baza e într-adevăr goală (`SELECT count(*) FROM products;` și `SELECT count(*) FROM quote_requests;` dau 0). Apoi șterge baza din Plesk, fă-o din nou cu același nume și același utilizator și reia de la pasul 7. Dacă nu sunt 0, oprește-te și întreabă.

**Dacă Postgres-ul serverului e mai vechi de 17**, copia binară nu merge. Se face o copie text (SQL), din care se scot rândurile pe care un Postgres mai vechi nu le știe (`SET transaction_timeout`, plus `\restrict` și `\unrestrict`, puse de `pg_dump` 17 nou). Pasul 3, local, devine:

```bash
New-Item -ItemType Directory -Force backup | Out-Null
docker compose exec -T postgres pg_dump -U mateka -d mateka_app -Fp --no-owner --no-privileges -f /tmp/mateka_app.sql
docker compose cp postgres:/tmp/mateka_app.sql backup/mateka_app.sql
docker compose exec -T postgres rm /tmp/mateka_app.sql
```

Pașii 6 și 7, pe server, devin:

```bash
cd /var/www/vhosts/<domeniu>
chmod 600 mateka_app.sql storage.tgz
sed -i -e '/^SET transaction_timeout/d' -e '/^\\restrict /d' -e '/^\\unrestrict /d' mateka_app.sql
psql -v ON_ERROR_STOP=1 --single-transaction -h localhost -U <utilizator_baza> -d <nume_baza> -f mateka_app.sql
```

La prima eroare, `psql` se oprește și nu rămâne nimic scris. De verificat pe server; restul pașilor rămân la fel (la pasul 11 se șterge `mateka_app.sql`).

### Fișierele `.env` (o singură dată, înainte de primul deploy)

Din SSH, ca utilizatorul abonamentului. Ce pui în ele e la „Cele două fișiere `.env` de pe server” (secțiunea 3): aceleași valori ca în extensia Node.js.

1. Dacă folderul de deploy nu există încă (Plesk îl face la primul deploy), fă-l: `mkdir -p /var/www/vhosts/<domeniu>/mateka/apps/site`. De verificat pe server că primul deploy merge apoi peste el fără probleme.
2. `mateka/.env`: **toate** variabilele adminului (`DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `STORAGE_DIR`, `RESEND_API_KEY`, `EMAIL_FROM_*`, `SITE_URL`, `SITE_REVALIDATE_URL`, `REVALIDATE_SECRET`, `CLIENT_IP_HEADER`, `TRUSTED_PROXIES`).
3. `mateka/apps/site/.env`: **toate** variabilele site-ului, cel puțin `DATABASE_URL` și toate `NEXT_PUBLIC_*` (`NEXT_PUBLIC_SERVER_URL=https://<domeniu>`, plus GA și Clarity, dacă sunt folosite), apoi `STORAGE_DIR`, `REVALIDATE_SECRET`, `QUOTE_IP_SECRET`, `ADMIN_URL`, `RESEND_API_KEY`, `EMAIL_FROM_*`, `CLIENT_IP_HEADER`.
4. `chmod 600 mateka/.env mateka/apps/site/.env`.

### Deploy-ul

1. Git → **Deploy now**. Urmărește logul până la capăt: `npm ci`, migrările și cele două build-uri trebuie să se termine fără `ERR!`.
2. În extensia Node.js, pe fiecare domeniu unde e pornită: **Restart App**. Pe producție, înainte de mutare, asta înseamnă doar `admin.`.
3. Deschide `admin.<domeniu>` (trebuie să apară pagina „Intră în cont”) și site-ul, dacă e pornit (catalogul trebuie să aibă produsele și pozele). Pe probă, site-ul e `staging.<domeniu>`. Pe producție, site-ul se verifică abia în seara mutării.
4. Adresa site-ului a intrat corect în build. Pe probă se verifică acum, cu `staging.<domeniu>`; pe producție, în seara mutării:

   ```bash
   curl -s https://<domeniu>/sitemap.xml | grep -c localhost
   ```

   Trebuie să scrie `0`. Altfel, `NEXT_PUBLIC_SERVER_URL` lipsea din `mateka/apps/site/.env` la build: pune-l și fă încă un deploy.

### Primul administrator

Adminul nu are înregistrare publică. Copia bazei are deja conturile colegilor. Cele copiate din Payload sunt active, dar fără parolă (parolele din Payload nu se puteau copia); un cont făcut local, cu parolă, a fost șters sau și-a schimbat parola înainte de copie (pasul 1). Ca să intri:

- **cu Resend** (`RESEND_API_KEY` pus la admin): pe `admin.<domeniu>`, „Am uitat parola”, cu emailul contului; linkul vine pe email;
- **fără Resend:** fă un administrator nou din SSH, din folderul de deploy, cu un email care nu e deja în bază (pentru un email care există, comanda refuză și spune de ce):

```bash
cd /var/www/vhosts/<domeniu>/mateka
export PATH=/opt/plesk/node/22/bin:$PATH
npm run admin:create -- --email nume@exemplu.ro --name "Nume"
```

Comanda citește `mateka/.env` (are nevoie și de `BETTER_AUTH_URL` și `BETTER_AUTH_SECRET`, aceleași ca în extensie), face contul (activ, administrator, fără parolă) și scrie în terminal un link de unde omul își pune parola, bun 24 de ore și o singură dată. Cu `RESEND_API_KEY`, linkul pleacă și pe email. Linkul nu se scrie niciodată în logul aplicației.

Apoi, din admin, la Echipa: conturile copiate primesc „Trimite-i link să-și pună parola” (fără Resend, linkul apare pe ecran și i-l dai omului), iar colegii noi se adaugă tot de acolo.

La deploy-urile următoare repornirea se face singură (`tmp/restart.txt`).

## Proba (etapa 0)

Se face întâi pe subdomenii de test, nu pe site-ul live. De exemplu:

- `staging.<domeniu>` pentru site și `admin-staging.<domeniu>` pentru admin, ambele în același abonament;
- un folder de deploy separat (`mateka-staging`);
- o bază Postgres separată și un `STORAGE_DIR` separat, nu cele live, umplute ca la „Primul deploy” (copia bazei locale și arhiva `storage/`);
- fără `NEXT_PUBLIC_GA_ID` și `NEXT_PUBLIC_CLARITY_ID` în `.env`-ul site-ului de probă, ca încercările să nu intre în statisticile firmei.

Proba nu trebuie să ajungă în Google. Site-ul de probă are același conținut ca site-ul firmei și, fără nimic în plus, se lasă citit de motoarele de căutare. Pe `staging.<domeniu>`: **Apache & nginx Settings** → **Additional nginx directives**:

```nginx
add_header X-Robots-Tag "noindex, nofollow" always;
```

Verifică cu `curl -sI https://staging.<domeniu>/ | grep -i x-robots-tag`. De verificat pe server că headerul ajunge și la paginile servite de Node.js. Dacă nu ajunge, ține proba cât mai puțin și șterge-o după (vezi „După mutare”).

Lista de verificat:

- [ ] Logul de deploy se termină fără erori (`npm ci`, build-ul site-ului, build-ul adminului).
- [ ] `https://staging.<domeniu>/` se deschide, iar `/catalog` și o pagină de produs merg.
- [ ] `https://staging.<domeniu>/admin` dă pagina 404 a site-ului: adminul e doar pe subdomeniul lui.
- [ ] O poză pusă la un produs din adminul de pe `admin-staging.<domeniu>` apare pe site. După încă un deploy, poza e tot acolo.
- [ ] `https://admin-staging.<domeniu>/` trimite la „Intră în cont”, iar `/robots.txt` are `Disallow: /`.
- [ ] `npm run admin:create` dă un link; după ce pui parola, intri și vezi Acasă și meniul.
- [ ] În logul aplicației nu apare `could not determine a client IP`, iar `rate_limits` are IP-ul tău real (vezi „IP-ul vizitatorului”).
- [ ] Un al doilea deploy (fără nicio schimbare) repornește ambele aplicații și paginile merg în continuare.
- [ ] Domeniul apare „Verified” în Resend. „Am uitat parola” pe `admin-staging.<domeniu>` aduce emailul, iar emailul nu ajunge în spam.
- [ ] O cerere de probă pe `staging.<domeniu>` ajunge pe email. Întâi pune-ți în „Date de pe site” pe `admin-staging.<domeniu>` emailul tău și o adresă `@<domeniu>`, pentru că pe copie adresele pentru cereri sunt goale. Adresa de pe domeniu e drumul adevărat spre depozit: o primește mailul de pe serverul acesta. Trebuie să ajungă anunțul pentru depozit, la ambele adrese și nu în spam, și confirmarea pentru client. Apoi ștergi cererea.
- [ ] Adresele vechi: `verifica https://staging.<domeniu>` nu scrie nimic (vezi „Lista adreselor vechi”, la „Mutarea de pe WordPress”).

Dacă ceva nu merge, trimite:

1. **Logul de deploy** din Git (butonul de log de lângă repo), complet, nu doar ultimele rânduri.
2. **Logul aplicației (Passenger):** în Plesk, domeniul → **Logs**, filtrat după „passenger” sau „error”. Pe disc e de obicei în `/var/www/vhosts/system/<domeniu>/logs/` (`error_log`, `proxy_error_log`). De verificat pe server unde ajunge exact.
3. Ce scrie în browser (o captură) și adresa.
4. Rezultatul lui `/opt/plesk/node/22/bin/node -v` (sau ramura folosită) și o captură cu setările din extensia Node.js, **fără** valorile variabilelor.

Nu trimite conținutul fișierelor `.env` și nici valorile variabilelor: au parole și chei.

## Mutarea de pe WordPress

### Ce e acum pe domeniu

Văzut din afară și în Plesk, pe 10 decembrie 2026:

- **Serverul**: Plesk Obsidian 18.0.82 pe Ubuntu 24.04, cu numele `zmxserv.com`. Panoul e la `https://zmxserv.com:8443`; pe `https://<domeniu>:8443` browserul dă eroare de certificat. Pe server sunt în jur de 70 de site-uri, deci butoanele care țin de tot serverul nu se ating de aici: actualizarea Plesk, instalarea sau ștergerea versiunilor de Node, actualizarea MariaDB.
- **WordPress** 7.2, cu WooCommerce și All in One SEO, în `httpdocs` (PHP 8.3, FastCGI). Baza lui e `wp_tbntf`, în MariaDB.
- Tot în abonament, de **neatins**: subdomeniul `soft.<domeniu>` (oprit), baza MariaDB `neo_mateka_db` (17 tabele, nelegată de niciun site) și repo-ul `git/MatekaInternalApp.git` din folderul abonamentului. Par să fie aplicația internă veche (PHP). Nu țin de site-ul nou.
- **Setările domeniului**, de pus înapoi dacă te întorci (vezi „Dacă trebuie să te întorci”):
  - **Hosting Settings**: Document root `httpdocs`; Preferred domain **None**; SSL bifat; redirectul HTTP → HTTPS **nebifat**.
  - **Apache & nginx Settings**: **Proxy mode** bifat; **nginx caching** nebifat; nicio directivă în plus, nici la Apache, nici la nginx.
- Certificatul Let's Encrypt acoperă `<domeniu>`, `www.`, `webmail.` și `soft.`, se reînnoiește singur și e valabil până pe 5 februarie 2027. Pentru `admin.` și pentru probă se fac certificate noi.
- Pe domeniu nu există încă repo Git, nici sarcini programate, iar Node.js nu e pornit.
- **Backup**: serverul face zilnic, la 02:00, un backup complet (configurație și conținut), pe un FTP, cu ultimele 9 păstrate.
- **DNS-ul** e tot în Plesk-ul acesta: `ns1` și `ns2.<domeniu>` arată spre același server. **Mailul** e și el aici: MX-ul e `mail.<domeniu>`, pe același server.
- Adresa de bază e `https://<domeniu>`, fără www. Trimiterile de pe `www.` și de pe `http://` le face acum WordPress. După mutare trebuie să le facă Plesk („Seara mutării”, pasul 4).
- WordPress-ul are Google Analytics (o etichetă Google în pagină).
- Harta site-ului (`/sitemap.xml`) are 284 de adrese.
- Baza nouă nu trimite nicăieri spre WordPress. Adresele vechi ale pozelor (`/wp-content/uploads/…`) apar doar în `files.source_url`, ca istoric al fiecărei poze, iar aplicațiile nu le folosesc. Verificat local, tot pe 10 decembrie 2026.

Deci la mutare **nu se schimbă DNS-ul** și **mailul nu se atinge**. Se schimbă doar ce servește domeniul în Plesk: folderul `httpdocs` (WordPress) e înlocuit cu aplicația Node.js.

**Nu șterge domeniul, abonamentul sau WordPress-ul din Plesk.** Mailul ține de domeniu, iar WordPress-ul e drumul înapoi până se vede că site-ul nou merge (vezi „După mutare”).

### Înainte de server (o dată)

- **Resend:** faci contul și adaugi domeniul la **Domains**. Înregistrările pe care le cere (de obicei DKIM la `resend._domainkey` și, pentru subdomeniul `send`, un MX și un TXT cu SPF) se pun în Plesk: **DNS Settings** → **Add Record**, exact cum le arată Resend. SPF-ul și MX-ul domeniului nu se schimbă, așa că mailul de acum merge mai departe. Înainte de probă, domeniul trebuie să apară „Verified” în Resend.
- **Adresa de răspuns:** emailurile către clienți au ca adresă de răspuns emailul de contact din „Date de pe site”. Dacă acela e gol, clientul răspunde la `EMAIL_FROM_ADDRESS` (de exemplu `cereri@<domeniu>`). Emailul de contact trebuie completat oricum. Dacă vrei ca și răspunsurile la `cereri@` să ajungă undeva, fă-l în **Mail** ca redirecționare spre adresa depozitului.
- **Google Analytics:** folosește proprietatea GA4 de acum, ca istoricul să continue. `NEXT_PUBLIC_GA_ID` e ID-ul de măsurare `G-…`, din GA4 → Admin → Data streams, nu eticheta `GT-…` din pagina WordPress.
- **Search Console:** dacă proprietatea e verificată prin WordPress (un plugin, o etichetă în pagină sau un fișier în `httpdocs`), verificarea se pierde la mutare. Fă din timp o proprietate de tip **Domain**, verificată printr-un TXT în Plesk, la **DNS Settings**.
- **Textele legale și datele firmei:** aprobate de proprietar înainte ca site-ul să fie public. Pagina de confidențialitate are nevoie și de numele furnizorului serverului (serverul se numește `zmxserv.com`; de confirmat cine e furnizorul). SPF-ul domeniului pomenește încă `srv.ynscloud.com`, care nu mai există în DNS. Nu strică mailul, pentru că serverul e prins de `+a` și `+mx`, dar se poate scoate.

### Backup la WordPress

Înainte de primul lucru făcut pe server:

1. **Backup Manager** (din abonament) → **Back Up**: tot abonamentul (configurația, fișierele, bazele și mailul). Apoi **Download**, pe calculator. Backup Manager e la domeniu → **Dashboard** → **Backup & Restore**. Backup-ul zilnic al serverului nu îl înlocuiește pe acesta: copia descărcată e a ta și știi exact când e făcută.
2. Notează ce are WordPress-ul și n-are site-ul nou: mesaje din formularele de contact, comenzi sau clienți WooCommerce, pagini. Rămân toate în baza WordPress, care nu se șterge la mutare.

### Lista adreselor vechi

Se face **cât timp pe domeniu e încă WordPress**, pentru că după mutare harta site-ului e cea nouă. Din SSH, ca utilizatorul abonamentului (merge și local, în Git Bash):

```bash
cd /var/www/vhosts/<domeniu>
locs() { curl -sL "$1" | grep -o '<loc>[^ ]*</loc>' | sed -e 's#</\?loc>##g' -e 's#<!\[CDATA\[##' -e 's#\]\]>##'; }
locs https://<domeniu>/sitemap.xml > harta-wordpress.txt
{ grep -v '\.xml$' harta-wordpress.txt; for s in $(grep '\.xml$' harta-wordpress.txt); do locs "$s"; done; } | sort -u > adrese-wordpress.txt
wc -l adrese-wordpress.txt
```

Pe 10 decembrie 2026 ieșeau 284 de adrese. Lista de atunci e păstrată local, în `backup/adrese-wordpress-20261210.txt` (nu e în git). Fără SSH pe server, `verifica` merge și local, în Git Bash, cu lista aceasta. Verificarea, pentru orice adresă de site (pe probă și după mutare):

```bash
verifica() { sed "s#^https://<domeniu>/#$1/#" adrese-wordpress.txt | while read -r u; do c=$(curl -s -o /dev/null -L --max-redirs 5 -w '%{http_code}' "$u"); [ "$c" = 200 ] || echo "$c $u"; done; }
verifica https://staging.<domeniu>    # pe probă
verifica https://<domeniu>            # după mutare
```

Dacă nu scrie nimic, toate adresele vechi ajung la o pagină. Fiecare rând scris e o adresă care nu ajunge (`404`, de exemplu). Pentru ea se adaugă o trimitere în `apps/site/next.config.ts`, la `redirects()`.

### Adminul live, cât încă merge WordPress

Pe producție se fac secțiunile 1–5, cu două diferențe:

- extensia Node.js se pornește **doar pe `admin.`**. Pe domeniul principal nu se atinge nimic: nici Node.js, nici Document root;
- `SITE_REVALIDATE_URL` rămâne gol, în extensia adminului și în `mateka/.env` (vezi tabelul de la secțiunea 4).

Cele două sarcini programate (emailurile și ștergerea datelor vechi) se pun tot acum.

De aici se lucrează în adminul adevărat, iar totul intră direct în baza finală, fără o a doua copie:

- colegii își pun parola;
- proprietarul completează „Date de pe site”: emailul de contact, adresele pentru cereri și capitalul social;
- se pun poze la produsele care n-au.

Cererile de pe site vin în continuare pe WordPress, până la mutare.

### Seara mutării

În afara programului. Până la pasul 5, pe domeniu rămâne WordPress-ul. De la pasul 5, domeniul arată site-ul nou.

1. Pe WordPress: cererile și mesajele venite de la ultima privire se rezolvă sau se notează. După mutare, formularele WordPress nu mai sunt pe site.
2. Înainte de orice schimbare:
   - încă un backup al WordPress-ului (ca la „Backup la WordPress”);
   - verifică că `adrese-wordpress.txt` există (vezi „Lista adreselor vechi”);
   - verifică (sau fă capturi) că setările domeniului principal sunt încă cele de la „Ce e acum pe domeniu”. Dacă s-a schimbat ceva între timp, notează noile valori: pe ele le pui înapoi.
3. Git → **Deploy now**: un build proaspăt, cu datele de acum. Logul trebuie să se termine fără erori.
4. Pe domeniul principal, în Plesk:
   - **Hosting Settings** → **Preferred domain**: `<domeniu>`, fără www;
   - redirectul **Permanent SEO-safe 301 redirect from HTTP to HTTPS** bifat (la **Hosting Settings** sau la **SSL/TLS Certificates**, după versiunea de Plesk);
   - **Apache & nginx Settings** → **Additional nginx directives**: `passenger_min_instances 1;` (sau varianta pentru Apache, după cum a ieșit pe probă; vezi secțiunea 4). Pe 10 decembrie 2026 nu erau directive pentru WordPress și **nginx caching** era nebifat. Dacă între timp a apărut ceva, se scoate: site-ul își face singur cache-ul.
   - Ambele trimiteri (de pe `www.` și de pe `http://`) trebuie pornite acum, pentru că până acum le făcea WordPress-ul.
5. Extensia Node.js pe domeniul principal: câmpurile și variabilele de la secțiunea 4, apoi **Enable Node.js** și **Restart App**. Din clipa asta, domeniul arată site-ul nou.
6. La admin: `SITE_REVALIDATE_URL=https://<domeniu>/api/revalidate`, în extensia de la `admin.` și în `mateka/.env`, apoi **Restart App** la admin. De acum, ce se schimbă în admin ajunge pe site pe loc. Ce s-a schimbat între pasul 3 și acum apare singur, în cel mult 5 minute.
7. Verificări:
   - prima pagină, `/catalog`, o pagină de produs și pozele se deschid;
   - `curl -s https://<domeniu>/ | grep -c wp-content` scrie `0`, deci nu mai răspunde WordPress-ul;
   - `curl -s https://<domeniu>/sitemap.xml | grep -c localhost` scrie `0`;
   - `curl -sI http://<domeniu>/` și `curl -sI https://www.<domeniu>/` dau `301` spre `https://<domeniu>/`. Dacă nu dau, cele două setări de la pasul 4 nu ajung la aplicația Node.js. Atunci, la același **Additional nginx directives**, adaugă:
     ```nginx
     if ($scheme = http) { return 301 https://<domeniu>$request_uri; }
     if ($host = www.<domeniu>) { return 301 https://<domeniu>$request_uri; }
     ```
     Let's Encrypt urmează trimiterea spre https, deci reînnoirea certificatului ar trebui să meargă și cu primul rând. De verificat pe server, cu o reînnoire manuală din **SSL/TLS Certificates** după ce adaugi rândurile.
   - `verifica https://<domeniu>` (vezi „Lista adreselor vechi”) nu scrie nimic;
   - o cerere de probă pe site, cu datele tale: ajung anunțul la depozit și confirmarea la tine. Apoi ștergi din admin cererea și clientul făcut de ea;
   - după ce accepți cookie-urile pe site, vizita apare în GA4, la **Realtime**.
8. Search Console → **Sitemaps**: trimite `https://<domeniu>/sitemap.xml`. Scoate sitemap-urile vechi ale WordPress-ului (`page-sitemap.xml`, `product-sitemap.xml` și celelalte), dacă erau trimise.

### Dacă trebuie să te întorci

1. Extensia Node.js pe domeniul principal → **Disable Node.js**.
2. **Hosting Settings** → **Document root** înapoi la `httpdocs` (sau la ce ai notat în seara mutării, la pasul 2). De verificat pe server dacă Plesk îl pune singur înapoi la pasul 1.
3. **Apache & nginx Settings**: directivele în plus se scot (pe 10 decembrie 2026 nu era niciuna), **nginx caching** rămâne nebifat, **Proxy mode** rămâne bifat.

WordPress-ul revine cum era: fișierele și baza lui n-au fost atinse. Preferred domain și redirectul spre https pot rămâne, pentru că fac același lucru ca WordPress-ul. Cererile trimise pe site-ul nou între timp rămân în admin.

### După mutare

- Timp de două săptămâni, urmărește Search Console → **Pages** → „Not found (404)” și logul aplicației. Pentru adresele vechi care lipsesc se adaugă trimiteri în `apps/site/next.config.ts`.
- Pozele de pe WordPress (`/wp-content/uploads/…`) dau 404 după mutare, de exemplu cele din Google Images. Dacă în Search Console apar multe, ele se pot trimite la `/poze/<id>`: legătura dintre adresa veche și poza nouă e în `files.source_url`. Pentru asta trebuie scris puțin cod.
- WordPress-ul rămâne oprit și neatins una-trei luni. Apoi faci un ultim backup (descărcat) și îl ștergi. Domeniul și abonamentul rămân.
  - **Nu cu „Uninstall WordPress” din WP Toolkit.** După schimbarea Document root, WP Toolkit mută singur evidența WordPress-ului pe noul folder (`/mateka/apps/site/public`) și îl arată ca „Broken WordPress site”. „Uninstall” ar șterge acolo, adică fișierele site-ului nou. Văzut pe 10 decembrie 2026.
  - Cum se face: **Detach from WP Toolkit** (nu șterge nimic), apoi baza WordPress-ului din **Databases** → coșul de gunoi, apoi conținutul din `httpdocs` din SSH: `find httpdocs -mindepth 1 -delete`. Folderul `httpdocs` rămâne, gol.
  - Pe 11 decembrie 2026, la cererea proprietarului, WordPress-ul a fost șters așa chiar în seara mutării: `wp_tbntf` și `httpdocs` (1,1 GB). Copia lui rămâne doar în backup-ul de noapte al serverului (ultimele 9 zile). Folderul `wordpress-backups` din abonament (backup-uri WordPress din 2023) n-a fost atins.
- Proba se șterge după ce mutarea a mers: subdomeniile `staging.` și `admin-staging.`, baza lor și folderele `mateka-staging` și `STORAGE_DIR`-ul probei.
- **Backup:** serverul face deja, zilnic la 02:00, un backup complet pe un FTP (vezi „Ce e acum pe domeniu”). Ar trebui să prindă baza Postgres, `storage/`, `mateka/` cu cele două `.env` și mailul. După primul backup de după deploy, verifică în **Backup Manager** că baza Postgres a abonamentului apare în el.
