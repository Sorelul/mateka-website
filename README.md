# Mateka Pro Distribution · site

Site-ul depozitului de cherestea și materiale de construcții din Tulcea: catalog, lista de cherestea cu calcul de m³ și cereri de ofertă. Next.js 16 + Payload CMS 3 + Postgres.

## Cerințe

- Node.js `^22.23.5`, `^24.22.3` sau `>=26.13.1` (cerința Payload 3.94)
- Docker (pentru Postgres local)

## Pornire locală

```bash
cp .env.example .env          # apoi completează PAYLOAD_SECRET
npm install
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
| `/catalog`, `/catalog/<categorie>`, `/catalog/<părinte>/<copil>` | Catalogul; aceleași adrese ca pe site-ul vechi |
| `/produs/<slug>` | Pagina de produs; slug-urile vechi rămân, cele 53 de cherestea vechi redirecționează spre cele 22 noi (`legacySlugs`) |
| `/oferta` | Cererea de ofertă: cherestea pe dimensiuni + produse adăugate din catalog + poză cu lista |
| `/contact`, `/sitemap.xml`, `/robots.txt` | |

La prima intrare în `/admin` îți creezi contul de administrator.

## Ce e unde

| Cale | Ce face |
|---|---|
| `src/collections/` | Produse, categorii, branduri, furnizori, cereri de ofertă, atașamente, imagini, utilizatori |
| `src/globals/SiteSettings.ts` | Telefoane, adresă, program, termene: editabile din admin, câmpurile goale nu apar pe site |
| `src/app/(frontend)/` | Site-ul public (Tailwind + shadcn, direcția vizuală „Atelier”) |
| `src/app/(frontend)/oferta/` | Cererea de ofertă: formular client + server action care recalculează volumele și salvează cererea |
| `src/lib/quote-list.ts` | Produsele adăugate în cerere, ținute în browser (doar id + cantitate contează; serverul caută restul) |
| `src/seed/import-old-site.ts` | Importul de pe site-ul vechi |
| `src/lib/lumber.ts` | Tipuri de cherestea, formatare (2,5 × 15 cm, 0,300 m³), calcul volum |
| `src/seed/` | Datele preluate de pe site-ul vechi |

## Emailuri

La fiecare cerere de ofertă nouă pleacă două emailuri, după ce clientul a primit deja răspunsul pe site:

- **către depozit:** datele clientului, lista cu m³, poza atașată și link spre cerere în admin. Adresele se setează în admin, la *Setări site → Notificări* (dacă lista e goală, se folosește emailul de contact). Un „Reply” ajunge la client, dacă și-a lăsat emailul.
- **către client** (doar dacă și-a lăsat emailul): confirmarea, cu ce a cerut și când îl sunați. Se poate opri din aceeași pagină de setări.

Emailurile pleacă prin [Resend](https://resend.com). Pentru producție:

1. Cont Resend și domeniul `matekaprodistribution.ro` verificat (Resend dă câteva înregistrări DNS de adăugat).
2. În `.env`: `RESEND_API_KEY`, iar opțional `EMAIL_FROM_ADDRESS` și `EMAIL_FROM_NAME` (implicit `cereri@matekaprodistribution.ro`, „Mateka Pro Distribution”). Adresa „de la” nu trebuie să fie o căsuță reală.

Fără cheie (local), emailurile nu pleacă: Payload scrie în consolă doar cui ar fi fost trimise. Șabloanele sunt în `src/lib/quote-emails.ts`. Dacă trimiterea eșuează, cererea rămâne salvată în admin, iar eroarea apare în log.

## Reguli de business

- **Cheresteaua nu are preț pe site.** Se vinde la bucată, prețul se face pe m³ după cantitate. Un hook forțează `saleMode = quote` pentru produsele de tip cherestea.
- **Un produs de cherestea = tip + secțiune**, cu lungimile disponibile (ex.: „Scândură 2,5 × 15 cm”, 2/3/4/5 m). Lista oferă doar combinațiile care există.
- **Cererile de ofertă** nu sunt accesibile prin API public; se creează doar din server action.
- **Pozele trimise de clienți** stau în `quote-attachments` (privat, în `uploads/`), nu în `media` (public).
- **Importuri de la furnizori** (etapa 2): cheia unică e `supplier + supplierSku`; câmpurile din „Câmpuri blocate la import” nu se suprascriu.

## Baza de date și migrări

În dezvoltare, Payload sincronizează schema automat (push). Înainte de primul deploy și după fiecare schimbare de schemă:

```bash
npm run payload migrate:create nume-scurt
```

Nu rula `migrate` pe baza locală (amestecă push cu migrări). În producție migrările rulează la pornire (`prodMigrations`, de configurat la primul deploy).

## Teste

```bash
npm run test:e2e   # Playwright: prima pagină + calculul de volum din listă
```
