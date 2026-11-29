/**
 * Evenimentele trimise spre GA4 și Microsoft Clarity (căutări, filtre, adăugări în cerere, cereri
 * trimise, clicuri pe telefon). Merg doar dacă vizitatorul a acceptat statisticile: fără acord,
 * scripturile nu sunt încărcate și apelurile de aici nu fac nimic.
 */

type EventParams = Record<string, string | number | boolean | null | undefined>

type TrackingWindow = Window & {
  gtag?: (...args: unknown[]) => void
  clarity?: (...args: unknown[]) => void
}

export const track = (event: string, params: EventParams = {}): void => {
  if (typeof window === 'undefined') return
  const tracking = window as TrackingWindow
  const clean = Object.fromEntries(Object.entries(params).filter(([, value]) => value !== undefined && value !== null))
  tracking.gtag?.('event', event, clean)
  // În Clarity, evenimentul permite filtrarea înregistrărilor (de exemplu: sesiunile cu o căutare fără rezultate).
  tracking.clarity?.('event', event)
}
