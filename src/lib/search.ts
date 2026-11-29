/**
 * Căutarea din catalog. Rulează în browser, peste produsele paginii (câteva sute, deci fără server):
 * - fără diacritice și fără litere mari: „scandura” găsește „Scândură”;
 * - dimensiunile scrise oricum se potrivesc: „2,5x15”, „2.5 x 15”, „2,5 × 15 cm”;
 * - pluralele și formele articulate se potrivesc pe rădăcină: „pavele” → pavaj, „vopsele” → vopsea;
 * - fiecare cuvânt căutat trebuie să apară undeva; potrivirile din nume contează mai mult.
 */

/** Text pregătit pentru căutare: litere mici, fără diacritice, dimensiuni lipite („2.5x15”). */
export const normalizeSearch = (value: string): string =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/×/g, 'x')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[^a-z0-9.x]+/g, ' ')
    .replace(/(\d)\s*x\s*(\d)/g, '$1x$2')
    .replace(/(^|\s)\.+|\.+(\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

/** Terminațiile de plural și de articol, cele mai lungi primele. */
const ENDINGS = ['urilor', 'urile', 'elor', 'ilor', 'uri', 'ele', 'ile', 'ii', 'ei', 'ul', 'le', 'a', 'e', 'i', 'u']

const stem = (word: string): string => {
  if (/\d/.test(word)) return word
  const ending = ENDINGS.find((end) => word.endsWith(end) && word.length - end.length >= 3)
  return ending ? word.slice(0, -ending.length) : word
}

const commonPrefix = (a: string, b: string): number => {
  let index = 0
  while (index < a.length && index < b.length && a[index] === b[index]) index += 1
  return index
}

/** Un cuvânt căutat se potrivește cu un cuvânt din produs: început comun, aceeași rădăcină sau formă apropiată. */
const wordMatches = (query: string, word: string): boolean => {
  if (word.startsWith(query)) return true
  if (/\d/.test(query)) return word.includes(query)
  if (query.length < 3) return false
  const root = stem(query)
  if (root.length >= 3 && (word.startsWith(root) || stem(word) === root)) return true
  return query.length >= 6 && commonPrefix(query, word) >= Math.max(5, query.length - 3)
}

export type SearchableText = {
  /** Cuvintele din nume, normalizate. */
  title: string
  /** Restul: categorie, marcă, descriere, caracteristici. */
  rest: string
}

/**
 * Cât de bine se potrivește un produs cu căutarea: 0 = deloc (lipsește cel puțin un cuvânt),
 * altfel mai mult când cuvintele apar în nume.
 */
export const searchScore = (text: SearchableText, query: string): number => {
  const terms = normalizeSearch(query).split(' ').filter(Boolean)
  if (terms.length === 0) return 1
  const titleWords = text.title.split(' ')
  const restWords = text.rest.split(' ')
  let score = 0
  for (const term of terms) {
    if (titleWords.some((word) => wordMatches(term, word))) score += 3
    else if (restWords.some((word) => wordMatches(term, word))) score += 1
    else return 0
  }
  return score
}
