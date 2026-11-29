# Mateka Pro Distribution

Un singur repo, cu npm workspaces, pentru site-ul public și adminul nou.

```
apps/site       @mateka/site    site-ul public (Next.js + Payload, ca până acum)
apps/admin      @mateka/admin   adminul nou, pe admin.matekaprodistribution.ro (deocamdată doar „în lucru”)
packages/db     @mateka/db      schema Drizzle, migrările și conexiunea la baza nouă
packages/core   @mateka/core    logica comună: servicii, drepturi, calcule
docs/           arhitectura adminului nou și deploy-ul pe Plesk
```

Un singur `package-lock.json`, la rădăcină. `npm install` (și `npm ci` pe server) se rulează doar de aici.

## Pornire locală

```bash
npm run db:up        # Postgres 17 din Docker, pe portul 5433
npm install
npm run dev          # site-ul: http://localhost:3000
npm run dev:admin    # adminul nou: http://localhost:3001
```

Variabilele de mediu: site-ul le citește din `apps/site/.env` (model: `apps/site/.env.example`), adminul și `packages/db` din `.env` de la rădăcină.

Alte comenzi de la rădăcină: `npm run lint`, `npm run test`, `npm run build:local` și `npm run start:local` (build și pornire de producție pentru site, fără migrări pe baza locală), `npm run db:down`, `npm run db:migrate` (deocamdată nu face nimic).

## Mai departe

- [apps/site/README.md](apps/site/README.md): tot ce ține de site (pagini, Payload, migrări, emailuri, SEO, teste)
- [docs/admin-nou/ARHITECTURA.md](docs/admin-nou/ARHITECTURA.md): regulile pentru adminul nou
- [docs/deploy-plesk.md](docs/deploy-plesk.md): deploy pe Plesk, cu extensiile Git și Node.js
