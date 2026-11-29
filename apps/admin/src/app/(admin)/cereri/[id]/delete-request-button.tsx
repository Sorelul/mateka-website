'use client'

import { Trash2 } from 'lucide-react'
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

import { deleteRequestAction } from '../actions'
import { useEditor } from './editor'

/** Șterge cererea, după confirmare. Doar cu dreptul „Șterge” la Cereri (altfel butonul spune de ce lipsește). */
export const DeleteRequestButton = ({ name, canDelete }: { name: string; canDelete: boolean }) => {
  const editor = useEditor()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  if (!canDelete) {
    return <p className="text-[15px] text-muted-foreground">Ca să ștergi cererea îți trebuie dreptul „Șterge” la Cereri.</p>
  }

  const remove = async () => {
    setBusy(true)
    // Nu prin salvarea automată: după ștergere pagina nu se reface (cererea nu mai există), ci pleacă la listă.
    // Versiunea e cea de acum (după ultima salvare), deci o ștergere după o schimbare a altcuiva dă „conflict”.
    let result: Awaited<ReturnType<typeof deleteRequestAction>>
    try {
      result = await deleteRequestAction({ id: editor.requestId, version: editor.currentVersion() })
    } catch {
      result = { ok: false, error: { code: 'invalid', message: 'Nu am putut contacta serverul. Verifică internetul și încearcă din nou.' } }
    }
    setBusy(false)
    setOpen(false)
    if (!result.ok) {
      toast.error(result.error.message)
      return
    }
    toast.success(`Am șters cererea lui „${name}”.`)
    router.push('/cereri')
    router.refresh()
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="destructive"
          // Cât se salvează ceva, versiunea nu e încă cea nouă: ștergerea așteaptă.
          disabled={editor.saving}
        >
          <Trash2 aria-hidden />
          Șterge cererea
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ștergi cererea lui „{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            Se șterg rândurile, notițele, ofertele trimise și poza. Nu se poate anula. Clientul rămâne în Clienți. Dacă
            omul doar n-a mai vrut, mut-o mai bine la „N-a mai vrut”.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Renunță</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy}
            onClick={(event) => {
              event.preventDefault()
              void remove()
            }}
          >
            {busy ? 'Șterg…' : 'Da, șterge-o'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
