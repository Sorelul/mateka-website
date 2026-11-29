/**
 * Pozele publice (produse, categorii, mărci), pentru ecranele adminului: GET /poze/<files.id>.
 * Doar după id-ul din `files` (niciodată după cale), doar pozele publice și doar pentru un coleg activ.
 * Conținutul de sub un id nu se schimbă niciodată (o poză nouă are alt id), deci browserul o poate ține
 * un an; `private`, pentru că trece prin cont.
 */
import { getPublicImage } from '@mateka/core/services/images'
import { fileResponseHeaders, readStoredFile } from '@mateka/core/storage'
import { NextResponse, type NextRequest } from 'next/server'

import { serviceContext } from '@/lib/session'

const CACHE = 'private, max-age=31536000, immutable'

const notFound = () => new NextResponse('Poza nu există.', { status: 404, headers: { 'Cache-Control': 'no-store' } })

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const result = await getPublicImage(await serviceContext(), (await params).id)
  if (!result.ok) return notFound()
  const image = result.data

  const etag = `"poza-${image.id}"`
  if (request.headers.get('if-none-match') === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag, 'Cache-Control': CACHE } })
  }

  let bytes: Buffer
  try {
    bytes = await readStoredFile(image.storageKey)
  } catch {
    return notFound()
  }
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      ...fileResponseHeaders({ ...image, sizeBytes: bytes.byteLength }, 'inline'),
      'Cache-Control': CACHE,
      ETag: etag,
    },
  })
}
