/**
 * Curățarea HTML-ului din descrierile de produs. Site-ul îl afișează ca atare, deci tot ce intră în
 * bază trece pe aici: din editorul adminului și din copierea descrierilor vechi (Lexical → HTML).
 * Rămâne doar ce folosesc descrierile: paragrafe, îngroșat, cursiv, titlu (h3), liste, linkuri, tabele.
 *
 * `<div>` (din lipiri din Word, emailuri, alte site-uri) devine paragraf doar când stă singur: într-un
 * paragraf, rând de listă, celulă, titlu sau text îngroșat se scoate (rămâne textul), ca să nu iasă
 * `<p>` în `<p>`; un `<div>` care cuprinde alte blocuri (paragrafe, liste, alte div-uri) se scoate și el,
 * iar blocurile din el rămân.
 */
import sanitizeHtml from 'sanitize-html'

export const PRODUCT_HTML_TAGS = [
  'p',
  'br',
  'strong',
  'em',
  'h3',
  'ul',
  'ol',
  'li',
  'a',
  'table',
  'thead',
  'tbody',
  'tr',
  'th',
  'td',
] as const

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [...PRODUCT_HTML_TAGS],
  allowedAttributes: {
    a: ['href'],
    th: ['colspan', 'rowspan'],
    td: ['colspan', 'rowspan'],
  },
  // Doar linkuri obișnuite: fără javascript:, data: și alte scheme. Adresele din site („/produs/…”) rămân.
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowProtocolRelative: false,
  // Echivalentele vechi devin cele păstrate (b → strong, i → em); h1–h6 devin h3, singurul titlu folosit.
  transformTags: {
    b: 'strong',
    i: 'em',
    h1: 'h3',
    h2: 'h3',
    h4: 'h3',
    h5: 'h3',
    h6: 'h3',
  },
  // Ce nu e permis se scoate cu tot cu conținut doar la script/style; restul își păstrează textul.
  nonTextTags: ['script', 'style', 'textarea', 'noscript'],
}

/** Blocurile: un `<div>` care le cuprinde e doar un înveliș. */
const BLOCK_TAGS = new Set(['div', 'p', 'ul', 'ol', 'table', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre'])

/** Într-un astfel de element, un `<div>` nu poate deveni paragraf (ar ieși `<p>` în `<p>` sau în `<li>`). */
const NO_PARAGRAPH_INSIDE = new Set([
  'p',
  'li',
  'td',
  'th',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'strong',
  'b',
  'em',
  'i',
  'a',
  'span',
])

type Frame = { name: string; divIndex: number | null }

const closeFrame = (stack: Frame[], name: string) => {
  const index = stack.map((frame) => frame.name).lastIndexOf(name)
  if (index !== -1) stack.splice(index)
}

/** Primul pas: care `<div>`-uri (în ordinea în care apar) cuprind blocuri. */
const divsWithBlocks = (html: string): boolean[] => {
  const result: boolean[] = []
  const stack: Frame[] = []
  sanitizeHtml(html, {
    ...OPTIONS,
    onOpenTag: (name) => {
      if (BLOCK_TAGS.has(name)) {
        const container = [...stack].reverse().find((frame) => frame.divIndex !== null)
        if (container) result[container.divIndex!] = true
      }
      stack.push({ name, divIndex: name === 'div' ? result.push(false) - 1 : null })
    },
    onCloseTag: (name) => closeFrame(stack, name),
  })
  return result
}

/** Al doilea pas: curățarea, cu `<div>` → `<p>` sau scos, după unde stă și ce cuprinde. */
const sanitizeWithDivs = (html: string): string => {
  const containsBlocks = divsWithBlocks(html)
  const stack: (Frame & { paragraph: boolean })[] = []
  let divCount = 0
  return sanitizeHtml(html, {
    ...OPTIONS,
    onOpenTag: (name) => {
      stack.push({ name, divIndex: name === 'div' ? divCount++ : null, paragraph: false })
    },
    onCloseTag: (name) => closeFrame(stack, name),
    transformTags: {
      ...OPTIONS.transformTags,
      div: () => {
        // `onOpenTag` a pus deja div-ul pe stivă: părinții sunt restul.
        const frame = stack.at(-1)!
        const parents = stack.slice(0, -1)
        const insideText = parents.some((parent) =>
          parent.name === 'div' ? parent.paragraph : NO_PARAGRAPH_INSIDE.has(parent.name),
        )
        frame.paragraph = !insideText && !containsBlocks[frame.divIndex ?? -1]
        // `div` nu e permis: se scoate, iar ce e în el rămâne.
        return { tagName: frame.paragraph ? 'p' : 'div', attribs: {} }
      },
    },
  })
}

/** HTML-ul gata de salvat: curățat, fără paragrafe goale la capete. Gol dacă nu rămâne text. */
export const sanitizeProductHtml = (html: string | null | undefined): string => {
  if (!html) return ''
  const clean = sanitizeWithDivs(html)
    .replace(/^(\s*<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>)+/i, '')
    .replace(/(<p>(\s|&nbsp;|<br\s*\/?>)*<\/p>\s*)+$/i, '')
    .trim()
  return sanitizeHtml(clean, { allowedTags: [], allowedAttributes: {} }).trim() ? clean : ''
}
