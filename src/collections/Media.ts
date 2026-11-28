import type { CollectionConfig } from 'payload'

import { anyone } from '@/access'

/** Imagini publice: produse, categorii, branduri, pagini. */
export const Media: CollectionConfig = {
  slug: 'media',
  labels: { singular: 'Imagine', plural: 'Imagini' },
  admin: {
    group: 'Catalog',
  },
  access: {
    read: anyone,
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      label: 'Text alternativ',
      required: true,
      admin: { description: 'Ce se vede în imagine, pentru Google și cititoare de ecran.' },
    },
  ],
  upload: {
    mimeTypes: ['image/*'],
  },
}
