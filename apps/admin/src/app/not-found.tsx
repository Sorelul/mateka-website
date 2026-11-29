import Link from 'next/link'

import { Button } from '@/components/ui/button'

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-start justify-center gap-4 px-6 py-12">
      <p className="font-display text-2xl font-bold tracking-[0.06em]">MATEKA</p>
      <h1 className="font-display text-[40px] leading-tight font-bold">Pagina nu există</h1>
      <p className="text-base text-text-2">
        Adresa e greșită sau pagina nu e pentru contul tău. Dacă ai nevoie de ea, cere-i unui administrator dreptul.
      </p>
      <Button asChild variant="ink">
        <Link href="/">Înapoi acasă</Link>
      </Button>
    </main>
  )
}
