import type { GlobalConfig } from 'payload'

import { anyone } from '@/access'
import { revalidateGlobalAfterChange } from '@/lib/revalidate'

/**
 * Date de contact și texte pe care proprietarul le poate schimba fără cod.
 * Câmpurile goale nu apar pe site.
 */
export const SiteSettings: GlobalConfig = {
  slug: 'site-settings',
  label: 'Setări site',
  access: {
    read: anyone,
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
      ],
    },
  ],
}
