/**
 * Fonturile PDF-urilor (Barlow, licența OFL, cu diacriticele românești ș ț ă â î), din
 * `packages/core/assets/fonts`. Doar pe server.
 *
 * Cum se găsește folderul, la fel în vitest, în `next dev` și în build-ul adminului (cod pus în bundle):
 * - calea se cere lui Node la rulare, prin numele pachetului: `@mateka/core/assets/fonts/<fișier>`
 *   (`exports` din package.json are `./assets/*`; `./package.json` nu e exportat, deci nu se poate cere el);
 * - căutarea pornește din folderul de lucru al procesului (`process.cwd()`: `packages/core` în teste,
 *   `apps/admin` în admin, pe Plesk rădăcina aplicației), care e mereu în repo, deci ajunge la
 *   `node_modules/@mateka/core` de la rădăcină (legătura npm workspaces spre `packages/core`);
 * - `createRequire` vine prin `process.getBuiltinModule`, nu dintr-un `import`, iar numele fișierului se
 *   compune la rulare: bundler-ul (Turbopack) nu are ce înlocui, deci nu mută fontul și nu schimbă calea.
 *   Nu pornim de la `import.meta.url`: în codul pus în bundle nu mai e calea fișierului sursă.
 * Fără font nu se face PDF-ul (eroare cu calea încercată), niciodată cu Helvetica: n-ar avea ș și ț.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

export const PDF_FONTS = {
  regular: 'Barlow-Regular.ttf',
  semibold: 'Barlow-SemiBold.ttf',
  bold: 'Barlow-Bold.ttf',
} as const
export type PdfFont = keyof typeof PDF_FONTS

const cache = new Map<PdfFont, Buffer>()

/** Calea pe disc a unui font, rezolvată de Node din `process.cwd()`. */
export const pdfFontPath = (font: PdfFont): string => {
  const { createRequire } = process.getBuiltinModule('node:module')
  const base = path.join(process.cwd(), 'package.json')
  const specifier = ['@mateka/core', 'assets', 'fonts', PDF_FONTS[font]].join('/')
  try {
    return createRequire(base).resolve(specifier)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`[pdf] Nu găsesc fontul ${specifier}, căutat din ${base}: ${reason}`)
  }
}

/** Fontul, citit o singură dată pe proces. */
export const pdfFont = (font: PdfFont): Buffer => {
  const cached = cache.get(font)
  if (cached) return cached
  const bytes = readFileSync(pdfFontPath(font))
  cache.set(font, bytes)
  return bytes
}
