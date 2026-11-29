# Copierea datelor din Payload în baza nouă (istoric)

> **Document istoric.** Copierea finală s-a făcut, iar Payload a fost scos din repo în valul 3, cu tot cu scriptul de copiere. Codul (`apps/site/src/seed/copy-to-new-db.ts`, `apps/site/src/seed/copy/`) și scriptul `copy:new-db` se găsesc în istoricul git, la commitul `17281ff`. Variabilele de mai jos (`NEW_DATABASE_URL`, `PAYLOAD_SECRET`, `SKIP_PROD_MIGRATIONS`) nu mai există. Site-ul și adminul citesc acum aceeași bază, din `DATABASE_URL`.
>
> Baza de pe server se umple acum din copia bazei locale (`pg_dump` local, `pg_restore` pe server), plus folderul `storage/`: vezi [deploy-plesk.md](../deploy-plesk.md), „Primul deploy”.

Scriptul `npm run copy:new-db` (din `apps/site`) citește tot ce e în Payload și scrie în baza nouă (`mateka_app` pe server). Pozele și fișierele merg în `STORAGE_DIR`. Ce devine fiecare câmp e în [schema.md](schema.md), la „Din Payload în baza nouă”.

Codul: `apps/site/src/seed/copy-to-new-db.ts` și `apps/site/src/seed/copy/`.

## Pe scurt

| Comanda | Ce face |
|---|---|
| `npm run copy:new-db` | **Proba** (implicit): citește, transformă și numără. Nu scrie nimic, nici în bază, nici pe disc. |
| `npm run copy:new-db -- --write` | Copierea completă. Se poate relua: a doua rulare nu schimbă nimic. |
| `npm run copy:new-db -- --write --delta` | Doar clienții și cererile noi sau schimbate în Payload, cu fișierele lor și conturile care lipsesc. **Nu atinge catalogul, pozele de produs (media) și datele de pe site.** |
| `npm run copy:new-db -- --write --only=products,files` | Doar unele entități: `users, files, categories, brands, suppliers, products, customers, requests, settings`. |
| `npm run copy:new-db -- --write --keep-admin=requests:12,customers:3` | Rezolvă conflictele date în favoarea adminului nou (vezi „Conflictele”). |

- **`--` înainte de opțiuni e obligatoriu.** Fără el, npm păstrează opțiunile pentru el (`npm run copy:new-db --write` nu trimite `--write`), iar scriptul se oprește cu „Pune `--` înainte de opțiuni”.
- Un argument necunoscut oprește scriptul înainte să atingă ceva. `--write` și `--dry-run` nu merg împreună.
- Pe disc, scriptul pornește din `apps/site`: folderele Payload (`media/`, `uploads/quote-attachments/`, `uploads/customer-files/`) sunt căutate de acolo.

## Siguranța

- **Baza Payload doar se citește.**
  - Scriptul pune singur `NODE_ENV=production` și `SKIP_PROD_MIGRATIONS=1`, deci Payload nu împinge schema și nu rulează migrări.
  - Conexiunea la Payload se deschide cu `default_transaction_read_only=on`. După pornire, scriptul verifică `show transaction_read_only` și se oprește dacă nu e `on`.
  - Refuză să pornească dacă `PAYLOAD_DROP_DATABASE` e pus în mediu, cu orice valoare.
  - Din Payload se folosesc doar `find`, `findGlobal` și `findVersions`.
- **Ținta nu poate fi baza Payload.** Scriptul refuză dacă `NEW_DATABASE_URL` arată spre o bază numită `mateka`, spre aceeași bază ca `DATABASE_URL` sau spre o bază cu tabelul `payload_migrations`. Refuză și o bază nouă nemigrată.
- **O singură copiere odată.** Scriptul ia lacătul `pg_try_advisory_lock(7302026)` pe baza nouă toată rularea. Dacă îl ține altă rulare, se oprește cu „Rulează deja o copiere.”
- **Scrierea e condiționată.** Un rând se suprascrie doar dacă e încă versiunea citită la începutul rulării (aceeași `version`, același `updatedAt`). Altfel e conflict: „schimbat chiar acum în admin”. Rulează din nou.
- **Fișierele de pe disc nu se suprascriu niciodată** (scriere `wx`, drepturi `640`).
- **Fără date personale în ce afișează scriptul**: doar id-uri, numere și motive. Erorile Postgres apar doar cu codul și constrângerea, cele de disc doar cu codul (fără cale).

## Registrul copierii și ce se face cu fiecare rând

Fiecare document copiat are un rând în `legacy_copy_rows`, scris în aceeași tranzacție cu rândul din baza nouă:
- colecția Payload și id-ul de acolo;
- id-ul din baza nouă;
- `sourceUpdatedAt`: versiunea din Payload care a ajuns.

Un rând din baza nouă e **„lucrat în adminul nou”** dacă îndeplinește oricare dintre condițiile:
- are `version` > 1;
- are un `updatedAt` mai nou decât în Payload;
- are rânduri în istoric (`audit_log`, unde scrie orice schimbare din admin);
- e o cerere sau un client cu note, fișiere, rânduri sau oferte adăugate acolo;
- e rândul cu datele de pe site și are `updatedById`.

| Baza nouă | Registru | Ce face | În tabel |
|---|---|---|---|
| lipsește | nu are | îl adaugă | Noi |
| lipsește | are | nimic: a fost șters (sau unit) în adminul nou, nu se adaugă la loc | Șterse în admin |
| același id, altă dată de creare | – | nimic: e alt lucru cu același id | Sărite (eroare) |
| neatins, același `updatedAt` | – | neschimbat (la rularea completă se rescrie identic, la delta se sare) | Neschimb. |
| neatins, Payload mai nou | – | îl actualizează | Actualiz. |
| lucrat în admin | Payload ≤ versiunea din registru | nimic: rămâne cum l-a lăsat echipa | Păstrate |
| lucrat în admin | Payload mai nou decât registrul | nimic: **conflict**, apare la fiecare rulare până îl rezolvă un om | Conflicte |
| lucrat în admin | nu are | nimic: conflict, „copiat înainte de registru; copiază din nou pe o bază goală” | Conflicte |

Câteva cazuri speciale:
- **Fișierele** nu au dată de schimbare. Un fișier copiat se actualizează doar dacă documentul lui din Payload e mai nou decât registrul. Altfel, un rând diferit (de exemplu textul alternativ schimbat în admin) rămâne („Păstrate”).
  - Octeții se compară cu sha256.
  - Un fișier înlocuit în Payload sub același id se scrie sub o cheie nouă. Cel vechi se șterge abia după ce tranzacția s-a salvat.
  - Un fișier șters în adminul nou nu se mai copiază.
- **O cerere al cărei client** a fost șters sau unit în adminul nou (e în registru, rândul lipsește):
  - la actualizare, cererea își păstrează clientul de acum din baza nouă;
  - o cerere nouă intră fără client, cu „De verificat”.
- **O cerere al cărei client nu s-a copiat** (fără registru) e eroare și se sare. Nu primește rând în registru, deci se reîncearcă la rularea următoare.
- **Rulările** se notează în `legacy_copy_runs`, ca istoric. „Încheiată” (`finishedAt`) înseamnă fără erori și cu verificările trecute. Proba nu notează nimic.

## Conflictele

Un conflict înseamnă că același lucru a fost schimbat și în adminul nou, și în Payload după ultima copiere. Copierea nu alege. Registrul nu înaintează, deci conflictul apare la fiecare rulare (cod de ieșire 2) până îl rezolvă un om:
1. Deschide rândul în adminul nou și compară-l cu cel din adminul vechi (Payload).
2. Dacă e ceva de luat din Payload, scrie-l **de mână în adminul nou**. Copierea nu suprascrie niciodată o schimbare din admin.
3. Apoi spune copierii că varianta din admin e cea bună: `npm run copy:new-db -- --write --keep-admin=requests:12` (entitatea și id-ul din lista de conflicte; mai multe, cu virgulă). Registrul trece la versiunea de acum din Payload, fără copiere. De acum rândul apare la „Păstrate”.

`--keep-admin` merge doar cu `--write` și doar pentru entitățile copiate la rularea asta. Un id care nu există în Payload e eroare.

## Înainte de orice rulare cu `--write`: copii de siguranță

Ambele baze și folderul de fișiere. Copierea nu scrie în Payload, dar copia ei e ieftină și te scapă de griji.

Local (Docker):

```sh
mkdir -p backup
STAMP=$(date +%F-%H%M)
docker exec mateka-postgres-1 pg_dump -U mateka -Fc mateka     > backup/mateka-$STAMP.dump
docker exec mateka-postgres-1 pg_dump -U mateka -Fc mateka_app > backup/mateka_app-$STAMP.dump
tar -czf backup/storage-$STAMP.tgz -C "$(dirname "$STORAGE_DIR")" "$(basename "$STORAGE_DIR")"
```

Pe server (Plesk, SSH, ca utilizatorul abonamentului; utilizatorul și parola Postgres din panou):

```sh
mkdir -p ~/backup
STAMP=$(date +%F-%H%M)
pg_dump -h localhost -U <utilizator_db> -Fc mateka     > ~/backup/mateka-$STAMP.dump
pg_dump -h localhost -U <utilizator_db> -Fc mateka_app > ~/backup/mateka_app-$STAMP.dump
tar -czf ~/backup/storage-$STAMP.tgz -C /var/www/vhosts/matekaprodistribution.ro storage
```

## Migrările bazei noi (separat, într-un terminal nou)

Baza nouă trebuie adusă la zi înainte de copiere. Fă asta **într-un terminal nou, fără variabilele exportate pentru copiere**, ca nu cumva `DATABASE_URL` să arate spre Payload:

```sh
cd /var/www/vhosts/matekaprodistribution.ro/<repo>
DATABASE_URL='postgres://…/mateka_app' npm run db:migrate
```

`packages/db/drizzle.config.ts` refuză oricum o bază numită `mateka` sau aceeași bază ca `DATABASE_URL` din `apps/site/.env`.

## Rularea pe server (SSH, ca utilizatorul abonamentului)

Rulează scriptul ca utilizatorul de sistem al abonamentului Plesk, **nu ca root**: fișierele se scriu cu drepturi `640`, iar site-ul și adminul trebuie să le poată citi.

```sh
cd /var/www/vhosts/matekaprodistribution.ro/<repo>/apps/site

# Payload: baza lui și cheia lui (fără PAYLOAD_SECRET, Payload nu pornește). Din apps/site/.env sau,
# dacă sunt puse doar în extensia Node.js din Plesk, de mână:
export DATABASE_URL='postgres://…/mateka'
export PAYLOAD_SECRET='…'
# Baza nouă (migrată, vezi mai sus) și folderul de fișiere al adminului:
export NEW_DATABASE_URL='postgres://…/mateka_app'
export STORAGE_DIR=/var/www/vhosts/matekaprodistribution.ro/storage

npm run copy:new-db                  # proba: numerele și problemele, fără scriere
npm run copy:new-db -- --write       # copierea
```

## Trecerea, pas cu pas

1. **Repetiția.** Rulezi copierea completă (`--write`) cât site-ul și adminul vechi merg normal. Verifici (vezi mai jos) și o poți relua de câte ori vrei.
2. **Îngheți adminul vechi**, ca nimeni să nu mai schimbe nimic în Payload. Variante:
   - în Plesk, la domeniul principal, „Additional nginx directives”: `location ^~ /admin { return 503; }`;
   - sau dezactivezi conturile din adminul vechi (de mână, în Payload, „Cont activ”).

   Formularul de pe site merge mai departe: cererile noi intră tot în Payload.
3. **Copierea finală, completă**: `npm run copy:new-db -- --write`. Primul administrator (`npm run admin:create`) poate fi făcut înainte sau după. Dacă are același email ca un cont din Payload, contul lui rămâne, iar notele colegului se leagă de el. Contul Payload apare atunci la „Sărite”, cu avertisment, nu cu eroare.
4. **Site-ul trece pe baza nouă** (lane E, mai târziu).
5. **`--write --delta`**, pentru cererile venite prin formularul vechi între pașii 3 și 4. Delta copiază doar clienți, cereri, fișierele lor și conturile noi. **Nu atinge catalogul, pozele de produs și datele de pe site**, care oricum nu s-au schimbat (adminul vechi era înghețat).
6. **Abia acum începe echipa să lucreze în adminul nou.** Fiecare coleg primește „Trimite-i link să-și pună parola”: parolele din Payload nu se copiază.

La prima copiere a fiecărei entități, numerotarea din baza nouă sare cu 1000 peste cel mai mare id din Payload: la produse, categorii, mărci, clienți și cereri. Ce mai apare în Payload până la trecere are loc dedesubt, fără ciocniri cu ce se scrie între timp în adminul nou. La furnizori nu, pentru că îi ține deja adminul nou. Rezerva se pune o singură dată, iar o secvență nu se mută niciodată înapoi.

## Ce scrie la final

- **Tabelul cu numerele**, pe entități. Arată câte sunt în Payload și câte au fost:
  - adăugate sau actualizate;
  - neschimbate;
  - păstrate (lucrate doar în adminul nou);
  - șterse în admin;
  - în conflict;
  - sărite.

  Adresele vechi de produs sunt numărate separat. La probă, numerele spun ce s-ar face, iar raportul începe și se termină cu „PROBĂ: nu s-a scris nimic”.
- **Secvențele**: următorul id, pe tabele.
- **Verificările** (doar când scrie):
  - fiecare document Payload are rândul lui, în afară de cele șterse în admin;
  - conturile au emailul cu litere mici;
  - fiecare fișier e pe disc, identic cu cel din Payload (sha256), cu tip și mărime;
  - fiecare descriere din Payload are HTML ne-gol, iar HTML-ul trece neschimbat prin `sanitizeProductHtml`;
  - cheresteaua și lungimile, adresele vechi (niciuna egală cu un slug de acum), legăturile spre poze;
  - niciun client nu are emailuri dublate;
  - secvențele sunt peste cel mai mare id;
  - 5 produse comparate câmp cu câmp cu Payload (se văd doar id-ul și „ok” sau câmpurile care diferă).
- **Problemele**:
  - `EROARE`: ceva nu s-a copiat; se reîncearcă la rularea următoare.
  - `CONFLICT`: vezi „Conflictele”.
  - `atenție`: s-a copiat, dar altfel decât în Payload. Tot aici apar, cu id-urile, produsele pe care adminul nou le-ar cere completate la următoarea salvare: „Preț afișat” fără preț sau fără unitate, „La comandă” fără numărul de zile.

**Codul de ieșire:**

| Cod | Ce înseamnă |
|---|---|
| 0 | Fără erori și fără conflicte. |
| 1 | Erori sau verificări eșuate. Citește lista; ce s-a sărit se reîncearcă la rularea următoare. |
| 2 | Fără erori, dar cu conflicte rămase. Rezolvă-le (vezi „Conflictele”). |

## Ce verifici de mână după copiere

- În tabel, „Conflicte” e 0, iar la „Sărite” e cel mult contul Payload care are același email ca primul administrator. Coloana Payload are numerele așteptate. Local: 135 de produse (22 de cherestea), 18 categorii, 8 mărci, 427 de poze.
- În adminul nou: câteva produse cu descriere (îngroșat, liste, tabel), cu poze în ordine; o categorie cu subcategorii; o cerere cu ofertă trimisă.

**După ce site-ul trece pe baza nouă (lane E)**, nu după copiere: o adresă veche de produs (`/produs/<slug-vechi>`) și o poză veche (`/api/media/file/<nume>`) trimit la cele noi.

## Înapoi (rollback)

Dacă trecerea nu merge:
1. Oprește adminul nou (extensia Node.js din Plesk, pe subdomeniul `admin.`).
2. Pune la loc baza nouă din copie:
   ```sh
   dropdb -h localhost -U <utilizator_db> mateka_app
   createdb -h localhost -U <utilizator_db> mateka_app
   pg_restore -h localhost -U <utilizator_db> -d mateka_app ~/backup/mateka_app-<STAMP>.dump
   ```
   Local: `docker exec mateka-postgres-1 dropdb -U mateka mateka_app`, apoi `createdb`, apoi `docker exec -i mateka-postgres-1 pg_restore -U mateka -d mateka_app < backup/mateka_app-<STAMP>.dump`.
3. Pune la loc `STORAGE_DIR`: muți folderul de acum deoparte și dezarhivezi copia (`tar -xzf ~/backup/storage-<STAMP>.tgz -C /var/www/vhosts/matekaprodistribution.ro`).
4. Treci site-ul înapoi pe Payload (setările de dinainte de lane E).
5. Dezgheți adminul vechi: scoți directiva nginx sau reactivezi conturile.

Baza Payload nu are nevoie de restaurare (copierea nu scrie în ea), dar copia ei există dacă e nevoie.

## De știut

- **„Vrea ajutor cu lista” și „A confirmat… doar atât”.** Formularul site-ului le pune la începutul mesajului. Copierea le mută în `needsHelp` + `projectNote`, respectiv `smallOrderConfirmed`, și le scoate din mesaj. Descrierea lucrării se oprește la primul rând gol: dacă omul a lăsat el un rând gol în descriere, restul ajunge în mesaj, deci nu se pierde.
- **Ce se șterge în Payload după copiere** rămâne în baza nouă: copierea nu șterge nimic. De exemplu, la o unire de clienți făcută în adminul vechi, dublura rămâne în baza nouă, fără cereri. Se șterge de mână, în adminul nou.
- **`internalNotes`** devine o notiță fără autor, cu data ultimei schimbări a cererii.
- **Ofertele trimise.** Payload nu a păstrat ce s-a trimis, așa că trimiterea (`quote_offer_sends`) se reface din rândurile de la copiere. Dacă lipsește canalul, se pune email când cererea are email, altfel WhatsApp, cu avertisment.
- **Descrierile** devin HTML curățat:
  - pozele puse în textul descrierii, relațiile și blocurile nu se copiază (apar ca „atenție”); pozele de sub descriere sunt separat, în `product_images`;
  - linkurile își păstrează doar adresa: „deschide în fereastră nouă” se pierde, pentru că sanitizer-ul lasă doar `href`;
  - linkurile interne devin `/produs/<slug>` sau `/catalog/…`.
- **Produsele cu o ciornă nepublicată** mai nouă decât varianta publicată: se copiază varianta publicată (cea de pe site), cu avertisment.
- **Lungimile de cherestea își păstrează id-ul** la o nouă rulare (stocul de mai târziu se leagă de ele). Celelalte tabele-copil se înlocuiesc întregi, la fiecare părinte copiat.
- **Fișierele**: tipurile permise sunt cele din `@mateka/core/storage`: poze, inclusiv GIF și AVIF, iar în `private/` și PDF, Word, Excel, CSV, text. Orice alt tip (de exemplu SVG) se sare, cu eroare. Dacă tipul din Payload nu se potrivește cu octeții, se păstrează tipul real, cu avertisment.
- **`search_text`**:
  - produsele și clienții folosesc funcțiile serviciilor din admin (`productSearchText`, `customerSearchText`), deci se caută exact ca rândurile salvate acolo;
  - cererile au deocamdată funcția din `copy/search-text.ts`, până își exportă serviciul de cereri pe a lui.

## Testele

Din `apps/site`:

```sh
npx vitest run --config src/seed/copy/vitest.config.mts
```

- `mapping.test.ts` (fără bază de date):
  - transformările: pașii cererilor, banii, începutul mesajului, Lexical → HTML (tabel, h6, linkuri, îngroșat și cursiv), conturile, produsele, cererile;
  - hotărârea pe rând: șters în admin, conflict care rămâne de la o rulare la alta, `--keep-admin`, conflict fără registru;
  - opțiunile: proba implicită, `--write`, `--keep-admin`, opțiunile mâncate de npm.
- `copy.test.ts`: copierea cap-coadă pe o bază `mateka_test_…`, creată și ștearsă de test, cu un Payload prefăcut (local nu există cereri). Acoperă:
  - proba implicită, care nu scrie nimic;
  - copierea completă, cu registrul și rezervele, și a doua rulare, care nu mai schimbă nimic;
  - rularea delta: conflicte care rămân, `--keep-admin`, ce s-a șters în admin, clientul necopiat;
  - „Păstrate” și conflictele după istoric;
  - scrierea condiționată de versiune;
  - fișierele înlocuite în Payload sau șterse în admin;
  - avertismentele de produs;
  - notarea rulărilor.
