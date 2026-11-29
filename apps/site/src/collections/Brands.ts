import type { CollectionConfig } from 'payload'

import { allow, anyone, hiddenWithout } from '@/access'
import { slugField } from '@/fields/slug'
import { revalidateAfterChange, revalidateAfterDelete } from '@/lib/revalidate'

export const Brands: CollectionConfig = {
  slug: 'brands',
  labels: { singular: 'Brand', plural: 'Branduri' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'showOnHome', 'order'],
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
    { name: 'name', type: 'text', label: 'Nume', required: true },
    slugField('name'),
    { name: 'logo', type: 'upload', label: 'Logo', relationTo: 'media' },
    { name: 'website', type: 'text', label: 'Site' },
    { name: 'description', type: 'textarea', label: 'Descriere scurtă' },
    {
      name: 'showOnHome',
      type: 'checkbox',
      label: 'Apare pe prima pagină',
      defaultValue: true,
      admin: { position: 'sidebar' },
    },
    {
      name: 'order',
      type: 'number',
      label: 'Ordine',
      defaultValue: 0,
      admin: { position: 'sidebar' },
    },
  ],
}
