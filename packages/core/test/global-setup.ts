/**
 * Baza de test a rulării: creată și migrată la început, ștearsă la sfârșit (@mateka/db/testing).
 * Nu atinge niciodată `mateka` (Payload) sau `mateka_app`.
 */
import { createTestDatabase } from '@mateka/db/testing'
import type { TestProject } from 'vitest/node'

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string
  }
}

export default async function setup(project: TestProject) {
  const database = await createTestDatabase()
  project.provide('databaseUrl', database.url)
  return database.drop
}
