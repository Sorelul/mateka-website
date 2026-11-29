import type { MetadataRoute } from 'next'

const SITE = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      // Pozele produselor se servesc din /api/media/file/: fără excepția asta, Google nu le-ar putea
      // indexa, iar previzualizările de link (WhatsApp, Facebook) ar arăta spre o adresă blocată.
      allow: ['/', '/api/media/file/'],
      disallow: ['/admin', '/api'],
    },
    sitemap: `${SITE}/sitemap.xml`,
  }
}
