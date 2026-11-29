import 'server-only'

import type { Payload } from 'payload'

import type { QuoteRequest } from '@/payload-types'

import { buildClientEmail, buildDepotEmail } from './quote-emails'
import { clientConfirmationAllowed } from './quote-limits'

export type QuoteEmailAttachment = { filename: string; content: Buffer }

/**
 * Trimite notificarea către depozit și, dacă clientul și-a lăsat emailul, confirmarea către el.
 * Rulează după ce răspunsul a plecat spre browser: o eroare aici nu strică cererea, care e
 * deja salvată în admin; doar se scrie în log.
 */
export const sendQuoteEmails = async (
  payload: Payload,
  request: QuoteRequest,
  attachment: QuoteEmailAttachment | null,
): Promise<void> => {
  const settings = await payload.findGlobal({ slug: 'site-settings', depth: 0 })
  const siteUrl = (process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000').replace(/\/$/, '')
  const input = { request, settings, siteUrl, hasAttachment: Boolean(attachment) }

  const depotRecipients = (settings.quoteNotificationEmails ?? []).map((entry) => entry.email).filter(Boolean)
  if (depotRecipients.length === 0 && settings.email) depotRecipients.push(settings.email)

  const sends: Promise<unknown>[] = []
  if (depotRecipients.length > 0) {
    const email = buildDepotEmail(input)
    sends.push(
      payload.sendEmail({
        to: depotRecipients,
        replyTo: request.email || undefined,
        subject: email.subject,
        html: email.html,
        text: email.text,
        // Resend primește fișierele în base64.
        attachments: attachment
          ? [{ filename: attachment.filename, content: attachment.content.toString('base64') }]
          : undefined,
      }),
    )
  } else {
    payload.logger.warn('Cerere de ofertă nouă, dar nu e setată nicio adresă de notificare (Setări site → Notificări).')
  }

  if (request.email && settings.sendClientConfirmation !== false) {
    // Dacă numărătoarea eșuează, nu trimitem confirmarea; emailul către depozit pleacă oricum.
    const allowed = await clientConfirmationAllowed(payload, request.email).catch((err: unknown) => {
      payload.logger.error({ err, quoteRequest: request.id }, 'Nu am putut verifica limita de confirmări')
      return false
    })
    if (allowed) {
      const email = buildClientEmail(input)
      sends.push(
        payload.sendEmail({
          to: request.email,
          replyTo: settings.email || undefined,
          subject: email.subject,
          html: email.html,
          text: email.text,
        }),
      )
    } else {
      payload.logger.warn(
        { quoteRequest: request.id },
        'Confirmarea către client nu a plecat: prea multe cereri recente la aceeași adresă sau în total',
      )
    }
  }

  const results = await Promise.allSettled(sends)
  for (const result of results) {
    if (result.status === 'rejected') {
      payload.logger.error({ err: result.reason, quoteRequest: request.id }, 'Nu am putut trimite emailul pentru cererea de ofertă')
    }
  }
}
