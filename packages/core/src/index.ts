/**
 * Logica adminului nou. Se importă pe bucăți, după subcale (`@mateka/core/permissions`,
 * `@mateka/core/services/suppliers` …), ca browserul să nu primească cod de server (pg, fs).
 * Aici sunt doar piesele care merg și în browser.
 */
export * from './permissions'
export * from './format'
export * from './search'
