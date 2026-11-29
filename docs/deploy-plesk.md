# Deploy pe Plesk

Ghid pas cu pas pentru cele două aplicații din repo: site-ul (`apps/site`) pe domeniul principal și adminul nou (`apps/admin`) pe `admin.`. Amândouă rulează din aceeași copie a repo-ului, cu extensia Node.js din Plesk (Passenger).

Ce scrie „de verificat pe server” n-a putut fi încercat de pe calculatorul local. Dacă pe server e altfel, se corectează aici.

În exemple, `<domeniu>` e domeniul abonamentului (de exemplu `matekaprodistribution.ro`).

## Ce trebuie să existe

- Extensiile **Git** și **Node.js** în Plesk.
- Node.js instalat din Plesk, cel puțin `22.23.5` pe ramura 22 sau `24.22.3` pe ramura 24 (cerința Payload). Versiunea exactă se vede cu `/opt/plesk/node/22/bin/node -v` (sau `/24/`). De verificat pe server.
- Baza Postgres a site-ului (cea de acum, a Payload), cu `DATABASE_URL`-ul ei.
- Utilizatorul de sistem al abonamentului are acces la shell (`/bin/bash`, nu „chrooted”), ca acțiunile de deploy să vadă `/opt/plesk/node`. De verificat pe server.

## 1. Subdomeniul `admin.`

Websites & Domains → **Add Subdomain** → `admin`, în **același abonament** cu site-ul. Așa ambele aplicații au același utilizator de sistem și văd aceleași fișiere. Rădăcina documentului o setăm la pasul 4.

## 2. Repo-ul, cu extensia Git

Pe domeniul principal: **Git** → **Add Repository**.

- **Remote repository URL:** adresa repo-ului (dacă e privat, Plesk arată o cheie SSH publică: se adaugă în GitHub ca „Deploy key”, doar citire).
- **Deployment path:** un folder în afara `httpdocs`, de exemplu `mateka` (adică `/var/www/vhosts/<domeniu>/mateka`).
- **Deployment mode:** manual la început; automat după ce proba merge.

Fișierele care nu sunt în git (`node_modules`, build-urile, `apps/site/.env`, `apps/site/media`, `apps/site/uploads`) rămân pe loc la fiecare deploy. De verificat pe server, la primul deploy după ce ai încărcat o poză.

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
- `npm run db:migrate` e pentru baza nouă a adminului. Deocamdată doar scrie că nu există migrări.
- `touch .../tmp/restart.txt` îi spune lui Passenger să repornească aplicația la următoarea cerere.
- Comenzile ar trebui să ruleze din folderul de deploy (`mateka`). De verificat pe server: dacă `npm ci` nu găsește `package.json`, adaugă la început `cd /var/www/vhosts/<domeniu>/mateka`.

### Variabilele site-ului la build

Build-ul site-ului are nevoie de variabile: `DATABASE_URL` și `PAYLOAD_SECRET` (Payload citește baza când pregătește paginile și rulează migrările care lipsesc), plus `NEXT_PUBLIC_*`, care intră în cod la build.

Variabilele puse în extensia Node.js ajung la aplicația pornită, dar, după știința noastră, **nu** și în shell-ul acțiunilor de deploy. De verificat pe server. Dacă build-ul se plânge că lipsește `DATABASE_URL` sau `PAYLOAD_SECRET`:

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

**Custom environment variables:** `DATABASE_URL`, `PAYLOAD_SECRET`, `NEXT_PUBLIC_SERVER_URL` (`https://<domeniu>`), `RESEND_API_KEY`, `EMAIL_FROM_ADDRESS`, `EMAIL_FROM_NAME` și, dacă sunt folosite, `NEXT_PUBLIC_GA_ID`, `NEXT_PUBLIC_CLARITY_ID`, `CLIENT_IP_HEADER`. Ce înseamnă fiecare scrie în `apps/site/.env.example`. Fără `SKIP_PROD_MIGRATIONS`.

Pe `admin.<domeniu>`:

| Câmp | Valoare |
|---|---|
| Node.js version | aceeași ca la site |
| Document root | `/mateka/apps/admin/public` |
| Application mode | production |
| Application root | `/mateka/apps/admin` |
| Application startup file | `server.cjs` |

Adminul nu are încă variabile. Când va avea (baza nouă, login), se pun tot aici.

Pentru ambele:

- **Nu apăsa „NPM install” din extensie.** Ar instala separat în `apps/site` sau `apps/admin`. Dependențele se instalează doar de la rădăcină, cu `npm ci`, din acțiunile de deploy.
- `server.cjs` e un server Next mic, pentru că Passenger pornește un fișier și nu poate da argumente la `next start`. Portul îl alege Passenger.
- Folderele `apps/site/media` (pozele din Payload) și `apps/site/uploads` (fișierele de la clienți) stau în copia repo-ului, în afara git-ului. Intră în backup împreună cu baza de date.

## 5. Primul deploy

1. Git → **Deploy now**. Urmărește logul până la capăt: `npm ci` și cele două build-uri trebuie să se termine fără `ERR!`.
2. În extensia Node.js, pe fiecare domeniu: **Restart App**.
3. Deschide site-ul și `admin.<domeniu>`.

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
- [ ] `https://admin-staging.<domeniu>/` arată „Adminul nou Mateka e în lucru.”, iar `/robots.txt` are `Disallow: /`.
- [ ] Un al doilea deploy (fără nicio schimbare) repornește ambele aplicații și paginile merg în continuare.

Dacă ceva nu merge, trimite:

1. **Logul de deploy** din Git (butonul de log de lângă repo), complet, nu doar ultimele rânduri.
2. **Logul aplicației (Passenger):** în Plesk, domeniul → **Logs**, filtrat după „passenger” sau „error”. Pe disc e de obicei în `/var/www/vhosts/system/<domeniu>/logs/` (`error_log`, `proxy_error_log`). De verificat pe server unde ajunge exact.
3. Ce scrie în browser (o captură) și adresa.
4. Rezultatul lui `/opt/plesk/node/22/bin/node -v` (sau ramura folosită) și o captură cu setările din extensia Node.js, **fără** valorile variabilelor.

Nu trimite conținutul fișierelor `.env` și nici valorile variabilelor: au parole și chei.
