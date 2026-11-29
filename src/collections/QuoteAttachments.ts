import path from 'path'
import { fileURLToPath } from 'url'
import type { CollectionConfig } from 'payload'

import { QUOTE_ATTACHMENT_TYPES } from '../lib/attachments'

const dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Poze/PDF-uri trimise de clienți odată cu cererea (ex.: lista scrisă de mână).
 * Separat de Media, care e public: aici citesc doar utilizatorii logați
 * (accesul implicit Payload), iar fișierele stau în afara folderului public.
 */
export const QuoteAttachments: CollectionConfig = {
  slug: 'quote-attachments',
  labels: { singular: 'Atașament cerere', plural: 'Atașamente cereri' },
  admin: {
    group: 'Vânzări',
    defaultColumns: ['filename', 'mimeType', 'filesize', 'createdAt'],
  },
  upload: {
    staticDir: path.resolve(dirname, '../../uploads/quote-attachments'),
    // Listă explicită: fără SVG (poate conține scripturi) de la vizitatori anonimi.
    mimeTypes: [...QUOTE_ATTACHMENT_TYPES],
  },
  fields: [],
}
