import type { CollectionConfig } from 'payload'

import { quoteOfferEndpoints } from '../endpoints/quoteOffer'
import { computeQuoteRequest } from '../hooks/computeQuoteRequest'
import { linkQuoteCustomer } from '../hooks/linkQuoteCustomer'
import { moduleAccess } from '@/access'

/** Câmpuri scrise doar de endpoint-ul care trimite oferta; formularul din admin nu le poate schimba. */
const writtenBySendOffer = { update: () => false }

/**
 * Cererile de ofertă. Vizitatorii le trimit din formularul de pe site (server action, API local);
 * prin REST și în admin lucrează doar cine are drepturi pe modulul „Cereri de ofertă”.
 * Oferta se pregătește în admin (preț pe fiecare rând) și se trimite din panoul „Ofertă”.
 */
export const QuoteRequests: CollectionConfig = {
  slug: 'quote-requests',
  access: moduleAccess('cereri'),
  labels: { singular: 'Cerere de ofertă', plural: 'Cereri de ofertă' },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'customer', 'phone', 'status', 'totalVolumeM3', 'createdAt'],
    group: 'Vânzări',
  },
  defaultSort: '-createdAt',
  hooks: { beforeChange: [linkQuoteCustomer, computeQuoteRequest] },
  endpoints: quoteOfferEndpoints,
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
      name: 'customer',
      type: 'relationship',
      relationTo: 'customers',
      label: 'Client',
      index: true,
      admin: {
        position: 'sidebar',
        description: 'Se alege singur după telefon (sau email). Dacă e greșit, schimbă-l aici.',
      },
    },
    {
      name: 'customerReview',
      type: 'text',
      label: 'De verificat',
      admin: { position: 'sidebar', readOnly: true, condition: (data) => Boolean(data?.customerReview) },
    },
    {
      name: 'customerSummary',
      type: 'ui',
      admin: { position: 'sidebar', components: { Field: '/components/admin/RequestCustomer#RequestCustomer' } },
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
      admin: {
        description:
          'Pentru ofertă, pune prețul pe fiecare rând și salvează: valorile și totalul se calculează singure. Un rând adăugat de mână are nevoie doar de tip, produs, lungime și bucăți; descrierea și dimensiunile se completează la salvare.',
      },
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
          // Nu e obligatoriu în formular: dacă rămâne gol, hook-ul îl completează din produs sau din dimensiuni.
          name: 'label',
          type: 'text',
          label: 'Descriere (la momentul cererii)',
          admin: {
            description:
              'Copie a numelui și dimensiunilor, ca cererea să rămână corectă chiar dacă produsul se schimbă. Lasă gol la rândurile noi.',
          },
        },
        {
          type: 'row',
          fields: [
            {
              name: 'thicknessCm',
              type: 'number',
              label: 'Grosime (cm)',
              admin: { condition: (_, siblingData) => siblingData?.kind !== 'product' },
            },
            {
              name: 'widthCm',
              type: 'number',
              label: 'Lățime (cm)',
              admin: { condition: (_, siblingData) => siblingData?.kind !== 'product' },
            },
            {
              name: 'lengthM',
              type: 'number',
              label: 'Lungime (m)',
              admin: { condition: (_, siblingData) => siblingData?.kind !== 'product' },
            },
            { name: 'quantity', type: 'number', label: 'Cantitate', required: true, min: 1 },
            {
              name: 'volumeM3',
              type: 'number',
              label: 'Volum (m³)',
              admin: { readOnly: true, condition: (_, siblingData) => siblingData?.kind !== 'product' },
            },
          ],
        },
        {
          type: 'row',
          fields: [
            { name: 'unitPrice', type: 'number', label: 'Preț (lei cu TVA)', min: 0 },
            {
              name: 'priceBasis',
              type: 'select',
              label: 'Prețul e pe',
              defaultValue: 'm3',
              options: [
                { label: 'm³', value: 'm3' },
                { label: 'bucată', value: 'piece' },
              ],
              admin: { condition: (_, siblingData) => siblingData?.kind !== 'product' },
            },
            { name: 'lineTotal', type: 'number', label: 'Valoare (lei)', admin: { readOnly: true } },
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
      name: 'offer',
      type: 'group',
      label: 'Ofertă',
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'deliveryCost',
              type: 'number',
              label: 'Transport (lei cu TVA)',
              min: 0,
              admin: { description: 'Doar la livrare. Pune 0 dacă e gratuit.' },
            },
            { name: 'validDays', type: 'number', label: 'Valabilă (zile)', defaultValue: 7, min: 1 },
            { name: 'total', type: 'number', label: 'Total ofertă (lei cu TVA)', admin: { readOnly: true } },
          ],
        },
        {
          name: 'note',
          type: 'textarea',
          label: 'Mesaj pentru client',
          admin: { description: 'Apare în ofertă. De exemplu: „Livrăm marți. Cheresteaua e uscată.”' },
        },
        {
          name: 'sendPanel',
          type: 'ui',
          admin: { components: { Field: '/components/admin/QuoteOfferPanel#QuoteOfferPanel' } },
        },
        {
          type: 'row',
          fields: [
            {
              name: 'sentAt',
              type: 'date',
              label: 'Trimisă la',
              access: writtenBySendOffer,
              admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime', displayFormat: 'd MMM yyyy, HH:mm' } },
            },
            {
              name: 'sentVia',
              type: 'select',
              label: 'Trimisă pe',
              access: writtenBySendOffer,
              options: [
                { label: 'Email', value: 'email' },
                { label: 'WhatsApp', value: 'whatsapp' },
              ],
              admin: { readOnly: true },
            },
            {
              name: 'validUntil',
              type: 'date',
              label: 'Valabilă până pe',
              access: writtenBySendOffer,
              admin: { readOnly: true, date: { pickerAppearance: 'dayOnly', displayFormat: 'd MMM yyyy' } },
            },
          ],
        },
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
