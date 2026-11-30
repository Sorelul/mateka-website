/**
 * GET /cereri/<id>/pdf: oferta în lucru, în PDF („Ofertă de preț nr. <cerere>”, cu ziua de azi), din ce e
 * salvat acum. Colegii o descarcă și o pun de mână pe WhatsApp, deci ajunge la client. Cere „Vede” la Cereri (verificat în serviciu).
 */
import { offerPdfPreview } from '@mateka/core/services/requests-offer'

import { serviceContext } from '@/lib/session'

import { offerPdfResponse } from '../../pdf-response'

export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  return offerPdfResponse(await offerPdfPreview(await serviceContext(), (await params).id))
}
