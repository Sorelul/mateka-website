# Deploy pe Plesk

Ghid pas cu pas pentru cele două aplicații din repo: site-ul (`apps/site`) pe domeniul principal și adminul nou (`apps/admin`) pe `admin.`. Amândouă rulează din aceeași copie a repo-ului, cu extensia Node.js din Plesk (Passenger).

Ce scrie „de verificat pe server” n-a putut fi încercat de pe calculatorul local. Dacă pe server e altfel, se corectează aici.

În exemple, `<domeniu>` e domeniul abonamentului (de exemplu `matekaprodistribution.ro`).

## Ce trebuie să existe

- Extensiile **Git** și **Node.js** în Plesk.
- Node.js instalat din Plesk, cel puțin `22.23.5` pe ramura 22 sau `24.22.3` pe ramura 24 (cerința Payload). Versiunea exactă se vede cu `/opt/plesk/node/22/bin/node -v` (sau `/24/`). De verificat pe server.
- Baza Postgres a Payload, cu `DATABASE_URL`-ul ei. Mai trebuie doar până la copierea finală a datelor (`docs/admin-nou/copiere.md`); după aceea Payload se scoate.
- Baza nouă (local îi spunem `mateka_app`), cu utilizatorul ei. Din Plesk: **Databases** → **Add Database**. Din ea citesc și adminul, și site-ul (la site, prin `NEW_DATABASE_URL`). Nu se folosește baza Payload.
- **Înainte de primul build al site-ului**, baza nouă trebuie să fie migrată și umplută (copierea din Payload). Site-ul își pregătește paginile din ea la build: pe o bază goală, build-ul iese cu un catalog gol, care rămâne până la următorul anunț de la admin sau cel mult 5 minute.
- Utilizatorul de sistem al abonamentului are acces la shell (`/bin/bash`, nu „chrooted”), ca acțiunile de deploy să vadă `/opt/plesk/node`. De verificat pe server.

## 1. Subdomeniul `admin.`

Websites & Domains → **Add Subdomain** → `admin`, în **același abonament** cu site-ul. Așa ambele aplicații au același utilizator de sistem și văd aceleași fișiere. Rădăcina documentului o setăm la pasul 4.

## 2. Repo-ul, cu extensia Git

Pe domeniul principal: **Git** → **Add Repository**.

- **Remote repository URL:** adresa repo-ului (dacă e privat, Plesk arată o cheie SSH publică: se adaugă în GitHub ca „Deploy key”, doar citire).
- **Deployment path:** un folder în afara `httpdocs`, de exemplu `mateka` (adică `/var/www/vhosts/<domeniu>/mateka`).
- **Deployment mode:** manual la început; automat după ce proba merge.

Fișierele care nu sunt în git (`node_modules`, build-urile, `.env` de la rădăcină, `apps/site/.env`, `apps/site/media`, `apps/site/uploads`) rămân pe loc la fiecare deploy. De verificat pe server, la primul deploy după ce ai încărcat o poză.

## 3. Acțiunile de după deploy

În setările repo-ului: **Enable additional deployment actions**, cu:

```bash
export PATH=/opt/plesk/node/22/bin:$PATH
npm ci --include=dev
npm run db:migrate
npm run build -w @mateka/site
npm run build -w @mateka/admin
mkdir -p apps/site/tmp apps/admin/tmp
touch apps/site/tmp/restart.txt apps/admin/tmp/restart.txt
```

- Prima linie pune Node-ul din Plesk înaintea celui de sistem. Verifică numele folderului (`ls /opt/plesk/node/`) și folosește aceeași ramură (22 sau 24) ca în extensia Node.js.
- `npm ci` rulează o singură dată, de la rădăcină, pentru toate aplicațiile. `--include=dev` e necesar: build-ul are nevoie de TypeScript și Tailwind.
- `npm run db:migrate` aplică migrările bazei noi a adminului (`packages/db/migrations`, cu drizzle-kit). Rulează doar aici, explicit, niciodată la pornirea aplicației. Are nevoie de `DATABASE_URL`, din `.env`-ul de la rădăcină (mai jos).
- `touch .../tmp/restart.txt` îi spune lui Passenger să repornească aplicația la următoarea cerere.
- Comenzile ar trebui să ruleze din folderul de deploy (`mateka`). De verificat pe server: dacă `npm ci` nu găsește `package.json`, adaugă la început `cd /var/www/vhosts/<domeniu>/mateka`.

### `.env` la rădăcină, pentru `npm run db:migrate` și admin

Variabilele din extensia Node.js nu ajung în shell-ul acțiunilor de deploy (vezi mai jos), deci `npm run db:migrate` nu le vede. O singură dată, din File Manager sau SSH:

- creează `mateka/.env` (la rădăcina copiei, lângă `package.json`), după modelul din `.env.example`, cu cel puțin `DATABASE_URL` (baza nouă). Poți pune acolo toate variabilele adminului: `next.config.ts` al adminului îl citește și el;
- pune-i drepturi `600` (`chmod 600 mateka/.env`): îl citește doar utilizatorul abonamentului;
- nu e în git, deci deploy-ul nu îl atinge.

La pornire, valorile din extensie au prioritate față de cele din `.env`.

### Variabilele site-ului la build

Build-ul site-ului are nevoie de variabile:
- `NEW_DATABASE_URL`: paginile (prima pagină, catalogul, contactul, sitemap-ul) se pregătesc din baza nouă la build. Fără ea, build-ul se oprește;
- `DATABASE_URL` și `PAYLOAD_SECRET`, cât timp Payload e încă în site (rulează migrările lui care lipsesc);
- `NEXT_PUBLIC_*`, care intră în cod la build.

Variabilele puse în extensia Node.js ajung la aplicația pornită, dar, după știința noastră, **nu** și în shell-ul acțiunilor de deploy. De verificat pe server. Dacă build-ul se plânge că lipsește `NEW_DATABASE_URL`, `DATABASE_URL` sau `PAYLOAD_SECRET`:

- creează o dată, din File Manager sau SSH, fișierul `mateka/apps/site/.env`, cu aceleași valori ca în extensie (model: `apps/site/.env.example`);
- pune-i drepturi `600` (îl citește doar utilizatorul abonamentului);
- nu e în git, deci deploy-ul nu îl atinge.

La pornire, valorile din extensie au prioritate față de cele din `.env`.

**`SKIP_PROD_MIGRATIONS` nu se pune niciodată pe server**, nici în extensie, nici în `.env`. Pe server, migrările Payload trebuie să ruleze.

Build-ul site-ului cere până la 4 GB de memorie (`--max-old-space-size=4096`). Dacă serverul are mai puțin, build-ul se oprește cu „Killed” sau „heap out of memory”. De verificat pe server.

## 4. Extensia Node.js, pentru fiecare domeniu

Pe domeniul principal (site-ul):

| Câmp | Valoare |
|---|---|
| Node.js version | aceeași ramură ca în acțiunile de deploy |
| Package manager | npm |
| Document root | `/mateka/apps/site/public` |
| Application mode | production |
| Application root | `/mateka/apps/site` |
| Application startup file | `server.cjs` |

**Custom environment variables** (ce înseamnă fiecare scrie în `apps/site/.env.example`; fără `SKIP_PROD_MIGRATIONS`):

| Variabilă | Valoare |
|---|---|
| `NEW_DATABASE_URL` | baza nouă, aceeași ca `DATABASE_URL` de la admin |
| `DATABASE_URL`, `PAYLOAD_SECRET` | baza și cheia Payload, doar până la scoaterea Payload |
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
De verificat pe server, cu `passenger-status`, câte procese are site-ul. Plesk poate să nu lase directiva aici; atunci rămâne plasa de 5 minute.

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
| `DATABASE_URL` | baza nouă (nu cea a Payload) |
| `BETTER_AUTH_SECRET` | un șir aleator de cel puțin 32 de caractere, doar al adminului: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`. Lipsă sau mai scurt, adminul nu pornește |
| `BETTER_AUTH_URL` | `https://admin.<domeniu>`, exact cum apare în browser. Pe https, cookie-urile de login sunt `Secure`; pe http adminul nu pornește |
| `STORAGE_DIR` | `/var/www/vhosts/<domeniu>/storage` (cale absolută, în afara copiei repo-ului; folderul se creează o dată, cu proprietarul abonamentului) |
| `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` | ca la site. **Fără cheie, pe server emailurile nu pleacă deloc**: în log apar doar destinatarul, subiectul și un avertisment, nu și linkul (logurile le pot citi și alții). Deci „Am uitat parola” și linkurile pentru colegi noi au nevoie de Resend; primul administrator își ia linkul din terminal, de la `npm run admin:create` |
| `SITE_REVALIDATE_URL`, `REVALIDATE_SECRET` | `https://<domeniu>/api/revalidate` și secretul comun cu site-ul (un șir aleator, același în ambele locuri) |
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
- Pozele și fișierele de la clienți stau în `STORAGE_DIR` și intră în backup împreună cu baza nouă. Folderele `apps/site/media` și `apps/site/uploads` sunt ale Payload: rămân doar până la copierea finală.

### Emailurile care n-au plecat pe loc (sarcină programată)

Emailurile pentru o cerere nouă (anunțul pentru depozit, confirmarea pentru client) și anunțurile către site trec prin coada `outbox`. Pleacă imediat, iar ce nu merge (Resend nu răspunde, lipsește cheia) se reîncearcă de aici. O dată, pe domeniul principal: **Scheduled Tasks** → **Add Task** → **Run a command**, la fiecare 5 minute (`*/5 * * * *`):

```bash
cd /var/www/vhosts/<domeniu>/mateka && PATH=/opt/plesk/node/22/bin:$PATH npm run outbox:drain
```

Sarcina citește `mateka/.env` de la rădăcină (nu vede variabilele din extensie), deci acolo trebuie să fie și `RESEND_API_KEY`, `EMAIL_FROM_*`, `STORAGE_DIR` (pentru poza atașată), `SITE_REVALIDATE_URL` și `REVALIDATE_SECRET`. Două rulări în același timp nu trimit nimic de două ori. Scrie la fiecare rulare câte a trimis; „Așteaptă cheia Resend” înseamnă că lipsește `RESEND_API_KEY`.

## 5. Primul deploy

1. Git → **Deploy now**. Urmărește logul până la capăt: `npm ci`, migrările și cele două build-uri trebuie să se termine fără `ERR!`.
2. În extensia Node.js, pe fiecare domeniu: **Restart App**.
3. Deschide site-ul și `admin.<domeniu>` (trebuie să apară pagina „Intră în cont”).

### Primul administrator

Adminul nu are înregistrare publică. Primul cont se face din SSH, din folderul de deploy:

```bash
cd /var/www/vhosts/<domeniu>/mateka
export PATH=/opt/plesk/node/22/bin:$PATH
npm run admin:create -- --email nume@exemplu.ro --name "Nume"
```

Comanda citește `mateka/.env` (are nevoie și de `BETTER_AUTH_URL` și `BETTER_AUTH_SECRET`, aceleași ca în extensie), face contul (activ, administrator, fără parolă) și scrie în terminal un link de unde omul își pune parola, bun 24 de ore și o singură dată. Cu `RESEND_API_KEY`, linkul pleacă și pe email. Ceilalți colegi se adaugă apoi din admin, la Echipa. Linkul nu se scrie niciodată în logul aplicației.

La deploy-urile următoare repornirea se face singură (`tmp/restart.txt`).

## Proba (etapa 0)

Se face întâi pe subdomenii de test, nu pe site-ul live. De exemplu:

- `staging.<domeniu>` pentru site și `admin-staging.<domeniu>` pentru admin, ambele în același abonament;
- un folder de deploy separat (`mateka-staging`);
- o bază Postgres separată, nu cea live. La prima pornire, Payload creează singur tabelele. Datele se aduc după aceea, ca în `apps/site/README.md`.

Lista de verificat:

- [ ] Logul de deploy se termină fără erori (`npm ci`, build-ul site-ului, build-ul adminului).
- [ ] `https://staging.<domeniu>/` se deschide, iar `/catalog` și o pagină de produs merg.
- [ ] `https://staging.<domeniu>/admin` arată login-ul Payload și te poți loga.
- [ ] O poză încărcată din adminul Payload apare pe site. După încă un deploy, poza e tot acolo.
- [ ] `https://admin-staging.<domeniu>/` trimite la „Intră în cont”, iar `/robots.txt` are `Disallow: /`.
- [ ] `npm run admin:create` dă un link; după ce pui parola, intri și vezi Acasă și Furnizori.
- [ ] În logul aplicației nu apare `could not determine a client IP`, iar `rate_limits` are IP-ul tău real (vezi „IP-ul vizitatorului”).
- [ ] Un al doilea deploy (fără nicio schimbare) repornește ambele aplicații și paginile merg în continuare.

Dacă ceva nu merge, trimite:

1. **Logul de deploy** din Git (butonul de log de lângă repo), complet, nu doar ultimele rânduri.
2. **Logul aplicației (Passenger):** în Plesk, domeniul → **Logs**, filtrat după „passenger” sau „error”. Pe disc e de obicei în `/var/www/vhosts/system/<domeniu>/logs/` (`error_log`, `proxy_error_log`). De verificat pe server unde ajunge exact.
3. Ce scrie în browser (o captură) și adresa.
4. Rezultatul lui `/opt/plesk/node/22/bin/node -v` (sau ramura folosită) și o captură cu setările din extensia Node.js, **fără** valorile variabilelor.

Nu trimite conținutul fișierelor `.env` și nici valorile variabilelor: au parole și chei.
