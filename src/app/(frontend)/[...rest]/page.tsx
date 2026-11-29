import { notFound } from 'next/navigation'

/**
 * Orice adresă care nu e a niciunei pagini ajunge aici și primește pagina 404 a site-ului (cu
 * căutare și categorii), nu pe cea goală, standard. Rutele mai precise (admin, api, catalog,
 * produs, sitemap) au prioritate, iar redirecturile din next.config.ts rulează înainte.
 */
export default function UnknownPage() {
  notFound()
}
