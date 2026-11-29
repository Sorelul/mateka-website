/**
 * GET /fisiere/<id>: un fișier privat (al unui client sau al unei cereri), doar după `files.id` și doar
 * pentru cine are voie să vadă ce îl deține (ARHITECTURA.md, „Fișiere”). Altfel 404, ca paginile pe care
 * colegul nu le poate vedea. Pozele se deschid în pagină; restul (și orice cu `?descarca=1`) se descarcă.
 * Headerele vin din `fileResponseHeaders`: numele original, `nosniff`, `Content-Security-Policy: sandbox`.
 */
import { openPrivateFile } from '@mateka/core/services/customers-files'
import { fileResponseHeaders, readStoredFile } from '@mateka/core/storage'

import { serviceContext } from '@/lib/session'

export const dynamic = 'force-dynamic'

const missing = () =>
  new Response('Fișierul nu există sau nu ai voie să-l vezi.', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const result = await openPrivateFile(await serviceContext(), (await params).id)
  if (!result.ok) return missing()
  const file = result.data

  let bytes: Buffer
  try {
    bytes = await readStoredFile(file.storageKey)
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      console.error(`[fisiere] Fișierul ${file.id} (${file.storageKey}) lipsește de pe disc.`)
      return missing()
    }
    throw error
  }

  const download = new URL(request.url).searchParams.has('descarca')
  const disposition = !download && file.mimeType.startsWith('image/') ? 'inline' : 'attachment'
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: fileResponseHeaders({ ...file, sizeBytes: bytes.byteLength }, disposition),
  })
}
