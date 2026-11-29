/**
 * „În lucru”: pagina modulelor care nu sunt încă gata. Un modul gata își are folderul lui
 * (de exemplu `furnizori/`), care are întâietate față de ruta asta.
 * Adresele care nu sunt module, sau modulele pe care colegul nu le poate vedea, răspund 404.
 */
import { Hammer } from 'lucide-react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { PageHeader } from '@/components/shell/page-header'
import { Card, CardContent } from '@/components/ui/card'
import { canSeeModule, moduleAt } from '@/lib/modules'
import { getActor, requireActor } from '@/lib/session'

type Props = { params: Promise<{ modul: string }> }

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => {
  const adminModule = moduleAt((await params).modul)
  const visible = adminModule && canSeeModule(await getActor(), adminModule)
  return { title: visible ? adminModule.label : 'Pagina nu există' }
}

export default async function ModuleInProgressPage({ params }: Props) {
  const actor = await requireActor()
  const adminModule = moduleAt((await params).modul)
  if (!adminModule || !canSeeModule(actor, adminModule)) notFound()

  return (
    <>
      <PageHeader title={adminModule.label} description={adminModule.description} />
      <Card>
        <CardContent className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:gap-5">
          <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary-hover">
            <Hammer aria-hidden className="size-6" />
          </span>
          <div className="flex flex-col gap-1">
            <p className="text-lg font-bold">În lucru</p>
            <p className="text-base text-text-2">
              Partea asta a adminului nou nu e gata încă. Până atunci, lucrează în adminul de acum, de pe site.
            </p>
          </div>
        </CardContent>
      </Card>
    </>
  )
}
