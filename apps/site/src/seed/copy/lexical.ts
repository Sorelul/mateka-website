/**
 * Descrierile de produs: din Lexical (JSON, Payload) în HTML, apoi curățat cu `sanitizeProductHtml`.
 * Descrierile de azi folosesc paragrafe, îngroșat/cursiv, titluri, liste, linkuri și tabele. Ce
 * nu are loc în HTML-ul nou (poze în text, relații, blocuri) nu se copiază și apare în lista de probleme.
 * Fără Payload și fără bază de date: se testează pe fixturi (mapping.test.ts).
 */
import { sanitizeProductHtml } from '@mateka/core/html'
import { convertLexicalToHTML, type HTMLConverters } from '@payloadcms/richtext-lexical/html'

/** Adresele site-ului pentru linkurile interne (cu Payload la depth 0, linkul ține doar id-ul). */
export type InternalPaths = {
  products: ReadonlyMap<number, string>
  categories: ReadonlyMap<number, string>
}

export type LexicalResult = {
  html: string
  /** Ce nu s-a putut copia, fără conținut (tipul nodului). */
  notes: string[]
}

/** Nodurile pe care le știm convertite; orice altceva se raportează. */
const KNOWN_NODES = new Set([
  'root',
  'paragraph',
  'text',
  'linebreak',
  'tab',
  'heading',
  'list',
  'listitem',
  'link',
  'autolink',
  'table',
  'tablerow',
  'tablecell',
  'quote',
  'horizontalrule',
])

const escapeAttribute = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

type LinkFields = {
  linkType?: 'custom' | 'internal'
  url?: string | null
  doc?: { relationTo?: string; value?: unknown } | null
}

const docId = (value: unknown): number | null => {
  if (typeof value === 'number') return value
  if (value && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'number') return (value as { id: number }).id
  return null
}

type LexicalData = Parameters<typeof convertLexicalToHTML>[0]['data']

/** Lexical → HTML curățat. Gol dacă descrierea nu are text. */
export const lexicalToHtml = (data: unknown, paths: InternalPaths): LexicalResult => {
  const notes: string[] = []
  if (!data || typeof data !== 'object' || !('root' in data)) return { html: '', notes }

  const hrefFor = (fields: LinkFields): string | null => {
    if (fields.linkType !== 'internal') return fields.url?.trim() || null
    const id = docId(fields.doc?.value)
    const relation = fields.doc?.relationTo
    const href =
      id === null
        ? undefined
        : relation === 'products'
          ? paths.products.get(id)
          : relation === 'categories'
            ? paths.categories.get(id)
            : undefined
    if (!href) notes.push(`link intern spre ${relation ?? '?'} fără adresă (rămâne doar textul)`)
    return href ?? null
  }

  // Tipul exact al convertoarelor (cu `blocks`) nu se potrivește cu un obiect întins: se dă ca HTMLConverters.
  const converters = ({ defaultConverters }: { defaultConverters: HTMLConverters }): HTMLConverters =>
    ({
    ...defaultConverters,
    // Linkurile: doar adresa (sanitizer-ul păstrează doar `href`); un link intern fără adresă rămâne text.
    link: ({ node, nodesToHTML }) => {
      const children = nodesToHTML({ nodes: node.children }).join('')
      const href = hrefFor(node.fields as LinkFields)
      return href ? `<a href="${escapeAttribute(href)}">${children}</a>` : children
    },
    autolink: ({ node, nodesToHTML }) => {
      const children = nodesToHTML({ nodes: node.children }).join('')
      const href = hrefFor(node.fields as LinkFields)
      return href ? `<a href="${escapeAttribute(href)}">${children}</a>` : children
    },
    // Tabelele fără învelișul <div> al Payload (sanitizer-ul ar face din el un <p> în jurul tabelului).
    table: ({ node, nodesToHTML }) => `<table><tbody>${nodesToHTML({ nodes: node.children }).join('')}</tbody></table>`,
    tablerow: ({ node, nodesToHTML }) => `<tr>${nodesToHTML({ nodes: node.children }).join('')}</tr>`,
    tablecell: ({ node, nodesToHTML }) => {
      const cell = node as typeof node & { headerState?: unknown; colSpan?: unknown; rowSpan?: unknown }
      const tag = typeof cell.headerState === 'number' && cell.headerState > 0 ? 'th' : 'td'
      const colSpan = typeof cell.colSpan === 'number' && cell.colSpan > 1 ? ` colspan="${cell.colSpan}"` : ''
      const rowSpan = typeof cell.rowSpan === 'number' && cell.rowSpan > 1 ? ` rowspan="${cell.rowSpan}"` : ''
      return `<${tag}${colSpan}${rowSpan}>${nodesToHTML({ nodes: node.children }).join('')}</${tag}>`
    },
    // Un citat rămâne paragraf (textul nu se pierde); linia orizontală dispare.
    quote: ({ node, nodesToHTML }) => `<p>${nodesToHTML({ nodes: node.children }).join('')}</p>`,
    horizontalrule: '',
    upload: () => {
      notes.push('poză în text (nu se copiază; pozele de sub descriere sunt separat)')
      return ''
    },
    relationship: () => {
      notes.push('relație în text (nu se copiază)')
      return ''
    },
    unknown: ({ node }: { node: { type: string } }) => {
      if (!KNOWN_NODES.has(node.type)) notes.push(`nod necunoscut „${node.type}” (nu se copiază)`)
      return ''
    },
  }) as HTMLConverters

  const raw = convertLexicalToHTML({
    data: data as LexicalData,
    converters,
    disableContainer: true,
    disableIndent: true,
    disableTextAlign: true,
  })
  return { html: sanitizeProductHtml(raw), notes: [...new Set(notes)] }
}

/** Are descrierea Payload vreun text? (Ca să verificăm că HTML-ul copiat nu a ieșit gol.) */
export const lexicalHasText = (data: unknown): boolean => {
  const visit = (node: unknown): boolean => {
    if (!node || typeof node !== 'object') return false
    const value = node as { text?: unknown; children?: unknown }
    if (typeof value.text === 'string' && value.text.trim()) return true
    return Array.isArray(value.children) && value.children.some(visit)
  }
  return Boolean(data && typeof data === 'object' && visit((data as { root?: unknown }).root))
}
