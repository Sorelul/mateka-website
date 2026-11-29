import type { CollectionConfig } from 'payload'

import { allow, anyone, hiddenWithout } from '@/access'

/** Imagini publice: produse, categorii, branduri, pagini. */
export const Media: CollectionConfig = {
  slug: 'media',
  labels: { singular: 'Imagine', plural: 'Imagini' },
  admin: {
    group: 'Catalog',
    hidden: hiddenWithout('produse'),
  },
  // Pozele sunt publice (site-ul le afișează); în admin le pune cine lucrează la produse.
  access: {
    read: anyone,
    create: allow('produse', 'create', 'update'),
    update: allow('produse', 'update'),
    delete: allow('produse', 'delete'),
  },
  fields: [
    {
      name: 'alt',
      type: 'text',
      label: 'Text alternativ',
      required: true,
      admin: { description: 'Ce se vede în imagine, pentru Google și cititoare de ecran.' },
    },
    {
      name: 'sourceUrl',
      type: 'text',
      label: 'Sursa importului',
      index: true,
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Adresa originală, pentru imaginile importate (ca importul să nu le dubleze).',
        condition: (data) => Boolean(data?.sourceUrl),
      },
    },
  ],
  upload: {
    mimeTypes: ['image/*'],
  },
}
