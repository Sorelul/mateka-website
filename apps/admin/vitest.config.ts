import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

const dirname = path.dirname(fileURLToPath(import.meta.url))

// Meniul și paginile după drepturi, plus login-ul (Better Auth) pe o bază de test creată și ștearsă
// de test/global-setup.ts. Serviciile se testează în packages/core.
export default defineConfig({
  resolve: { alias: { '@': path.join(dirname, 'src') } },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
})
