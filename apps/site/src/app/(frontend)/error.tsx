'use client'

import Link from 'next/link'
import { useEffect } from 'react'

import { TrackPageProblem } from '@/components/site/TrackPageProblem'
import { Button } from '@/components/ui/button'

/** Când o pagină nu se poate încărca (bază de date căzută, eroare în cod): un mesaj clar și o cale de ieșire. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-start gap-6 px-4 pt-10 pb-24 sm:px-6 sm:pt-16">
      <TrackPageProblem event="page_error" />
      <h1 className="display text-[clamp(2.5rem,6vw,4.5rem)] leading-[0.95]">Ceva n-a mers</h1>
      <p className="max-w-[36em] text-lg text-[#4a453f]">
        Pagina nu s-a putut încărca. Încearcă din nou; dacă tot nu merge, sună-ne sau scrie-ne din pagina de contact.
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <Button type="button" size="xl" onClick={reset}>
          Încearcă din nou
        </Button>
        <Link href="/contact" className="text-[17px] font-semibold underline underline-offset-2">
          Telefon și adresă
        </Link>
      </div>
    </div>
  )
}
