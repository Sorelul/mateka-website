/**
 * Răspunsul rutelor cu PDF-ul ofertei (`/cereri/<id>/pdf` și `/cereri/<id>/pdf/<trimitere>`): PDF-ul, deschis
 * în browser, cu numele „oferta-mateka-<număr>.pdf”, fără să rămână în cache. Dacă nu se poate (oferta nu
 * e gata, nu există, colegul nu are voie), un text scurt, pentru om.
 */
import type { Result } from '@mateka/core/services/context'
import type { OfferPdf } from '@mateka/core/services/requests-offer'

const textResponse = (status: number, message: string) =>
  new Response(message, {
    status,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'private, no-store' },
  })

export const offerPdfResponse = (result: Result<OfferPdf>): Response => {
  if (!result.ok) {
    // Oferta încă nu e gata: omul trebuie să știe ce lipsește. Altfel, ca la fișiere: nu spunem dacă există.
    if (result.error.code === 'invalid') return textResponse(400, result.error.message)
    return textResponse(404, 'Oferta nu există sau nu ai voie s-o vezi.')
  }
  const { bytes, fileName } = result.data
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${fileName}"`,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
