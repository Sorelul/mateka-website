// Testele copierii din Payload (fără Payload pornit): `npx vitest run --config src/seed/copy/vitest.config.mts`
// din apps/site. Separat de testele site-ului (tests/int), care cer serverul și baza Payload.
import { fileURLToPath } from 'node:url'

import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Rădăcina e apps/site, ca memoria vitest să stea în node_modules, nu lângă cod.
  root: fileURLToPath(new URL('../../../', import.meta.url)),
  test: {
    include: ['src/seed/copy/*.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
})
