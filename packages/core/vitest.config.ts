import { defineConfig } from 'vitest/config'

// Testele care ating baza folosesc o bază de test creată și ștearsă de test/global-setup.ts.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    globalSetup: ['./test/global-setup.ts'],
    // O singură bază pentru toată rularea; fișierele rulează pe rând, ca numărătorile să nu se încurce.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 120_000,
  },
})
