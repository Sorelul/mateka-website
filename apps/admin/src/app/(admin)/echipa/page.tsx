import { isAdmin } from '@mateka/core/permissions'
import { UsersRound } from 'lucide-react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { Card, CardContent } from '@/components/ui/card'
import { requireActor } from '@/lib/session'

export const metadata: Metadata = { title: 'Echipa' }

/** Pe calculator: locul din dreapta, până se alege un coleg. Pe telefon și tabletă, pagina e doar lista. */
export default async function TeamPage() {
  const actor = await requireActor()
  if (!isAdmin(actor)) notFound()

  return (
    <Card className="hidden lg:block">
      <CardContent className="flex flex-col items-start gap-3">
        <span className="inline-flex size-12 items-center justify-center rounded-full bg-paper text-ink">
          <UsersRound aria-hidden className="size-6" />
        </span>
        <h2 className="text-xl font-bold">Alege un coleg din listă</h2>
        <p className="max-w-xl text-base text-text-2">
          Vezi ce face în firmă și ce poate schimba, îi trimiți linkul de parolă sau îi oprești intrarea. Pentru cineva nou,
          apasă „Adaugă un coleg”.
        </p>
      </CardContent>
    </Card>
  )
}
