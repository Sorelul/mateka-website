/**
 * GET /cereri/<id>/pdf/<trimitere>: o ofertă trimisă, în PDF, din ce a primit clientul atunci (instantaneul
 * trimiterii: prețurile, reducerea, firma). Cere „Vede” la Cereri (verificat în serviciu).
 */
import { sentOfferPdf } from '@mateka/core/services/requests-offer'

import { serviceContext } from '@/lib/session'

import { offerPdfResponse } from '../../../pdf-response'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; trimitere: string }> }) {
  const { id, trimitere } = await params
  return offerPdfResponse(await sentOfferPdf(await serviceContext(), { requestId: id, sendId: trimitere }))
}
