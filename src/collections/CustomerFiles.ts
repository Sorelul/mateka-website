import path from 'path'
import { fileURLToPath } from 'url'
import type { CollectionConfig } from 'payload'
import { allow } from '@/access'

const dirname = path.dirname(fileURLToPath(import.meta.url))

/**
 * Fișierele de pe pagina unui client: contracte, facturi, poze, schițe. Private, ca atașamentele
 * cererilor: le vede doar cine are „Vede” la clienți, iar fișierele stau în afara folderului public. Le urcă doar colegii din admin, deci lista de tipuri e mai largă.
 */
export const CustomerFiles: CollectionConfig = {
  slug: 'customer-files',
  access: {
    read: allow('clienti', 'read'),
    create: allow('clienti', 'create', 'update'),
    update: allow('clienti', 'update'),
    delete: allow('clienti', 'delete'),
  },
  labels: { singular: 'Fișier client', plural: 'Fișiere clienți' },
  admin: {
    group: 'Vânzări',
    useAsTitle: 'title',
    defaultColumns: ['title', 'filename', 'mimeType', 'createdAt'],
  },
  upload: {
    staticDir: path.resolve(dirname, '../../uploads/customer-files'),
    // Fără SVG și HTML: pot conține scripturi.
    mimeTypes: [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/heic',
      'image/heif',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
      'text/plain',
    ],
  },
  fields: [
    { name: 'title', type: 'text', label: 'Titlu', admin: { description: 'Ex.: „Contract 2026”, „Factura 1043”. Gol = numele fișierului.' } },
    { name: 'note', type: 'textarea', label: 'Notă' },
  ],
  hooks: {
    beforeChange: [
      ({ data }) => {
        if (!data.title?.trim() && data.filename) data.title = data.filename
        return data
      },
    ],
  },
}
