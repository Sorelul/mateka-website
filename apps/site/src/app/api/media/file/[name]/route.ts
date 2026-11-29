/**
 * Adresele vechi ale pozelor, de pe vremea Payload: /api/media/file/<nume>. Se caută după numele vechi
 * (`files.legacyFilename`, colecția `media`) și trimit cu 301 la /poze/<id>. Merge și cu o mărime în
 * nume („poza-300x200.webp” → poza întreagă). Rămân cât timp mai circulă linkuri vechi (Google, WhatsApp,
 * listele de ofertă salvate în browser).
 *
 * `Location` e relativ: în spatele nginx/Passenger, `request.url` poate avea altă gazdă sau http.
 * `next/image` nu urmează redirecturi: paginile folosesc direct /poze/<id>.
 */
import { findLegacyMediaFileId } from '@mateka/core/site/files'

import { siteDb } from '@/lib/new-db'
import { imageSrc } from '@/lib/product-display'

const notFound = () =>
  new Response('Poza nu există.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })

/** Numele din adresă, cum l-a scris Payload („pavaj 1.webp”, nu „pavaj%201.webp”). */
const decodeName = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  const raw = (await params).name
  const db = siteDb()
  const name = decodeName(raw)
  const id = (await findLegacyMediaFileId(db, name)) ?? (name !== raw ? await findLegacyMediaFileId(db, raw) : null)
  if (id === null) return notFound()
  return new Response(null, {
    status: 301,
    headers: { Location: imageSrc(id), 'Cache-Control': 'public, max-age=86400' },
  })
}
