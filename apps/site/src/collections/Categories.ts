import type { CollectionConfig } from 'payload'

import { allow, anyone, hiddenWithout } from '@/access'
import { slugField } from '@/fields/slug'
import { revalidateAfterChange, revalidateAfterDelete } from '@/lib/revalidate'

export const Categories: CollectionConfig = {
  slug: 'categories',
  labels: { singular: 'Categorie', plural: 'Categorii' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'parent', 'order'],
    group: 'Catalog',
    hidden: hiddenWithout('categorii'),
  },
  access: {
    read: anyone,
    create: allow('categorii', 'create'),
    update: allow('categorii', 'update'),
    delete: allow('categorii', 'delete'),
  },
  defaultSort: 'order',
  hooks: {
    afterChange: [revalidateAfterChange],
    afterDelete: [revalidateAfterDelete],
  },
  fields: [
    { name: 'title', type: 'text', label: 'Nume', required: true },
    slugField(),
    {
      name: 'parent',
      type: 'relationship',
      label: 'Categorie părinte',
      relationTo: 'categories',
      admin: { position: 'sidebar' },
      filterOptions: ({ id }) => (id ? { id: { not_equals: id } } : true),
    },
    {
      name: 'order',
      type: 'number',
      label: 'Ordine',
      defaultValue: 0,
      admin: { position: 'sidebar', description: 'Numerele mici apar primele.' },
    },
    { name: 'description', type: 'textarea', label: 'Descriere scurtă' },
    { name: 'image', type: 'upload', label: 'Imagine', relationTo: 'media' },
    {
      name: 'seo',
      type: 'group',
      label: 'SEO',
      fields: [
        { name: 'metaTitle', type: 'text', label: 'Titlu în Google' },
        { name: 'metaDescription', type: 'textarea', label: 'Descriere în Google' },
      ],
    },
  ],
}
