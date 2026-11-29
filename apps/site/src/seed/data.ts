import type { LumberType } from '../lib/lumber'

/**
 * Date inițiale, preluate de pe site-ul vechi (matekaprodistribution.ro, noiembrie 2026).
 * Cheresteaua era un produs per dimensiune+lungime (53 de produse); aici e grupată
 * pe tip + secțiune, cu lungimile disponibile (22 de produse). Dimensiunile sunt luate
 * din numele produselor, care erau mai corecte decât atributele.
 */

export type SeedCategory = { title: string; order: number; children?: string[] }

export const CATEGORIES: SeedCategory[] = [
  { title: 'Cherestea', order: 1 },
  {
    title: 'Materiale de construcții',
    order: 2,
    children: ['BCA', 'Prefabricate', 'Sisteme de pavaj și borduri', 'Tuburi și cămine'],
  },
  {
    title: 'Finisaje și amenajări',
    order: 3,
    children: [
      'Amorse',
      'Aracet construcții și lemn',
      'Diluanți',
      'Grunduri, lacuri și emailuri',
      'Siliconi',
      'Spume poliuretanice',
      'Tencuieli decorative',
      'Vopsele lavabile exterior',
      'Vopsele lavabile interior',
    ],
  },
  { title: 'Ambarcațiuni', order: 4 },
  { title: 'Lemne de foc', order: 5 },
]

export const BRANDS = ['NP', 'IMCD', 'Elpreco', 'Impro', 'Bostik', 'Max Bau', 'Mimati', 'Mediterana']

/** [grosime cm, lățime cm, lungimi m] */
type Section = [number, number, number[]]

export const LUMBER: Record<Extract<LumberType, 'scandura' | 'rigla' | 'sipca' | 'dulap'>, Section[]> = {
  scandura: [
    [2.5, 10, [4]],
    [2.5, 12, [4]],
    [2.5, 15, [2, 3, 4, 5]],
    [2.5, 20, [4]],
    [2.5, 25, [4]],
  ],
  sipca: [[2.5, 5, [2, 3, 4]]],
  rigla: [
    [5, 5, [4]],
    [5, 7, [4]],
    [8, 8, [3, 4, 5, 6]],
    [8, 12, [4, 5, 6]],
    [8, 15, [4, 5, 6]],
    [10, 10, [3, 4, 5, 6]],
    [10, 12, [4, 5, 6]],
    [10, 15, [4, 5, 6]],
    [12, 12, [4, 5]],
    [12, 15, [6]],
    [15, 15, [4, 5]],
  ],
  dulap: [
    [5, 10, [4]],
    [5, 15, [3, 4, 5, 6]],
    [5, 20, [3, 4, 5, 6]],
    [5, 25, [4, 5, 6]],
    [5, 30, [4]],
  ],
}

export const SITE_SETTINGS = {
  address: 'Str. Taberei 47, Tulcea 820237',
  phones: [{ number: '0722 523 308' }, { number: '0755 645 351' }],
  whatsapp: '0722 523 308',
  wazeUrl: 'https://waze.com/ul?q=Strada%20Taberei%2047%20Tulcea',
  mapsUrl: 'https://maps.google.com/?q=Strada%20Taberei%2047%20Tulcea',
}
