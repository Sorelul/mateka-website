/** Filtrele stocului din adresă (?cauta=…&categorie=…&arata=…), curățate. Folosite de listă și de „Inventar”. */
import { STOCK_VIEWS, type StockView } from '@mateka/core/forms/stock'

export type StockFilterValues = { cauta: string; categorie: string; arata: StockView | '' }

export type SearchParams = Record<string, string | string[] | undefined>

/** Prima valoare a unui parametru, fără spații la capete. */
export const one = (value: string | string[] | undefined): string => ((Array.isArray(value) ? value[0] : value) ?? '').trim()

export const readStockFilters = (params: SearchParams): StockFilterValues => {
  const arata = one(params.arata)
  return {
    cauta: one(params.cauta).slice(0, 200),
    categorie: /^\d{1,10}$/.test(one(params.categorie)) ? one(params.categorie) : '',
    arata: (STOCK_VIEWS as readonly string[]).includes(arata) ? (arata as StockView) : '',
  }
}

/** Filtrele înapoi în adresă („cauta=dulap&arata=comandat”), fără cele goale. */
export const filtersQuery = (filters: StockFilterValues): string =>
  new URLSearchParams(Object.entries(filters).filter(([, value]) => value)).toString()
