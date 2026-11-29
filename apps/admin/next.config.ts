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
  turbopack: {
    // Rădăcina repo-ului: acolo e node_modules (npm workspaces).
    root: repoRoot,
  },
}

export default nextConfig
