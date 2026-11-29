import type { CollectionConfig } from 'payload'

import { lexicalEditor } from '@payloadcms/richtext-lexical'

import { allow, hiddenWithout, publishedOrStaff } from '@/access'
import { productDescriptionFeatures } from '@/fields/richText'
import { slugField } from '@/fields/slug'
import { LUMBER_TYPES } from '@/lib/lumber'
import { revalidateAfterChange, revalidateAfterDelete } from '@/lib/revalidate'

const isLumber = (data: Record<string, unknown> | undefined) => data?.kind === 'lumber'

const requiredForLumber = (label: string) => (value: unknown, { data }: { data: unknown }) => {
  const doc = data as Record<string, unknown> | undefined
  if (!isLumber(doc)) return true
  const isEmpty = value === null || value === undefined || (Array.isArray(value) && value.length === 0)
  return isEmpty ? `${label} e obligatoriu pentru cherestea.` : true
}

export const Products: CollectionConfig = {
  slug: 'products',
  labels: { singular: 'Produs', plural: 'Produse' },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['title', 'category', 'kind', 'saleMode', 'availability', '_status'],
    group: 'Catalog',
    hidden: hiddenWithout('produse'),
    listSearchableFields: ['title', 'sku', 'supplierSku'],
  },
  access: {
    read: publishedOrStaff('produse'),
    readVersions: allow('produse', 'read'),
    create: allow('produse', 'create'),
    update: allow('produse', 'update'),
    delete: allow('produse', 'delete'),
  },
  versions: {
    drafts: true,
  },
  // Cheia pentru importurile de la furnizori: același cod de furnizor nu poate apărea de două ori.
  indexes: [{ fields: ['supplier', 'supplierSku'], unique: true }],
  hooks: {
    afterChange: [revalidateAfterChange],
    afterDelete: [revalidateAfterDelete],
    beforeValidate: [
      ({ data }) => {
        // Cheresteaua are preț personalizat (pe m³, după cantitate): nu se afișează niciodată.
        if (data && data.kind === 'lumber') {
          data.saleMode = 'quote'
          data.price = null
        }
        return data
      },
    ],
  },
  fields: [
    { name: 'title', type: 'text', label: 'Nume', required: true },
    slugField(),
    {
      name: 'legacySlugs',
      type: 'text',
      label: 'Adrese vechi',
      hasMany: true,
      index: true,
      admin: {
        position: 'sidebar',
        description: 'Slug-uri de pe site-ul vechi (/produs/…) care redirecționează aici.',
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'General',
          fields: [
            {
              name: 'kind',
              type: 'select',
              label: 'Tip produs',
              required: true,
              defaultValue: 'standard',
              options: [
                { label: 'Produs obișnuit', value: 'standard' },
                { label: 'Cherestea (pe dimensiuni)', value: 'lumber' },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'category',
                  type: 'relationship',
                  label: 'Categorie',
                  relationTo: 'categories',
                  required: true,
                },
                { name: 'brand', type: 'relationship', label: 'Brand', relationTo: 'brands' },
              ],
            },
            { name: 'images', type: 'upload', label: 'Imagini', relationTo: 'media', hasMany: true },
            { name: 'shortDescription', type: 'textarea', label: 'Descriere scurtă' },
            {
              name: 'description',
              type: 'richText',
              label: 'Descriere',
              editor: lexicalEditor({ features: productDescriptionFeatures }),
            },
            {
              name: 'descriptionImages',
              type: 'upload',
              label: 'Imagini sub descriere',
              relationTo: 'media',
              hasMany: true,
              admin: { description: 'Ex.: culorile disponibile sau detalii tehnice. Apar într-o grilă sub descriere.' },
            },
            {
              name: 'specs',
              type: 'array',
              label: 'Specificații',
              labels: { singular: 'Specificație', plural: 'Specificații' },
              fields: [
                {
                  type: 'row',
                  fields: [
                    { name: 'label', type: 'text', label: 'Caracteristică', required: true },
                    { name: 'value', type: 'text', label: 'Valoare', required: true },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Cherestea',
          description: 'Doar pentru produsele de tip „Cherestea”.',
          fields: [
            {
              name: 'lumber',
              type: 'group',
              label: 'Dimensiuni',
              admin: { condition: (data) => isLumber(data) },
              fields: [
                {
                  name: 'lumberType',
                  type: 'select',
                  label: 'Tip',
                  options: LUMBER_TYPES.map(({ label, value }) => ({ label, value })),
                  validate: requiredForLumber('Tipul'),
                },
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'thicknessCm',
                      type: 'number',
                      label: 'Grosime (cm)',
                      min: 0.5,
                      admin: { step: 0.5 },
                      validate: requiredForLumber('Grosimea'),
                    },
                    {
                      name: 'widthCm',
                      type: 'number',
                      label: 'Lățime (cm)',
                      min: 0.5,
                      admin: { step: 0.5 },
                      validate: requiredForLumber('Lățimea'),
                    },
                  ],
                },
                {
                  name: 'lengthsM',
                  type: 'number',
                  label: 'Lungimi disponibile (m)',
                  hasMany: true,
                  min: 0.5,
                  admin: { description: 'Ex.: 3, 4, 5, 6' },
                  validate: requiredForLumber('Cel puțin o lungime'),
                },
                { name: 'species', type: 'text', label: 'Esență (opțional)' },
              ],
            },
          ],
        },
        {
          label: 'Preț și stoc',
          fields: [
            {
              name: 'saleMode',
              type: 'select',
              label: 'Cum se vinde',
              required: true,
              defaultValue: 'quote',
              options: [
                { label: 'Doar la cerere (fără preț pe site)', value: 'quote' },
                { label: 'Preț afișat + cerere de ofertă', value: 'price' },
                { label: 'Vândut online (în curând)', value: 'online' },
              ],
              admin: {
                description: 'Cheresteaua rămâne mereu „doar la cerere”.',
              },
            },
            {
              type: 'row',
              admin: { condition: (data) => data?.saleMode !== 'quote' && !isLumber(data) },
              fields: [
                { name: 'price', type: 'number', label: 'Preț (lei, cu TVA)', min: 0 },
                {
                  name: 'priceUnit',
                  type: 'select',
                  label: 'Unitate',
                  defaultValue: 'buc',
                  options: [
                    { label: 'bucată', value: 'buc' },
                    { label: 'sac', value: 'sac' },
                    { label: 'metru', value: 'm' },
                    { label: 'm²', value: 'm2' },
                    { label: 'm³', value: 'm3' },
                    { label: 'kg', value: 'kg' },
                    { label: 'litru', value: 'l' },
                    { label: 'set', value: 'set' },
                    { label: 'palet', value: 'palet' },
                  ],
                },
                { name: 'priceNote', type: 'text', label: 'Notă la preț', admin: { placeholder: 'ex.: de la' } },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'availability',
                  type: 'select',
                  label: 'Disponibilitate',
                  required: true,
                  defaultValue: 'in_stock',
                  options: [
                    { label: 'În stoc', value: 'in_stock' },
                    { label: 'La comandă', value: 'on_order' },
                    { label: 'La cerere', value: 'on_request' },
                  ],
                },
                {
                  name: 'leadTimeDays',
                  type: 'number',
                  label: 'Termen (zile)',
                  min: 1,
                  admin: { condition: (_, siblingData) => siblingData?.availability === 'on_order' },
                },
              ],
            },
          ],
        },
        {
          label: 'Furnizor',
          fields: [
            {
              type: 'row',
              fields: [
                { name: 'supplier', type: 'relationship', label: 'Furnizor', relationTo: 'suppliers' },
                { name: 'supplierSku', type: 'text', label: 'Cod la furnizor' },
                { name: 'sku', type: 'text', label: 'Cod intern' },
              ],
            },
            {
              name: 'lockedFields',
              type: 'select',
              label: 'Câmpuri blocate la import',
              hasMany: true,
              admin: {
                description: 'Ce ai modificat manual și nu vrei să fie suprascris de importul de la furnizor.',
              },
              options: [
                { label: 'Nume', value: 'title' },
                { label: 'Descriere', value: 'description' },
                { label: 'Imagini', value: 'images' },
                { label: 'Specificații', value: 'specs' },
                { label: 'Preț', value: 'price' },
                { label: 'Disponibilitate', value: 'availability' },
              ],
            },
          ],
        },
        {
          label: 'SEO',
          fields: [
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
        },
      ],
    },
  ],
}
