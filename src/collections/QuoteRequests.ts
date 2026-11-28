import type { CollectionConfig } from 'payload'

/**
 * Cererile de ofertă. Se creează doar din server action (Local API), nu prin REST:
 * accesul implicit Payload cere utilizator logat pentru orice operație.
 */
export const QuoteRequests: CollectionConfig = {
  slug: 'quote-requests',
  labels: { singular: 'Cerere de ofertă', plural: 'Cereri de ofertă' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'phone', 'status', 'totalPieces', 'totalVolumeM3', 'createdAt'],
    group: 'Cereri',
  },
  defaultSort: '-createdAt',
  fields: [
    {
      name: 'status',
      type: 'select',
      label: 'Stare',
      required: true,
      defaultValue: 'new',
      options: [
        { label: 'Nouă', value: 'new' },
        { label: 'În lucru', value: 'in_progress' },
        { label: 'Ofertă trimisă', value: 'quoted' },
        { label: 'Câștigată', value: 'won' },
        { label: 'Pierdută', value: 'lost' },
      ],
      admin: { position: 'sidebar' },
    },
    {
      type: 'row',
      fields: [
        { name: 'name', type: 'text', label: 'Nume', required: true },
        { name: 'phone', type: 'text', label: 'Telefon', required: true },
        { name: 'email', type: 'email', label: 'Email' },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'delivery',
          type: 'select',
          label: 'Livrare',
          required: true,
          defaultValue: 'pickup',
          options: [
            { label: 'Ridică de la depozit', value: 'pickup' },
            { label: 'Livrare în Tulcea', value: 'city' },
            { label: 'Livrare în județ', value: 'county' },
          ],
        },
        { name: 'address', type: 'text', label: 'Adresa de livrare' },
      ],
    },
    { name: 'message', type: 'textarea', label: 'Mesajul clientului' },
    {
      name: 'items',
      type: 'array',
      label: 'Produse cerute',
      labels: { singular: 'Rând', plural: 'Rânduri' },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'kind',
              type: 'select',
              label: 'Tip rând',
              defaultValue: 'lumber',
              options: [
                { label: 'Cherestea', value: 'lumber' },
                { label: 'Produs', value: 'product' },
              ],
            },
            { name: 'product', type: 'relationship', label: 'Produs', relationTo: 'products' },
          ],
        },
        {
          name: 'label',
          type: 'text',
          label: 'Descriere (la momentul cererii)',
          required: true,
          admin: { description: 'Copie a numelui și dimensiunilor, ca cererea să rămână corectă chiar dacă produsul se schimbă.' },
        },
        {
          type: 'row',
          fields: [
            { name: 'thicknessCm', type: 'number', label: 'Grosime (cm)' },
            { name: 'widthCm', type: 'number', label: 'Lățime (cm)' },
            { name: 'lengthM', type: 'number', label: 'Lungime (m)' },
            { name: 'quantity', type: 'number', label: 'Bucăți', required: true, min: 1 },
            { name: 'volumeM3', type: 'number', label: 'Volum (m³)', admin: { readOnly: true } },
          ],
        },
      ],
    },
    {
      type: 'row',
      fields: [
        { name: 'totalPieces', type: 'number', label: 'Total bucăți', admin: { readOnly: true } },
        { name: 'totalVolumeM3', type: 'number', label: 'Volum total (m³)', admin: { readOnly: true } },
      ],
    },
    {
      name: 'attachments',
      type: 'upload',
      label: 'Atașamente',
      relationTo: 'quote-attachments',
      hasMany: true,
    },
    { name: 'internalNotes', type: 'textarea', label: 'Note interne' },
    {
      name: 'consentAt',
      type: 'date',
      label: 'Acord date personale',
      admin: { position: 'sidebar', readOnly: true, date: { pickerAppearance: 'dayAndTime' } },
    },
    {
      name: 'source',
      type: 'group',
      label: 'De unde a venit',
      admin: { position: 'sidebar' },
      fields: [
        { name: 'page', type: 'text', label: 'Pagina' },
        { name: 'referrer', type: 'text', label: 'Referrer' },
        { name: 'utmSource', type: 'text', label: 'utm_source' },
        { name: 'utmMedium', type: 'text', label: 'utm_medium' },
        { name: 'utmCampaign', type: 'text', label: 'utm_campaign' },
        {
          // Amprenta IP-ului (nu IP-ul în clar), doar ca să numărăm cererile recente: src/lib/quote-limits.ts.
          name: 'ipHash',
          type: 'text',
          index: true,
          admin: { hidden: true },
        },
      ],
    },
  ],
}
