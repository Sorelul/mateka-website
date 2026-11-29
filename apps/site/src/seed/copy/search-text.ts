/**
 * `search_text` pentru cererile copiate, după comentariul coloanei din schema nouă. Produsele și
 * clienții folosesc funcțiile serviciilor din admin (`productSearchText`, `customerSearchText`);
 * când serviciul de cereri își exportă funcția, copierea trece și aici pe ea.
 */
import { buildSearchText } from '@mateka/core/search'

/** Cerere: nume, telefon (scris și normalizat), email, rândurile. */
export const requestSearchText = (input: {
  name: string
  phone: string
  phoneNormalized: string | null
  email: string | null
  itemLabels: string[]
}): string => buildSearchText(input.name, input.phone, input.phoneNormalized, input.email, ...input.itemLabels)
