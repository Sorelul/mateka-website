/**
 * Verificarea de la pornire, doar pentru serverul Node (vezi instrumentation.ts). Next doar scrie
 * eroarea din `register()` și pornește oricum, deci în producție oprim procesul noi: Passenger arată
 * atunci „aplicația nu a putut porni”, iar motivul e în log.
 */
import { assertAuthEnv } from './lib/auth-env'

try {
  assertAuthEnv()
} catch (error) {
  console.error(`[admin] Nu pornesc: ${error instanceof Error ? error.message : String(error)}`)
  if (process.env.NODE_ENV === 'production') process.exit(1)
  throw error
}
