/**
 * Căutarea fără diacritice și cheile de potrivire pentru telefoane și emailuri.
 * Coloanele `search_text` se scriu cu `buildSearchText`, iar căutarea din admin caută fiecare cuvânt
 * (`searchTerms`) cu „conține”. Fără extensii Postgres (unaccent, pg_trgm). ARHITECTURA.md, schema.md.
 * Fără nimic de pe server: se folosește și în browser.
 */

/**
 * Text pregătit pentru căutare: litere mici, fără diacritice (ș/ş, ț/ţ, ă, â, î), dimensiuni
 * lipite („2,5 x 15” → „2.5x15”). Copiat din apps/site/src/lib/search.ts: trebuie să rămână la fel.
 */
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

/** Valoarea coloanei `search_text`: toate bucățile, normalizate, într-un singur text. */
export const buildSearchText = (...parts: (string | number | null | undefined)[]): string =>
  normalizeSearch(parts.filter((part) => part !== null && part !== undefined && part !== '').join(' '))

/** Cuvintele căutate, normalizate; fiecare trebuie să apară în `search_text`. */
export const searchTerms = (query: string | null | undefined): string[] =>
  normalizeSearch(query ?? '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 8)

/** Un cuvânt pus într-un `LIKE '%…%'`: `%`, `_` și `\` se caută ca atare. */
export const likeContains = (term: string): string => `%${term.replace(/[\\%_]/g, '\\$&')}%`

// ——— Rădăcina cuvintelor (ca pe site, apps/site/src/lib/search.ts) ———

/** Terminațiile de plural și de articol, cele mai lungi primele. */
const ENDINGS = ['urilor', 'urile', 'elor', 'ilor', 'uri', 'ele', 'ile', 'ii', 'ei', 'ul', 'le', 'a', 'e', 'i', 'u']

/**
 * Rădăcina unui cuvânt căutat, fără plural sau articol: „pavele” → „pav” (găsește „Pavaj”), „vopsele” →
 * „vops”. Cuvintele cu cifre rămân cum sunt; rădăcina are cel puțin 3 litere. Aceeași regulă ca pe site.
 */
export const searchStem = (word: string): string => {
  if (/\d/.test(word)) return word
  const ending = ENDINGS.find((end) => word.endsWith(end) && word.length - end.length >= 3)
  return ending ? word.slice(0, -ending.length) : word
}

const escapeLike = (value: string): string => value.replace(/[\\%_]/g, '\\$&')

/**
 * Ce `LIKE`-uri găsesc un cuvânt căutat într-o coloană `search_text`: cuvântul oriunde, plus (când are o
 * rădăcină mai scurtă) rădăcina la început de cuvânt. Cine cheamă le leagă cu `OR` (oricare se potrivește).
 */
export const searchTermPatterns = (term: string): string[] => {
  const patterns = [likeContains(term)]
  if (term.length >= 3 && !/\d/.test(term)) {
    const root = searchStem(term)
    if (root !== term && root.length >= 3) patterns.push(`${escapeLike(root)}%`, `% ${escapeLike(root)}%`)
  }
  return patterns
}

// ——— Telefoane și emailuri ———

/**
 * Un număr românesc sau internațional în formatul +40722523308. Acceptă: „0722 523 308”,
 * „+40 722 523 308”, „0040722523308”, „722 523 308” (fără 0) și numere străine cu + sau 00.
 * Copiat din apps/site/src/lib/contact.ts.
 */
export const toE164 = (phone: string): string => {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('00')) return `+${digits.slice(2)}`
  if (digits.startsWith('40') && digits.length === 11) return `+${digits}`
  if (digits.startsWith('0')) return `+40${digits.slice(1)}`
  if (digits.length === 9) return `+40${digits}`
  return `+${digits}`
}

/**
 * Telefonul normalizat din bază: doar cifre, cu prefixul țării, adică `toE164` fără „+”
 * („0722 523 308” → „40722523308”). Null pentru ce nu arată a număr de telefon (sub 9 sau peste 15 cifre).
 */
export const normalizePhone = (phone: string | null | undefined): string | null => {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length < 9 || digits.length > 15) return null
  return toE164(phone ?? '').slice(1)
}

/** Emailul normalizat: fără spații, cu litere mici; null dacă nu are „@”. */
export const normalizeEmail = (email: string | null | undefined): string | null => {
  const value = (email ?? '').trim().toLowerCase()
  return value.includes('@') ? value : null
}

/** „Scândură 2,5 × 15 cm” → „scandura-2-5-x-15-cm”, la fel ca slug-urile făcute pe vremea Payload. */
export const slugify = (input: string): string =>
  input
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
