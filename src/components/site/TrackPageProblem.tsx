'use client'

import { useEffect } from 'react'

import { track } from '@/lib/analytics'

/** Raportează o pagină inexistentă sau o eroare: așa se văd linkurile stricate (de pe site-ul vechi, din Google). */
export function TrackPageProblem({ event }: { event: 'page_not_found' | 'page_error' }) {
  useEffect(() => {
    track(event, { page: window.location.pathname, referrer: document.referrer || undefined })
  }, [event])
  return null
}
