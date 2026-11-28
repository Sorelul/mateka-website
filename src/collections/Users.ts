import type { CollectionConfig } from 'payload'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Utilizator', plural: 'Utilizatori' },
  admin: {
    useAsTitle: 'email',
    group: 'Administrare',
  },
  auth: true,
  fields: [{ name: 'name', type: 'text', label: 'Nume' }],
}
