import { addDataAndFileToRequest, type Endpoint, type PayloadRequest } from 'payload'

import { can } from '@/access'
import { buildOffer, offerProblems, whatsappLinks, type OfferPreview } from '@/lib/quote-offer'
import type { QuoteRequest, SiteSetting } from '@/payload-types'

/**
 * Oferta din admin, pentru panoul de pe pagina cererii:
 * - GET  /api/quote-requests/:id/offer  → previzualizarea (fără efecte);
 * - POST /api/quote-requests/:id/offer  → trimite pe email sau notează trimiterea pe WhatsApp,
 *   apoi trece cererea pe „Ofertă trimisă”.
 * Endpoint-urile custom nu verifică singure drepturile: o facem noi (vezi „Cereri de ofertă” la utilizator).
 */

/** Două trimiteri pe email la mai puțin de atât una de alta cer confirmare (dublu-click, pagină veche). */
const RESEND_CONFIRM_MS = 10 * 60 * 1000

type Channel = 'email' | 'whatsapp'
type OfferContext = { request: QuoteRequest; settings: SiteSetting }

const siteUrl = (): string => (process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/$/, '')

const emailMode = (): OfferPreview['emailMode'] => {
  if (process.env.RESEND_API_KEY) return 'real'
  return process.env.NODE_ENV === 'production' ? 'missing' : 'simulated'
}

const reply = (status: number, body: Record<string, unknown>): Response => Response.json(body, { status })

const loadContext = async (req: PayloadRequest): Promise<OfferContext | null> => {
  const id = req.routeParams?.id
  if (typeof id !== 'string' && typeof id !== 'number') return null
  const request = await req.payload.findByID({
    collection: 'quote-requests',
    id,
    depth: 1,
    req,
    overrideAccess: true,
    disableErrors: true,
  })
  if (!request) return null
  const settings = await req.payload.findGlobal({ slug: 'site-settings', depth: 0, req, overrideAccess: true })
  return { request, settings }
}

const previewOf = ({ request, settings }: OfferContext): OfferPreview => {
  const offer = buildOffer({ request, settings, siteUrl: siteUrl(), now: new Date() })
  const links = whatsappLinks(request.phone, offer.whatsappText)
  return {
    updatedAt: request.updatedAt,
    status: request.status,
    total: request.offer?.total ?? null,
    problems: offerProblems(request),
    email: request.email ?? null,
    subject: offer.subject,
    html: offer.html,
    whatsappText: offer.whatsappText,
    whatsappUrl: links.url,
    whatsappChatUrl: links.chatUrl,
    sentAt: request.offer?.sentAt ?? null,
    sentVia: request.offer?.sentVia ?? null,
    emailMode: emailMode(),
  }
}

const getOffer: Endpoint = {
  path: '/:id/offer',
  method: 'get',
  handler: async (req) => {
    if (!req.user) return reply(401, { message: 'Trebuie să fii logat în admin.' })
    if (!can(req.user, 'cereri', 'read')) return reply(403, { message: 'Nu ai acces la cererile de ofertă.' })
    const context = await loadContext(req)
    if (!context) return reply(404, { message: 'Cererea nu există.' })
    return Response.json(previewOf(context))
  },
}

const sendOffer: Endpoint = {
  path: '/:id/offer',
  method: 'post',
  handler: async (req) => {
    if (!req.user) return reply(401, { message: 'Trebuie să fii logat în admin.' })
    if (!can(req.user, 'cereri', 'update')) return reply(403, { message: 'Nu ai voie să trimiți oferte (cere „Modifică” la cereri).' })
    await addDataAndFileToRequest(req)
    const body = (req.data ?? {}) as { channel?: unknown; updatedAt?: unknown; confirmResend?: unknown }
    const channel: Channel | null = body.channel === 'email' || body.channel === 'whatsapp' ? body.channel : null
    if (!channel) return reply(400, { message: 'Alege cum trimiți oferta: email sau WhatsApp.' })

    const context = await loadContext(req)
    if (!context) return reply(404, { message: 'Cererea nu există.' })
    const { request, settings } = context

    // Oferta trimisă trebuie să fie exact cea văzută în previzualizare.
    if (body.updatedAt !== request.updatedAt) {
      return reply(409, { message: 'Cererea s-a schimbat de când ai deschis-o. Reîncarcă pagina și verifică oferta.' })
    }
    const problems = offerProblems(request)
    if (problems.length > 0) return reply(400, { message: problems.join(' ') })

    const now = new Date()
    const offer = buildOffer({ request, settings, siteUrl: siteUrl(), now })

    if (channel === 'email') {
      if (!request.email) return reply(400, { message: 'Clientul nu și-a lăsat emailul. Trimite oferta pe WhatsApp.' })
      if (emailMode() === 'missing') {
        return reply(500, { message: 'Emailurile nu sunt configurate pe server (lipsește RESEND_API_KEY). Oferta nu a plecat.' })
      }
      const lastSent = request.offer?.sentAt ? new Date(request.offer.sentAt).getTime() : 0
      const minutesAgo = Math.round((now.getTime() - lastSent) / 60_000)
      if (request.offer?.sentVia === 'email' && now.getTime() - lastSent < RESEND_CONFIRM_MS && body.confirmResend !== true) {
        return reply(409, {
          needsConfirm: true,
          message: `Oferta a plecat pe email acum ${minutesAgo < 1 ? 'mai puțin de un minut' : `${minutesAgo} min`}. O trimiți din nou?`,
        })
      }
      try {
        await req.payload.sendEmail({
          to: request.email,
          replyTo: settings.email || undefined,
          subject: offer.subject,
          html: offer.html,
          text: offer.text,
        })
      } catch (caught) {
        req.payload.logger.error({ err: caught, quoteRequest: request.id }, 'Nu am putut trimite oferta pe email')
        return reply(502, { message: 'Emailul nu a putut fi trimis. Încearcă din nou sau trimite oferta pe WhatsApp.' })
      }
    }

    await req.payload.update({
      collection: 'quote-requests',
      id: request.id,
      depth: 0,
      req,
      overrideAccess: true,
      data: {
        status: request.status === 'new' || request.status === 'in_progress' ? 'quoted' : request.status,
        offer: {
          ...request.offer,
          sentAt: now.toISOString(),
          sentVia: channel,
          validUntil: offer.validUntil?.toISOString() ?? null,
        },
      },
    })

    const message =
      channel === 'whatsapp'
        ? 'Oferta e notată ca trimisă pe WhatsApp.'
        : emailMode() === 'simulated'
          ? `Local, fără cheie Resend: emailul către ${request.email} doar s-a scris în consolă. Cererea e notată ca trimisă.`
          : `Oferta a plecat pe email la ${request.email}.`
    return Response.json({ message })
  },
}

export const quoteOfferEndpoints: Endpoint[] = [getOffer, sendOffer]
