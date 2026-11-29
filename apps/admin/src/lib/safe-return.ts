/**
 * Unde se întoarce omul după login (`?inapoi=`): doar o pagină din admin, niciodată alt site.
 * Adresa se citește ca un browser (`new URL`), deci și „/\t/rău.ro”, „/\\rău.ro” sau „/.//rău.ro”
 * sunt prinse. Se întoarce doar calea și căutarea; orice altceva devine „/”.
 */
const BASE = 'http://admin.invalid'

export const safeReturn = (value: string | null | undefined): string => {
  if (!value || !value.startsWith('/')) return '/'
  let url: URL
  try {
    url = new URL(value, BASE)
  } catch {
    return '/'
  }
  if (url.origin !== BASE) return '/'
  // „//rău.ro” ar fi tot o adresă spre alt site când ajunge în browser.
  if (url.pathname.startsWith('//')) return '/'
  return `${url.pathname}${url.search}`
}
