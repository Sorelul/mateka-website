import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(__filename)

const nextConfig: NextConfig = {
  // Fără AGENTS.md generat de `next dev`.
  agentRules: false,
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
      {
        pathname: '/api/media/file/**',
      },
      {
        pathname: '/images/**',
      },
    ],
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
  turbopack: {
    // Rădăcina repo-ului: acolo e node_modules (npm workspaces).
    root: path.resolve(dirname, '../..'),
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
