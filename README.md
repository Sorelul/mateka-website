# Mateka Pro Distribution

Un singur repo, cu npm workspaces, pentru site-ul public și adminul nou.

```
apps/site       @mateka/site    site-ul public (Next.js), pe aceeași bază ca adminul
apps/admin      @mateka/admin   adminul, pe admin.matekaprodistribution.ro
packages/db     @mateka/db      schema Drizzle, migrările și conexiunea la baza nouă
packages/core   @mateka/core    logica comună: servicii, drepturi, calcule
docs/           arhitectura adminului nou și deploy-ul pe Plesk
```

Un singur `package-lock.json`, la rădăcină. `npm install` (și `npm ci` pe server) se rulează doar de aici.

## Pornire locală

```bash
npm run db:up        # Postgres 17 din Docker, pe portul 5433
npm install
npm run db:migrate   # baza nouă (mateka_app; o dată: CREATE DATABASE mateka_app)
npm run dev          # site-ul: http://localhost:3000
npm run dev:admin    # adminul nou: http://localhost:3001
```

O bază doar migrată e goală. Datele (catalogul, pozele) vin dintr-o copie a bazei și a folderului `storage/`, ca la primul deploy (`docs/deploy-plesk.md`).

Variabilele de mediu: site-ul le citește din `apps/site/.env` (model: `apps/site/.env.example`), adminul și `packages/db` din `.env` de la rădăcină (model: `.env.example`). Amândouă au același `DATABASE_URL` (local: `mateka_app`).

Alte comenzi de la rădăcină: `npm run lint`, `npm run test`, `npm run build` și `npm start` (build și pornire de producție pentru site), `npm run db:down`, `npm run db:generate` (migrare nouă din schemă), `npm run db:migrate`, `npm run admin:create -- --email … --name …` (primul administrator), `npm run test:admin` (testele adminului nou, pe o bază de test creată și ștearsă de ele).

## Mai departe

- [apps/site/README.md](apps/site/README.md): tot ce ține de site (pagini, emailuri, SEO, teste)
- [apps/admin/README.md](apps/admin/README.md): adminul nou, pe scurt
- [docs/admin-nou/ARHITECTURA.md](docs/admin-nou/ARHITECTURA.md): regulile pentru adminul nou
- [docs/deploy-plesk.md](docs/deploy-plesk.md): deploy pe Plesk, cu extensiile Git și Node.js
