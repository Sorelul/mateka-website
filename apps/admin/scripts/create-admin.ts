/**
 * Primul administrator (sau unul nou, dacă nu mai are nimeni acces la Echipa):
 *
 *   npm run admin:create -- --email sorin@exemplu.ro --name "Sorin"
 *
 * Face contul activ, cu drept de administrator și fără parolă, apoi scrie linkul de unde își pune
 * parola (bun 24 de ore). Cu RESEND_API_KEY, linkul pleacă și pe email.
 * Citește `.env` de la rădăcina repo-ului, dacă există (DATABASE_URL, BETTER_AUTH_URL, BETTER_AUTH_SECRET).
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import { writeAudit } from '@mateka/core/audit'
import { permissionsForRole } from '@mateka/core/permissions'
import { normalizeEmail } from '@mateka/core/search'
import { getDb } from '@mateka/db'
import { users } from '@mateka/db/schema'
import { eq } from 'drizzle-orm'

import { createPasswordLink } from '../src/lib/auth'

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url))
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

const usage = 'Folosire: npm run admin:create -- --email nume@exemplu.ro --name "Nume"'

const fail = (message: string): never => {
  console.error(`\n${message}\n`)
  process.exit(1)
}

const main = async () => {
  const { values } = parseArgs({
    options: { email: { type: 'string' }, name: { type: 'string' } },
    strict: true,
  })
  const email = normalizeEmail(values.email)
  const name = values.name?.trim()
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(`Lipsește emailul sau nu arată bine.\n${usage}`)
  if (!name) fail(`Lipsește numele.\n${usage}`)

  const db = getDb()
  try {
    const [existing] = await db.select({ id: users.id }).from(users).where(eq(users.email, email!))
    if (existing) {
      fail(
        `Există deja un cont cu ${email}. Dacă omul nu și-a pus încă parola, poate cere un link nou din pagina de intrare („Am uitat parola”).`,
      )
    }

    const now = new Date()
    const id = randomUUID()
    await db.transaction(async (tx) => {
      await tx.insert(users).values({
        id,
        name: name!,
        email: email!,
        // Contul îl face cineva de încredere; emailul îl confirmă oricum linkul de parolă.
        emailVerified: true,
        active: true,
        ...permissionsForRole('admin'),
        createdAt: now,
        updatedAt: now,
      })
      await writeAudit(tx, {
        actorId: null,
        entity: 'user',
        entityId: id,
        action: 'invite',
        summary: `Cont de administrator făcut din linia de comandă pentru ${name}.`,
        at: now,
      })
    })

    const deliver = Boolean(process.env.RESEND_API_KEY)
    const link = await createPasswordLink(email!, { deliver })
    if (!link) fail('Contul s-a făcut, dar linkul de parolă nu. Cere unul din pagina de intrare („Am uitat parola”).')

    console.log(`\nGata: ${name} <${email}> e administrator.`)
    console.log('Linkul de unde își pune parola (bun 24 de ore, o singură dată):\n')
    console.log(`  ${link!.url}\n`)
    if (deliver) {
      console.log(link!.delivered ? 'Linkul a plecat și pe email.' : `Emailul n-a plecat: ${link!.error ?? 'motiv necunoscut'}.`)
    } else {
      console.log('RESEND_API_KEY nu e setat, deci nu s-a trimis niciun email: dă-i linkul de mai sus.')
    }
  } finally {
    await db.$client.end()
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
