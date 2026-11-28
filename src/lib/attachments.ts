/** Ce fel de fișiere pot atașa clienții la cerere (poza listei sau un PDF). */
export const QUOTE_ATTACHMENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
  'application/pdf',
] as const

export const QUOTE_ATTACHMENT_ACCEPT = QUOTE_ATTACHMENT_TYPES.join(',')

export const QUOTE_ATTACHMENT_MAX_BYTES = 10_000_000

export const isAllowedAttachmentType = (type: string): boolean =>
  (QUOTE_ATTACHMENT_TYPES as readonly string[]).includes(type)
