'use client'

/**
 * „Scoate din vânzare” / „Pune înapoi în vânzare” și „Șterge produsul”. Un produs folosit în cereri nu
 * se șterge (butonul spune de ce): se scoate din vânzare, ca cererile vechi să-l păstreze.
 */
import { countRo } from '@mateka/core/format'
import { Archive, ArchiveRestore, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { archiveProductAction, deleteProductAction, restoreProductAction } from './actions'
import { DisabledReason } from './controls'

type Props = {
  productId: number
  title: string
  version: number
  onVersion: (version: number) => void
  archived: boolean
  requestCount: number
  canUpdate: boolean
  canDelete: boolean
}

export const ProductDangerZone = ({
  productId,
  title,
  version,
  onVersion,
  archived,
  requestCount,
  canUpdate,
  canDelete,
}: Props) => {
  const router = useRouter()
  const [pending, setPending] = useState(false)
  const [open, setOpen] = useState<'archive' | 'delete' | null>(null)

  const archiveOrRestore = async () => {
    setPending(true)
    const result = archived
      ? await restoreProductAction({ id: productId, version })
      : await archiveProductAction({ id: productId, version })
    setPending(false)
    setOpen(null)
    if (!result.ok) return toast.error(result.error.message)
    onVersion(result.data.version)
    toast.success(archived ? 'L-am pus înapoi în vânzare. Pornește-l când vrei să se vadă pe site.' : 'L-am scos din vânzare.')
    router.refresh()
  }

  const remove = async () => {
    setPending(true)
    const result = await deleteProductAction({ id: productId, version })
    setPending(false)
    setOpen(null)
    if (!result.ok) return toast.error(result.error.message)
    toast.success(`Am șters produsul „${title}”.`)
    router.push('/produse')
  }

  const deleteBlocked = !canDelete
    ? 'Nu poți șterge: îți lipsește dreptul „Șterge” la Produse.'
    : requestCount > 0
      ? `Nu se poate șterge: e în ${countRo(requestCount, 'o cerere', 'cereri')}. Scoate-l din vânzare în schimb.`
      : null

  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-bold">{archived ? 'Scos din vânzare' : 'Scoate din vânzare sau șterge'}</h2>
          <p className="text-[15px] text-text-2">
            {archived
              ? 'Nu apare pe site și nici la cereri noi. Cererile vechi îl păstrează.'
              : 'Scos din vânzare, nu mai apare pe site și nici la cereri noi, dar cererile vechi îl păstrează. Îl poți pune înapoi oricând.'}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
          <div className="flex flex-col items-start gap-1">
            <AlertDialog open={open === 'archive'} onOpenChange={(value) => setOpen(value ? 'archive' : null)}>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!canUpdate}
                  aria-describedby={canUpdate ? undefined : 'archive-disabled-reason'}
                >
                  {archived ? <ArchiveRestore aria-hidden /> : <Archive aria-hidden />}
                  {archived ? 'Pune înapoi în vânzare' : 'Scoate din vânzare'}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>
                    {archived ? `Pui „${title}” înapoi în vânzare?` : `Scoți „${title}” din vânzare?`}
                  </AlertDialogTitle>
                  <AlertDialogDescription>
                    {archived
                      ? 'Rămâne ascuns pe site până îl pornești de la „Se vede pe site”.'
                      : 'Dispare de pe site și din căutarea de la cereri. Cererile vechi îl păstrează. Îl poți pune înapoi oricând.'}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel disabled={pending}>Renunță</AlertDialogCancel>
                  <AlertDialogAction
                    className="bg-ink hover:bg-ink-soft"
                    disabled={pending}
                    onClick={(event) => {
                      event.preventDefault()
                      void archiveOrRestore()
                    }}
                  >
                    {pending ? 'Salvez…' : archived ? 'Da, pune-l înapoi' : 'Da, scoate-l'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
            {canUpdate ? null : (
              <DisabledReason id="archive-disabled-reason" className="text-sm">
                Îți lipsește dreptul „Modifică” la Produse.
              </DisabledReason>
            )}
          </div>

          <div className="flex flex-col items-start gap-1">
            {deleteBlocked ? (
              <>
                <Button type="button" variant="destructive" disabled aria-describedby="delete-disabled-reason">
                  <Trash2 aria-hidden />
                  Șterge produsul
                </Button>
                <DisabledReason id="delete-disabled-reason" className="max-w-sm text-sm">
                  {deleteBlocked}
                </DisabledReason>
              </>
            ) : (
              <AlertDialog open={open === 'delete'} onOpenChange={(value) => setOpen(value ? 'delete' : null)}>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="destructive">
                    <Trash2 aria-hidden />
                    Șterge produsul
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Ștergi produsul „{title}”?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Pleacă și lungimile, adresele vechi și pozele pe care nu le mai folosește nimic altceva. Ștergerea nu se
                      poate anula.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={pending}>Renunță</AlertDialogCancel>
                    <AlertDialogAction
                      disabled={pending}
                      onClick={(event) => {
                        event.preventDefault()
                        void remove()
                      }}
                    >
                      {pending ? 'Șterg…' : 'Da, șterge-l'}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
