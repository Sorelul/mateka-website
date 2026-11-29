'use client'

/**
 * Plecarea de pe o pagină cu schimbări nesalvate (produs, categorie, marcă): întreabă înainte.
 * - închiderea filei sau reîncărcarea: întrebarea browserului (`beforeunload`);
 * - un link din admin (meniul, „Înapoi”, „Renunță”): o ascultare pe `document`, în faza de captură,
 *   înaintea lui `next/link`, care întreabă „Ai modificări nesalvate. Pleci fără să salvezi?” și, la
 *   „Nu”, oprește navigarea;
 * - o navigare din cod (`router.push` din butoanele paginii): `confirmLeave()` înainte.
 * Fără schimbări în cadrul adminului (meniul rămâne cum e).
 */
import { useCallback, useEffect } from 'react'

export const UNSAVED_MESSAGE = 'Ai modificări nesalvate. Pleci fără să salvezi?'

/** Un clic care ar duce la altă pagină din admin, în aceeași filă. */
const leavingLink = (event: MouseEvent): HTMLAnchorElement | null => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return null
  }
  const anchor = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
  if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return null
  const url = new URL(anchor.href, window.location.href)
  if (url.origin !== window.location.origin) return null
  // Aceeași pagină (doar alt #): nu se pierde nimic.
  if (url.pathname === window.location.pathname && url.search === window.location.search) return null
  return anchor
}

export const useUnsavedChangesGuard = (dirty: boolean, message: string = UNSAVED_MESSAGE) => {
  useEffect(() => {
    if (!dirty) return
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
    }
    const click = (event: MouseEvent) => {
      if (!leavingLink(event)) return
      if (window.confirm(message)) return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('beforeunload', beforeUnload)
    document.addEventListener('click', click, true)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      document.removeEventListener('click', click, true)
    }
  }, [dirty, message])

  /** Pentru navigările din cod: `if (confirmLeave()) router.push(…)`. */
  const confirmLeave = useCallback(() => !dirty || window.confirm(message), [dirty, message])
  return { confirmLeave }
}
