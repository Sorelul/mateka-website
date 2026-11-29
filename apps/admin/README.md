# Adminul nou (`@mateka/admin`)

Adminul de pe `admin.matekaprodistribution.ro`: Next.js 16, Better Auth (email + parolă), shadcn/ui pe Tailwind 4, TanStack Table v9, react-hook-form + zod. Regulile sunt în [docs/admin-nou/ARHITECTURA.md](../../docs/admin-nou/ARHITECTURA.md), baza în [schema.md](../../docs/admin-nou/schema.md).

## Pornire locală

```bash
npm run db:up                      # de la rădăcină: Postgres din Docker
npm run db:migrate                 # baza mateka_app (o dată: CREATE DATABASE mateka_app)
npm run admin:create -- --email nume@example.com --name "Nume"   # scrie linkul de parolă
npm run dev:admin                  # http://localhost:3001
```

Variabilele stau în `.env` de la rădăcină (model: `.env.example`). Fără `RESEND_API_KEY`, local, linkurile de parolă („Am uitat parola”, conturi noi) apar în consola serverului; în producție nu apar nicăieri (doar destinatarul și subiectul, în log).

## Ce e unde

- `src/lib/auth.ts`: configurația Better Auth (fără înregistrare publică, link de parolă bun 24 de ore, limita de încercări în bază, cont oprit = nu intră). `createPasswordLink` face linkul și pentru Echipa.
- `src/lib/session.ts`: `getActor()` / `requireActor()` / `serviceContext()`. Colegul se recitește din bază la fiecare cerere.
- `src/proxy.ts`: doar trimite la `/login` pe cine nu are cookie; verificarea adevărată e pe server.
- `src/lib/auth-env.ts` și `src/instrumentation.ts`: fără `BETTER_AUTH_SECRET` (cel puțin 32 de caractere) sau `BETTER_AUTH_URL`, serverul nu pornește. Tot acolo, limitele de încercări.
- `src/lib/safe-return.ts`: unde se întoarce omul după login (doar pagini din admin).
- `src/lib/modules.ts`: modulele (meniul din stânga, meniul de jos pe telefon, „În lucru”). Ce nu poate vedea colegul nu apare și răspunde 404.
- `src/app/(admin)/furnizori/`: modulul-model. Paginile citesc prin servicii, `actions.ts` sunt învelișuri subțiri peste `@mateka/core/services/suppliers`.
- `src/app/(admin)/[modul]/`: pagina „În lucru” pentru modulele care nu au încă folderul lor.
- `scripts/create-admin.ts`: `npm run admin:create`.

## Comenzi

`npm run build -w @mateka/admin`, `npm run lint -w @mateka/admin`, `npm run typecheck -w @mateka/admin`, `npm run test -w @mateka/admin` (de la rădăcină; login-ul se testează pe o bază `mateka_test_…` creată și ștearsă de test). Testele serviciilor sunt în `packages/core` (`npm run test:admin` le rulează pe toate).
