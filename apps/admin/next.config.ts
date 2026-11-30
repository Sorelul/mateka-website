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
  // Fiecare lucrător își pornește adminul în folderul lui (ex.: NEXT_DIST_DIR=.next-clienti), ca mai multe
  // `next dev` să meargă în paralel fără să-și strice build-urile. Implicit: .next.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  transpilePackages: ['@mateka/db', '@mateka/core'],
  // pdfkit (oferta PDF) își citește fișierele de date de lângă el: rămâne în node_modules, nu intră în bundle.
  serverExternalPackages: ['pdfkit'],
  // `next dev` deschis pe 127.0.0.1 (nu doar pe localhost). Doar pentru dezvoltare.
  allowedDevOrigins: ['127.0.0.1'],
  poweredByHeader: false,
  turbopack: {
    // Rădăcina repo-ului: acolo e node_modules (npm workspaces).
    root: repoRoot,
  },
  async headers() {
    const common = [
      // Adminul nu se pune în iframe-ul nimănui (clickjacking) și nu apare în Google.
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'same-origin' },
    ]
    // Doar în producție (pe server e https): browserul ține minte un an să vină doar pe https.
    if (process.env.NODE_ENV === 'production') {
      common.push({ key: 'Strict-Transport-Security', value: 'max-age=31536000' })
    }
    // Un antet CSP pus aici înlocuiește CSP-ul pus de rută. Fișierele (/fisiere, /poze) primesc deci aici
    // ambele reguli: `sandbox` (conținutul lor nu rulează ca pagină) și `frame-ancestors 'none'`.
    return [
      {
        source: '/((?!fisiere/|poze/).*)',
        headers: [...common, { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" }],
      },
      {
        source: '/:folder(fisiere|poze)/:path*',
        headers: [...common, { key: 'Content-Security-Policy', value: "sandbox; frame-ancestors 'none'" }],
      },
    ]
  },
}

export default nextConfig
