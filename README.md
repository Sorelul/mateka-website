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
npm run dev                   # http://localhost:3000  ·  admin: /admin
```

La prima intrare în `/admin` îți creezi contul de administrator.

## Ce e unde

| Cale | Ce face |
|---|---|
| `src/collections/` | Produse, categorii, branduri, furnizori, cereri de ofertă, atașamente, imagini, utilizatori |
| `src/globals/SiteSettings.ts` | Telefoane, adresă, program, termene: editabile din admin, câmpurile goale nu apar pe site |
| `src/app/(frontend)/` | Site-ul public (Tailwind + shadcn, direcția vizuală „Atelier”) |
| `src/app/(frontend)/cherestea/lista/` | Lista de cherestea: formular client + server action care recalculează volumele și salvează cererea |
| `src/lib/lumber.ts` | Tipuri de cherestea, formatare (2,5 × 15 cm, 0,300 m³), calcul volum |
| `src/seed/` | Datele preluate de pe site-ul vechi |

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
