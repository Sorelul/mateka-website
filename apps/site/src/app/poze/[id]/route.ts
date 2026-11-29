/**
 * Pozele publice ale site-ului (produse, categorii, mărci): GET /poze/<files.id>, din `STORAGE_DIR`.
 * Doar după id-ul din `files` (niciodată după cale sau nume), doar fișierele publice care sunt poze, cu
 * cheia sub `public/`. O poză nouă are alt id (adminul nu înlocuiește octeții sub același id), deci
 * browserele și optimizarea din `next/image` o pot ține un an. ETag-ul urmează cheia de pe disc, pentru
 * cazul rar în care copierea din Payload a scris altă variantă sub același id.
 *
 * Un fișier care lipsește de pe disc dă 404. Orice altă problemă (STORAGE_DIR lipsă, drepturi, disc)
 * se scrie în log și dă 500, ca să nu treacă drept „poza nu există”.
 */
import { getPublicImageFile } from '@mateka/core/site/files'
import { fileResponseHeaders, readStoredFile } from '@mateka/core/storage'

import { siteDb } from '@/lib/new-db'

const CACHE = 'public, max-age=31536000, immutable'

const textResponse = (status: number, text: string) =>
  new Response(text, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })

const isMissingFile = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as NodeJS.ErrnoException).code === 'ENOENT'

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const image = await getPublicImageFile(siteDb(), (await params).id)
  if (!image || !image.storageKey.startsWith('public/')) return textResponse(404, 'Poza nu există.')

  const keyName = (image.storageKey.split('/').pop() ?? '').split('.')[0]!.slice(0, 16)
  const etag = `"poza-${image.id}-${keyName}"`
  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers: { ETag: etag, 'Cache-Control': CACHE } })
  }

  let bytes: Buffer
  try {
    bytes = await readStoredFile(image.storageKey)
  } catch (error) {
    if (isMissingFile(error)) {
      console.warn(`[poze] Poza ${image.id} e în bază, dar lipsește de pe disc.`)
      return textResponse(404, 'Poza nu există.')
    }
    console.error(`[poze] Nu am putut citi poza ${image.id}:`, error)
    return textResponse(500, 'Poza nu se poate încărca acum.')
  }
  return new Response(new Uint8Array(bytes), {
    headers: {
      ...fileResponseHeaders({ ...image, sizeBytes: bytes.byteLength }, 'inline'),
      'Cache-Control': CACHE,
      ETag: etag,
    },
  })
}
