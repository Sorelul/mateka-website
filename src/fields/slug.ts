import type { TextField } from 'payload'

import { slugify } from '@/lib/slugify'

/** Câmp `slug` unic, generat din `sourceField` dacă e lăsat gol. */
export const slugField = (sourceField = 'title'): TextField => ({
  name: 'slug',
  type: 'text',
  label: 'Slug (URL)',
  unique: true,
  index: true,
  admin: {
    position: 'sidebar',
    description: 'Se completează singur din nume. Schimbă-l doar dacă știi de ce.',
  },
  hooks: {
    beforeValidate: [
      ({ value, data }) => {
        if (typeof value === 'string' && value.trim()) return slugify(value)
        const source = data?.[sourceField]
        return typeof source === 'string' ? slugify(source) : value
      },
    ],
  },
})
