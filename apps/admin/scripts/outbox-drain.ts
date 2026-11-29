/**
 * Trimite ce a rămas în coada `outbox` (emailuri, anunțuri către site): ce n-a plecat pe loc, după o
 * cerere de pe site sau o schimbare în admin, plus reîncercările.
 *
 *   npm run outbox:drain
 *
 * Pe server rulează dintr-o sarcină programată în Plesk, la 5 minute. Ia lucrările scadente (câte una, în
 * tranșe), până nu mai găsește niciuna (sau până la MAX_ROUNDS), și scrie ce a făcut. Două rulări în același timp
 * nu trimit nimic de două ori. Iese cu codul 1 doar dacă baza nu răspunde.
 * Citește `.env` de la rădăcina repo-ului, dacă există (DATABASE_URL, RESEND_API_KEY, STORAGE_DIR…).
 */
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { deliverOutbox, type DeliverOutboxReport } from '@mateka/core/outbox'
import { getDb } from '@mateka/db'

const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url))
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv)

/** Câte tranșe ia o rulare, ca o coadă foarte mare să nu țină sarcina la nesfârșit. */
const MAX_ROUNDS = 10

const main = async () => {
  const db = getDb()
  const total: DeliverOutboxReport = { claimed: 0, done: 0, retrying: 0, gaveUp: 0, waitingForKey: 0, waitingForSite: 0 }
  try {
    for (let round = 1; round <= MAX_ROUNDS; round += 1) {
      const report = await deliverOutbox(db)
      for (const key of Object.keys(total) as (keyof DeliverOutboxReport)[]) total[key] += report[key]
      // O tranșă goală sau în care nimic n-a plecat: restul așteaptă rularea următoare.
      if (report.claimed === 0 || report.done === 0) break
    }
  } finally {
    await db.$client.end()
  }

  if (total.claimed === 0) {
    console.log('Coada e goală: nimic de trimis acum.')
    return
  }
  console.log(
    [
      `Luate din coadă: ${total.claimed}.`,
      `Trimise: ${total.done}.`,
      `De reîncercat mai târziu: ${total.retrying}.`,
      `Renunțat (după prea multe încercări): ${total.gaveUp}.`,
      `Așteaptă cheia Resend (RESEND_API_KEY): ${total.waitingForKey}.`,
      `Anunțuri către site care așteaptă SITE_REVALIDATE_URL / REVALIDATE_SECRET: ${total.waitingForSite}.`,
    ].join('\n'),
  )
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
