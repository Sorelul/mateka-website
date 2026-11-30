'use client'

/**
 * „Scoate din folosință” / „Pune înapoi în folosință” și „Șterge mașina”. Mașina vândută se scoate din
 * folosință (actele și istoricul rămân); ștergerea e pentru o mașină pusă din greșeală și ia și actele.
 */
import { countRo } from '@mateka/core/format'
import type { ServiceError } from '@mateka/core/services/context'
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { deleteVehicleAction, setVehicleArchivedAction } from '../actions'
import { ConfirmDialog } from './confirm-dialog'

export const VehicleDangerZone = ({
  vehicleId,
  label,
  version,
  archived,
  documentCount,
  canUpdate,
  canDelete,
}: {
  vehicleId: number
  label: string
  version: number
  archived: boolean
  documentCount: number
  canUpdate: boolean
  canDelete: boolean
}) => {
  const router = useRouter()
  const [open, setOpen] = useState<'archive' | 'delete' | null>(null)
  const [pending, setPending] = useState(false)

  /** Eroarea pe ecran; la „altcineva a schimbat” sau „nu mai există”, pagina se reîncarcă cu ce e acum. */
  const failed = (error: ServiceError) => {
    toast.error(error.message)
    if (error.code === 'conflict' || error.code === 'not_found') router.refresh()
  }

  const archiveOrRestore = async () => {
    setPending(true)
    const result = await setVehicleArchivedAction({ id: vehicleId, version, archived: !archived })
    setPending(false)
    setOpen(null)
    if (!result.ok) return failed(result.error)
    toast.success(archived ? 'Am pus-o înapoi în folosință.' : 'Am scos-o din folosință. Nu mai dă alerte.')
    router.refresh()
  }

  const remove = async () => {
    setPending(true)
    const result = await deleteVehicleAction({ id: vehicleId, version })
    setPending(false)
    setOpen(null)
    if (!result.ok) return failed(result.error)
    toast.success(`Am șters mașina „${label}”.`)
    router.push('/masini')
  }

  const papers = documentCount === 0 ? 'Nu are acte, deci nu se pierde nimic altceva.' : `Pleacă și ${countRo(documentCount, 'actul ei', 'acte ale ei')}.`

  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-bold">{archived ? 'Scoasă din folosință' : 'Scoate din folosință sau șterge'}</h2>
          <p className="text-[15px] text-text-2">
            {archived
              ? 'Nu apare în listă și nu dă alerte. Actele și istoricul rămân.'
              : 'Ați vândut-o sau nu o mai folosiți? Scoate-o din folosință: nu mai apare în listă și nu mai dă alerte, dar actele și istoricul rămân.'}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="flex flex-col items-start gap-1">
            <Button
              type="button"
              variant="outline"
              disabled={!canUpdate}
              aria-describedby={canUpdate ? undefined : 'archive-disabled-reason'}
              onClick={() => setOpen('archive')}
            >
              {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
              {archived ? 'Pune înapoi în folosință' : 'Scoate din folosință'}
            </Button>
            {canUpdate ? null : (
              <p id="archive-disabled-reason" className="text-sm text-muted-foreground">
                Îți lipsește dreptul „Modifică” la Mașini.
              </p>
            )}
          </div>
          <div className="flex flex-col items-start gap-1">
            <Button
              type="button"
              variant="destructive"
              disabled={!canDelete}
              aria-describedby={canDelete ? undefined : 'delete-disabled-reason'}
              onClick={() => setOpen('delete')}
            >
              <Trash2 aria-hidden />
              Șterge mașina
            </Button>
            {canDelete ? null : (
              <p id="delete-disabled-reason" className="text-sm text-muted-foreground">
                Îți lipsește dreptul „Șterge” la Mașini.
              </p>
            )}
          </div>
        </div>
      </CardContent>

      <ConfirmDialog
        open={open === 'archive'}
        onOpenChange={(value) => setOpen(value ? 'archive' : null)}
        pending={pending}
        destructive={false}
        title={archived ? `Pui „${label}” înapoi în folosință?` : `Scoți „${label}” din folosință?`}
        description={
          archived
            ? 'Apare iar în listă, iar actele ei dau din nou alerte.'
            : 'Nu mai apare în listă și nu mai dă alerte. Numărul ei poate fi pus pe altă mașină. O poți pune înapoi oricând.'
        }
        confirmLabel={archived ? 'Da, pune-o înapoi' : 'Da, scoate-o'}
        onConfirm={() => void archiveOrRestore()}
      />
      <ConfirmDialog
        open={open === 'delete'}
        onOpenChange={(value) => setOpen(value ? 'delete' : null)}
        pending={pending}
        title={`Ștergi mașina „${label}”?`}
        description={`${papers} Dacă ați vândut-o, mai bine scoate-o din folosință: așa rămân actele. Ștergerea nu se poate anula.`}
        confirmLabel="Da, șterge-o"
        onConfirm={() => void remove()}
      />
    </Card>
  )
}
