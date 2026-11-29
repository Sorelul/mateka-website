import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

const nextConfig: NextConfig = {
  // Fără AGENTS.md generat de `next dev`.
  agentRules: false,
  // Fără antetul X-Powered-By (ca la admin).
  poweredByHeader: false,
  // Un al doilea `next dev` (de exemplu un lucrător, pe alt port) își ține build-ul în folderul lui: NEXT_DIST_DIR=.next-<nume>.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Pachetele comune (baza nouă, serviciile) sunt cod TypeScript fără build propriu.
  transpilePackages: ['@mateka/db', '@mateka/core'],
  experimental: {
    // Lista de cherestea poate avea atașată o poză (max. 10 MB, verificat în action).
    serverActions: {
      bodySizeLimit: '11mb',
    },
  },
  // Adrese de pe site-ul vechi care nu au corespondent 1:1 (restul păstrează aceeași formă).
  async redirects() {
    return [
      { source: '/cherestea/lista', destination: '/oferta', permanent: true },
      { source: '/eticheta-produs/:path*', destination: '/catalog', permanent: true },
      { source: '/category/:path*', destination: '/', permanent: true },
    ]
  },
  images: {
    localPatterns: [
      // Pozele din baza nouă, după id (src/app/poze/[id]/route.ts). O singură mărime pe poză (cel mult
      // 2000 px, WebP); mărimile pentru ecran le face next/image.
      {
        pathname: '/poze/**',
      },
      // Adresele vechi (de pe vremea Payload) trimit cu 301 la /poze/<id>; mai pot apărea în listele de ofertă
      // salvate în browser, unde se afișează neoptimizate (QuoteForm).
      {
        pathname: '/api/media/file/**',
      },
      {
        pathname: '/images/**',
      },
    ],
  },
  turbopack: {
    // Rădăcina repo-ului: acolo e node_modules (npm workspaces).
    root: path.resolve(dirname, '../..'),
  },
}

export default nextConfig
