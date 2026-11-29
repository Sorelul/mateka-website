/**
 * Emailurile adminului (deocamdată linkul de setare a parolei), prin Resend.
 * Fără RESEND_API_KEY, emailul nu pleacă:
 * - local (în afara producției), destinatarul, subiectul și textul (cu linkul) apar în consolă;
 * - în producție, în log apar doar destinatarul, subiectul și un avertisment. Corpul nu, pentru că
 *   are linkuri de parolă, iar logurile le pot citi și alții. Piesele de HTML (mai jos) sunt cele ale emailurilor
 *   de pe vremea Payload, ca emailurile să arate la fel.
 * Doar pe server.
 */
import { Resend } from 'resend'

export type EmailMessage = {
  to: string[]
  subject: string
  html: string
  text: string
  replyTo?: string
  /** Fișiere atașate (de exemplu poza listei de la client). */
  attachments?: { filename: string; content: Buffer; contentType?: string }[]
  /**
   * Cheia care oprește Resend să trimită același email de două ori în 24 de ore (de exemplu
   * `oferta-<cerere>-v<versiune>`), dacă primul răspuns s-a pierdut pe drum.
   */
  idempotencyKey?: string
}

/** Cât așteptăm răspunsul de la Resend. */
export const SEND_TIMEOUT_MS = 15_000

export type EmailResult = { sent: true; id: string | null } | { sent: false; reason: 'no_api_key' }

const fromAddress = (): string => {
  const address = process.env.EMAIL_FROM_ADDRESS || 'cereri@matekaprodistribution.ro'
  const name = process.env.EMAIL_FROM_NAME || 'Mateka Pro Distribution'
  return `${name} <${address}>`
}

/**
 * Trimite emailul. Aruncă eroare dacă Resend îl refuză: cine cheamă decide dacă îl pune în coadă
 * (`outbox`) sau îi spune omului.
 */
export const sendEmail = async (message: EmailMessage): Promise<EmailResult> => {
  const apiKey = process.env.RESEND_API_KEY
  if (!apiKey) {
    if (process.env.NODE_ENV === 'production') {
      console.warn(
        `[email] ATENȚIE: RESEND_API_KEY lipsește, emailul NU a plecat. Către: ${message.to.join(', ')}. Subiect: ${message.subject}.`,
      )
    } else {
      console.info(
        `[email] RESEND_API_KEY lipsește, emailul nu pleacă.\nCătre: ${message.to.join(', ')}\nSubiect: ${message.subject}\n\n${message.text}\n`,
      )
    }
    return { sent: false, reason: 'no_api_key' }
  }
  const { data, error } = await new Resend(apiKey).emails.send(
    {
      from: fromAddress(),
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
      replyTo: message.replyTo,
      ...(message.attachments?.length
        ? {
            attachments: message.attachments.map(({ filename, content, contentType }) => ({
              filename,
              content,
              contentType,
            })),
          }
        : {}),
    },
    {
      // Fără limită, un Resend care nu răspunde ar ține în loc cererea omului (și rândul blocat la ofertă).
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      // Aceeași cheie în 24 de ore = Resend nu trimite a doua oară (de exemplu după o limită de timp depășită).
      ...(message.idempotencyKey ? { idempotencyKey: message.idempotencyKey } : {}),
    },
  )
  if (error) {
    // Codul HTTP rămâne pe eroare: 4xx = Resend a refuzat sigur; 5xx sau niciun cod (timp depășit, rețea) =
    // nu știm dacă emailul a plecat.
    throw Object.assign(new Error(`Resend a refuzat emailul: ${error.message}`), {
      statusCode: (error as { statusCode?: number | null }).statusCode ?? null,
      resendName: error.name,
    })
  }
  return { sent: true, id: data?.id ?? null }
}

// ——— HTML pentru clienții de email (tabele, stiluri inline) ———

export const COLOR = { ink: '#1C1A17', paper: '#F3F1EC', accent: '#C2410C', line: '#DDD8CF', muted: '#6B645B' }
export const FONT = 'Arial, Helvetica, sans-serif'

export const escapeHtml = (value: string): string =>
  value.replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!,
  )

export const paragraph = (content: string, style = ''): string =>
  `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;line-height:1.55;color:${COLOR.ink};${style}">${content}</p>`

export const title = (content: string): string =>
  `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:24px;line-height:1.25;color:${COLOR.ink}">${content}</h1>`

export const button = (href: string, label: string): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="background:${COLOR.accent};border-radius:6px"><a href="${escapeHtml(href)}" style="display:inline-block;padding:13px 22px;font-family:${FONT};font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none">${label}</a></td></tr></table>`

export const layout = (subject: string, body: string, footer: string): string => `<!doctype html>
<html lang="ro">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:${COLOR.paper}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${COLOR.paper}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border:1px solid ${COLOR.line};border-radius:8px">
<tr><td style="background:${COLOR.ink};border-radius:8px 8px 0 0;padding:16px 24px;font-family:${FONT};font-size:14px;font-weight:bold;letter-spacing:0.14em;color:#ffffff">MATEKA PRO DISTRIBUTION</td></tr>
<tr><td style="padding:24px">${body}</td></tr>
</table>
<p style="max-width:600px;margin:14px auto 0;font-family:${FONT};font-size:12px;line-height:1.5;color:${COLOR.muted}">${footer}</p>
</td></tr></table>
</body>
</html>`

/**
 * Emailul cu linkul de parolă. `invite`: contul e nou (colegul nu are încă parolă);
 * `reset`: și-a uitat parola. Linkul e bun 24 de ore.
 */
export const passwordLinkEmail = (input: {
  name: string
  url: string
  kind: 'invite' | 'reset'
}): Omit<EmailMessage, 'to'> => {
  const invite = input.kind === 'invite'
  const subject = invite ? 'Contul tău în adminul Mateka' : 'Parolă nouă pentru adminul Mateka'
  const intro = invite
    ? 'Ți-am făcut cont în adminul Mateka. Ca să intri, pune-ți o parolă de aici:'
    : 'Ai cerut o parolă nouă pentru adminul Mateka. O poți pune de aici:'
  const action = invite ? 'Pune-ți parola' : 'Pune parola nouă'
  const note = invite
    ? 'Linkul e bun 24 de ore. Dacă expiră, cere-i administratorului unul nou.'
    : 'Linkul e bun 24 de ore. Dacă n-ai cerut tu parola nouă, nu face nimic: parola veche rămâne.'
  const html = layout(
    subject,
    [
      title(escapeHtml(subject)),
      paragraph(`Bună, ${escapeHtml(input.name)}!`),
      paragraph(escapeHtml(intro)),
      button(input.url, action),
      paragraph(escapeHtml(note), `color:${COLOR.muted};font-size:14px`),
    ].join(''),
    'Primești emailul pentru că ai cont în adminul Mateka Pro Distribution.',
  )
  const text = `Bună, ${input.name}!\n\n${intro}\n${input.url}\n\n${note}\n`
  return { subject, html, text }
}
