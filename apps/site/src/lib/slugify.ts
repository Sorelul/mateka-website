/** „Scândură 2,5 × 15 cm” → „scandura-2-5-x-15-cm”. Elimină diacriticele (inclusiv ș/ț cu virgulă). */
export const slugify = (input: string): string =>
  input
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
