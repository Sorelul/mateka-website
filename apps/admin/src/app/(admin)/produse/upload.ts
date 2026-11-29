/**
 * Trimite o poză la ruta /poze (în browser). Poza pleacă ca atare (corpul cererii), cu numele ei în
 * `x-nume-fisier`; ruta verifică mărimea înainte s-o citească, iar serviciul tipul real.
 */
import type { Result } from '@mateka/core/services/context'

/** Aceeași limită ca pe server (`MAX_FILE_BYTES`), verificată și aici ca omul să afle imediat. */
const MAX_BYTES = 10_000_000
const TOO_BIG = 'Poza e prea mare: cel mult 10 MB. Alege una mai mică.'

export type UploadTarget =
  | { pentru: 'produs'; id: number; versiune: number; loc: 'gallery' | 'description' }
  | { pentru: 'categorie' | 'marca'; id: number; versiune: number }

export const uploadImage = async <T extends { version: number }>(
  target: UploadTarget,
  file: File,
): Promise<Result<T>> => {
  if (file.size > MAX_BYTES) return { ok: false, error: { code: 'invalid', message: `${file.name}: ${TOO_BIG}` } }
  const params = new URLSearchParams(Object.entries(target).map(([key, value]) => [key, String(value)]))
  try {
    const response = await fetch(`/poze?${params}`, {
      method: 'POST',
      body: file,
      headers: {
        'content-type': file.type || 'application/octet-stream',
        'x-nume-fisier': encodeURIComponent(file.name),
      },
    })
    return (await response.json()) as Result<T>
  } catch {
    return {
      ok: false,
      error: { code: 'invalid', message: `N-am putut trimite „${file.name}”. Verifică internetul și încearcă din nou.` },
    }
  }
}
