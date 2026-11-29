import type { MetadataRoute } from 'next'

const SITE = process.env.NEXT_PUBLIC_SERVER_URL || 'http://localhost:3000'

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      // Pozele produselor se servesc din /poze/<id>. Adresele vechi /api/media/file/ trimit acolo: fără
      // excepția asta, Google n-ar putea urma redirectul, iar previzualizările de link (WhatsApp,
      // Facebook) vechi ar arăta spre o adresă blocată.
      allow: ['/', '/api/media/file/'],
      disallow: ['/admin', '/api'],
    },
    sitemap: `${SITE}/sitemap.xml`,
  }
}
