import type { CollectionAfterReadHook, CollectionBeforeChangeHook, CollectionConfig } from 'payload'

import { customerMergeEndpoint } from '../endpoints/customerMerge'
import { emailKey, phoneKey } from '../lib/customers'
import type { Customer } from '../payload-types'
import { moduleAccess } from '@/access'

/**
 * Normalizează telefoanele și emailurile (cheile după care recunoaștem clientul), scoate dublurile,
 * completează autorul și data notelor noi și textul după care caută lista din admin.
 */
const prepareCustomer: CollectionBeforeChangeHook<Customer> = ({ data, req }) => {
  if (Array.isArray(data.phones)) {
    // Dublurile (același număr scris altfel) dispar; un număr care nu se poate normaliza (ex.: un
    // interior scurt) rămâne, doar că nu se folosește la recunoașterea clientului.
    const seen = new Set<string>()
    data.phones = data.phones
      .map((phone) => ({ ...phone, normalized: phoneKey(phone.number) }))
      .filter((phone) => !phone.normalized || (!seen.has(phone.normalized) && Boolean(seen.add(phone.normalized))))
    data.primaryPhone = data.phones[0]?.number ?? null
  }
  if (Array.isArray(data.emails)) {
    const seen = new Set<string>()
    data.emails = data.emails
      .map((email) => ({ ...email, normalized: emailKey(email.email) }))
      .filter((email) => !email.normalized || (!seen.has(email.normalized) && Boolean(seen.add(email.normalized))))
  }
  if (Array.isArray(data.notes)) {
    const now = new Date().toISOString()
    data.notes = data.notes.map((note) => ({
      ...note,
      writtenAt: note.writtenAt ?? now,
      author: note.author ?? req.user?.id ?? null,
    }))
  }
  if (data.name !== undefined || data.phones || data.emails || data.company !== undefined || data.cui !== undefined) {
    data.searchText = [
      data.name,
      data.company,
      data.cui,
      ...(data.phones ?? []).flatMap((phone) => [phone.number, phone.normalized]),
      ...(data.emails ?? []).map((email) => email.normalized),
    ]
      .filter(Boolean)
      .join(' ')
  }
  return data
}

/**
 * Câte cereri are clientul și când a fost ultima: calculate la citire, din cereri, ca să nu se
 * strice după ștergeri sau mutări între clienți. Interogările interne (potrivirea la o cerere
 * nouă) le sar, prin `context.skipCustomerStats`.
 */
const addRequestStats: CollectionAfterReadHook<Customer> = async ({ doc, req, context }) => {
  if (context?.skipCustomerStats) return doc
  const { docs, totalDocs } = await req.payload.find({
    collection: 'quote-requests',
    where: { customer: { equals: doc.id } },
    sort: '-createdAt',
    limit: 1,
    depth: 0,
    select: { createdAt: true },
    req,
    overrideAccess: true,
  })
  return { ...doc, requestCount: totalDocs, lastRequestAt: docs[0]?.createdAt ?? null }
}

export const Customers: CollectionConfig = {
  slug: 'customers',
  access: moduleAccess('clienti'),
  labels: { singular: 'Client', plural: 'Clienți' },
  admin: {
    group: 'Vânzări',
    useAsTitle: 'name',
    defaultColumns: ['name', 'kind', 'primaryPhone', 'company', 'requestCount', 'lastRequestAt'],
    listSearchableFields: ['name', 'searchText'],
    description:
      'Se creează singuri din cererile de pe site: același telefon înseamnă același client. Când legătura e nesigură, cererea apare „de verificat”.',
  },
  defaultSort: '-updatedAt',
  hooks: {
    beforeChange: [prepareCustomer],
    afterRead: [addRequestStats],
  },
  endpoints: [customerMergeEndpoint],
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Detalii',
          fields: [
            { name: 'name', type: 'text', label: 'Nume', required: true },
            {
              type: 'row',
              fields: [
                {
                  name: 'kind',
                  type: 'select',
                  label: 'Tip',
                  required: true,
                  defaultValue: 'person',
                  options: [
                    { label: 'Persoană fizică', value: 'person' },
                    { label: 'Firmă', value: 'company' },
                    { label: 'Meseriaș / constructor', value: 'tradesman' },
                  ],
                },
                { name: 'company', type: 'text', label: 'Firmă' },
                { name: 'cui', type: 'text', label: 'CUI' },
              ],
            },
            {
              name: 'phones',
              type: 'array',
              label: 'Telefoane',
              labels: { singular: 'Telefon', plural: 'Telefoane' },
              admin: {
                description:
                  'După telefon recunoaștem clientul la o cerere nouă. Un telefon de birou folosit de mai mulți oameni mai bine îl treci la firmă.',
              },
              fields: [
                { name: 'number', type: 'text', label: 'Număr', required: true },
                { name: 'normalized', type: 'text', index: true, admin: { hidden: true } },
              ],
            },
            {
              name: 'emails',
              type: 'array',
              label: 'Emailuri',
              labels: { singular: 'Email', plural: 'Emailuri' },
              fields: [
                { name: 'email', type: 'email', label: 'Email', required: true },
                { name: 'normalized', type: 'text', index: true, admin: { hidden: true } },
              ],
            },
            { name: 'address', type: 'textarea', label: 'Adresă' },
            {
              name: 'tags',
              type: 'text',
              hasMany: true,
              label: 'Etichete',
              admin: { description: 'Ce vrei să știi dintr-o privire: „client fidel”, „livrare doar dimineața”…' },
            },
          ],
        },
        {
          label: 'Cereri',
          fields: [
            {
              name: 'requests',
              type: 'join',
              label: 'Cererile clientului',
              collection: 'quote-requests',
              on: 'customer',
              defaultSort: '-createdAt',
              defaultLimit: 25,
              admin: { allowCreate: false, defaultColumns: ['createdAt', 'status', 'totalVolumeM3', 'offer.total'] },
            },
          ],
        },
        {
          label: 'Note',
          fields: [
            {
              name: 'notes',
              type: 'array',
              label: 'Note',
              labels: { singular: 'Notă', plural: 'Note' },
              admin: {
                description: 'Ce s-a vorbit, ce preferă, ce s-a promis. Autorul și data se completează singure.',
                components: { RowLabel: '/components/admin/NoteRowLabel#NoteRowLabel' },
              },
              fields: [
                { name: 'text', type: 'textarea', label: 'Notă', required: true },
                {
                  type: 'row',
                  fields: [
                    { name: 'author', type: 'relationship', relationTo: 'users', label: 'Scrisă de', admin: { readOnly: true } },
                    {
                      name: 'writtenAt',
                      type: 'date',
                      label: 'La',
                      admin: { readOnly: true, date: { pickerAppearance: 'dayAndTime', displayFormat: 'd MMM yyyy, HH:mm' } },
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Fișiere',
          fields: [
            {
              name: 'files',
              type: 'upload',
              relationTo: 'customer-files',
              hasMany: true,
              label: 'Fișiere',
              admin: { description: 'Contracte, facturi, poze, schițe. Se văd doar în admin.' },
            },
          ],
        },
      ],
    },
    {
      name: 'summary',
      type: 'ui',
      admin: { position: 'sidebar', components: { Field: '/components/admin/CustomerSummary#CustomerSummary' } },
    },
    {
      name: 'mergePanel',
      type: 'ui',
      admin: { position: 'sidebar', components: { Field: '/components/admin/CustomerMergePanel#CustomerMergePanel' } },
    },
    // Coloane pentru lista de clienți; pe pagina clientului le arată rezumatul, deci aici nu apar.
    {
      name: 'requestCount',
      type: 'number',
      label: 'Cereri',
      virtual: true,
      admin: { readOnly: true, condition: () => false },
    },
    {
      name: 'lastRequestAt',
      type: 'date',
      label: 'Ultima cerere',
      virtual: true,
      admin: { readOnly: true, condition: () => false, date: { displayFormat: 'd MMM yyyy' } },
    },
    {
      name: 'source',
      type: 'select',
      label: 'Creat din',
      defaultValue: 'manual',
      options: [
        { label: 'Cerere de pe site', value: 'site' },
        { label: 'Adăugat în admin', value: 'manual' },
      ],
      admin: { position: 'sidebar', readOnly: true },
    },
    { name: 'primaryPhone', type: 'text', label: 'Telefon', admin: { readOnly: true, condition: () => false } },
    { name: 'searchText', type: 'text', index: true, admin: { hidden: true } },
  ],
}
