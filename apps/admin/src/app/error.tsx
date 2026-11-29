'use client'

/** Când o pagină cade: un mesaj simplu, fără detalii tehnice, și un buton de încercat din nou. */
import { RefreshCw } from 'lucide-react'

import { Button } from '@/components/ui/button'

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  const digest = error instanceof Error && 'digest' in error ? String((error as { digest?: string }).digest ?? '') : ''

  return (
    <main className="mx-auto flex min-h-[60dvh] max-w-xl flex-col items-start justify-center gap-4 px-6 py-12">
      <h1 className="font-display text-[40px] leading-tight font-bold">Ceva n-a mers</h1>
      <p className="text-base text-text-2">
        Reîncarcă pagina; dacă se repetă, spune-i administratorului.
      </p>
      <Button type="button" onClick={() => retry()}>
        <RefreshCw aria-hidden />
        Încearcă din nou
      </Button>
      {digest ? <p className="text-sm text-muted-foreground">Codul erorii, pentru administrator: {digest}</p> : null}
    </main>
  )
}
