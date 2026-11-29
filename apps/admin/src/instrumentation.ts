/**
 * Rulează o dată, la pornirea serverului (nu la build). Dacă lipsește ceva esențial pentru login
 * (BETTER_AUTH_SECRET de cel puțin 32 de caractere, BETTER_AUTH_URL), serverul nu pornește, în loc să
 * meargă prost (instrumentation-node.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('./instrumentation-node')
}
