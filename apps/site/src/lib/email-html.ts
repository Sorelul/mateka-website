/**
 * Piesele de HTML din care sunt făcute emailurile (cereri, confirmări, oferte).
 *
 * HTML-ul e scris pentru clienții de email (tabele, stiluri inline, fonturi de sistem),
 * nu pentru browser: Gmail și Outlook ignoră <style> și CSS-ul modern.
 */
import type { SiteSetting } from '@/payload-types'

export const COLOR = { ink: '#1C1A17', paper: '#F3F1EC', accent: '#C2410C', line: '#DDD8CF', muted: '#6B645B' }
export const FONT = 'Arial, Helvetica, sans-serif'

export const escapeHtml = (value: string): string =>
  value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)

export const withBreaks = (value: string): string => escapeHtml(value).replace(/\n/g, '<br>')

export const cell = (content: string, style = ''): string =>
  `<td style="padding:10px 12px;border-bottom:1px solid ${COLOR.line};font-family:${FONT};font-size:15px;line-height:1.4;color:${COLOR.ink};${style}">${content}</td>`

export const headCell = (content: string, style = ''): string =>
  `<th style="padding:8px 12px;border-bottom:2px solid ${COLOR.ink};font-family:${FONT};font-size:12px;letter-spacing:0.06em;text-transform:uppercase;text-align:left;color:${COLOR.muted};${style}">${content}</th>`

export const table = (head: string, rows: string): string =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 20px"><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`

export const heading = (content: string): string =>
  `<h2 style="margin:28px 0 10px;font-family:${FONT};font-size:18px;line-height:1.3;color:${COLOR.ink}">${content}</h2>`

export const title = (content: string, style = ''): string =>
  `<h1 style="margin:0 0 16px;font-family:${FONT};font-size:24px;line-height:1.25;color:${COLOR.ink};${style}">${content}</h1>`

export const paragraph = (content: string, style = ''): string =>
  `<p style="margin:0 0 14px;font-family:${FONT};font-size:15px;line-height:1.55;color:${COLOR.ink};${style}">${content}</p>`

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

/** Subsolul emailurilor către clienți: adresa, programul, site-ul și de ce primesc emailul. */
export const clientFooterHtml = (settings: SiteSetting, siteUrl: string, reason: string): string =>
  [
    escapeHtml(settings.address || 'Str. Taberei 47, Tulcea'),
    settings.openingHours ? ` · ${withBreaks(settings.openingHours).replace(/<br>/g, ', ')}` : '',
    ` · <a href="${escapeHtml(siteUrl)}" style="color:${COLOR.muted}">${escapeHtml(siteUrl.replace(/^https?:\/\//, ''))}</a>`,
    `<br>${escapeHtml(reason)}`,
  ].join('')
