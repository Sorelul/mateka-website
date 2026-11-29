/**
 * Leagă de clienți cererile care nu au încă un client (de exemplu cele de dinainte de colecția
 * „Clienți” sau dintr-un import), în ordinea în care au venit. Se poate rula oricând: cererile
 * deja legate nu se ating.
 *
 *   npm run customers:link
 */
import { createLocalReq, getPayload } from 'payload'

import config from '../payload.config'

const payload = await getPayload({ config })
const req = await createLocalReq({}, payload)

const { docs } = await payload.find({
  collection: 'quote-requests',
  where: { customer: { exists: false } },
  sort: 'createdAt',
  limit: 10_000,
  pagination: false,
  depth: 0,
  select: { createdAt: true },
})

let linked = 0
for (const { id } of docs) {
  // O salvare fără câmpuri noi: hook-ul linkQuoteCustomer găsește sau creează clientul.
  const updated = await payload.update({ collection: 'quote-requests', id, data: {}, req, depth: 0 })
  if (updated.customer) linked += 1
}

const review = await payload.count({ collection: 'quote-requests', where: { customerReview: { exists: true } } })
payload.logger.info(`Cereri legate de clienți: ${linked} din ${docs.length}. De verificat: ${review.totalDocs}.`)
process.exit(0)
