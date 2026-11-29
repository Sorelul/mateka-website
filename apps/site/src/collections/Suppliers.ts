import type { CollectionConfig } from 'payload'

import { slugField } from '@/fields/slug'
import { moduleAccess } from '@/access'

/**
 * Furnizorii de la care vin produsele (sursa pentru importuri).
 * Diferit de Branduri: un furnizor poate distribui mai multe branduri.
 * Nu e public: doar pentru admin.
 */
export const Suppliers: CollectionConfig = {
  slug: 'suppliers',
  access: moduleAccess('furnizori'),
  labels: { singular: 'Furnizor', plural: 'Furnizori' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'importSource'],
    group: 'Catalog',
  },
  fields: [
    { name: 'name', type: 'text', label: 'Nume', required: true },
    slugField('name'),
    { name: 'website', type: 'text', label: 'Site' },
    {
      name: 'importSource',
      type: 'select',
      label: 'Sursa importului',
      defaultValue: 'none',
      options: [
        { label: 'Fără import (adăugare manuală)', value: 'none' },
        { label: 'Fișier de la furnizor (CSV/XLSX)', value: 'file' },
        { label: 'Feed (XML/JSON)', value: 'feed' },
        { label: 'Preluare de pe site-ul furnizorului', value: 'scraper' },
      ],
    },
    { name: 'contact', type: 'textarea', label: 'Persoană de contact' },
    { name: 'notes', type: 'textarea', label: 'Note interne' },
  ],
}
