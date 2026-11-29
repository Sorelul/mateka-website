import { loadEnvConfig, updateInitialEnv } from '@next/env'
import type { NextConfig } from 'next'
import path from 'path'
import { fileURLToPath } from 'url'

const dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(dirname, '../..')

// Local, variabilele adminului stau în `.env` de la rădăcina repo-ului (pe Plesk vin din extensia Node.js).
// Next a citit deja env-ul din apps/admin și îl ține în cache: păstrăm ce e în process.env și citim forțat rădăcina.
updateInitialEnv(process.env)
loadEnvConfig(repoRoot, process.env.NODE_ENV !== 'production', console, true)

const nextConfig: NextConfig = {
  // Fără AGENTS.md generat de `next dev`: regulile proiectului stau în docs/admin-nou/ARHITECTURA.md.
  agentRules: false,
  transpilePackages: ['@mateka/db', '@mateka/core'],
  // `next dev` deschis pe 127.0.0.1 (nu doar pe localhost). Doar pentru dezvoltare.
  allowedDevOrigins: ['127.0.0.1'],
  poweredByHeader: false,
  turbopack: {
    // Rădăcina repo-ului: acolo e node_modules (npm workspaces).
    root: repoRoot,
  },
  async headers() {
    const headers = [
      // Adminul nu se pune în iframe-ul nimănui (clickjacking) și nu apare în Google.
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'same-origin' },
    ]
    // Doar în producție (pe server e https): browserul ține minte un an să vină doar pe https.
    if (process.env.NODE_ENV === 'production') {
      headers.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000' })
    }
    return [{ source: '/:path*', headers }]
  },
}

export default nextConfig
