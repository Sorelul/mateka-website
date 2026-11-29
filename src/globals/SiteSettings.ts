import type { GlobalConfig } from 'payload'

import { allow, anyone, can, hiddenWithout } from '@/access'
import { revalidateGlobalAfterChange } from '@/lib/revalidate'

/**
 * Date de contact și texte pe care proprietarul le poate schimba fără cod.
 * Câmpurile goale nu apar pe site.
 */
export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: 'Setări site',
  admin: { group: 'Administrare', hidden: hiddenWithout('setari') },
  access: {
    read: anyone,
    update: allow('setari', 'update'),
  },
  hooks: {
    afterChange: [revalidateGlobalAfterChange],
  },
  fields: [
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Contact',
          fields: [
            { name: 'address', type: 'text', label: 'Adresă' },
            {
              name: 'phones',
              type: 'array',
              label: 'Telefoane',
              labels: { singular: 'Telefon', plural: 'Telefoane' },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'number',
                      type: 'text',
                      label: 'Număr',
                      required: true,
                      admin: { placeholder: '0722 523 308' },
                    },
                    { name: 'label', type: 'text', label: 'Etichetă (opțional)' },
                  ],
                },
              ],
            },
            {
              name: 'whatsapp',
              type: 'text',
              label: 'Număr WhatsApp',
              admin: { placeholder: '0722 523 308' },
            },
            { name: 'email', type: 'email', label: 'Email' },
            { name: 'openingHours', type: 'textarea', label: 'Program', admin: { placeholder: 'Luni–Vineri 08–17\nSâmbătă 08–13' } },
            { name: 'mapsUrl', type: 'text', label: 'Link Google Maps' },
            { name: 'wazeUrl', type: 'text', label: 'Link Waze' },
            {
              type: 'row',
              fields: [
                { name: 'facebookUrl', type: 'text', label: 'Facebook' },
                { name: 'instagramUrl', type: 'text', label: 'Instagram' },
              ],
            },
          ],
        },
        {
          label: 'Texte',
          fields: [
            {
              name: 'responseTime',
              type: 'text',
              label: 'În cât timp sunați înapoi',
              admin: { placeholder: 'în 2 ore lucrătoare' },
            },
            {
              name: 'onOrderLeadTime',
              type: 'text',
              label: 'Termen pentru produse aduse la comandă',
              admin: { placeholder: '3–5 zile lucrătoare' },
            },
            {
              name: 'deliveryInfo',
              type: 'textarea',
              label: 'Livrare (zone și condiții)',
            },
          ],
        },
        {
          label: 'Notificări',
          fields: [
            {
              name: 'quoteNotificationEmails',
              type: 'array',
              label: 'Unde vin cererile de ofertă noi',
              labels: { singular: 'Adresă', plural: 'Adrese' },
              admin: {
                description:
                  'Fiecare adresă primește un email la fiecare cerere nouă, cu poza atașată. Dacă lista e goală, folosim emailul de contact.',
              },
              // Adresele interne nu apar în API-ul public al setărilor.
              access: { read: ({ req }) => can(req.user, 'setari', 'read') },
              fields: [{ name: 'email', type: 'email', label: 'Email', required: true }],
            },
            {
              name: 'sendClientConfirmation',
              type: 'checkbox',
              label: 'Trimite clientului o confirmare pe email (dacă și-a lăsat adresa)',
              defaultValue: true,
              access: { read: ({ req }) => can(req.user, 'setari', 'read') },
            },
          ],
        },
      ],
    },
  ],
}
