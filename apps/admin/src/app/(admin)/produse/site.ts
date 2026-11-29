/**
 * Adresa site-ului public, pentru „Vezi pe site”. Se cheamă din paginile de server; acolo se poate
 * schimba cu SITE_URL (de exemplu pentru o copie de probă). Altfel e site-ul firmei.
 */
export const siteOrigin = (): string => (process.env.SITE_URL || 'https://matekaprodistribution.ro').replace(/\/$/, '')
