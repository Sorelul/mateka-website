'use client'

/**
 * Ștergerea unui cont făcut din greșeală (de exemplu cu emailul greșit). Doar pentru un cont care n-a
 * lucrat deloc în admin; serviciul verifică oricum din nou (cheile din bază).
 */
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

import { deleteTeamMemberAction } from './actions'

export const DeleteMemberButton = ({ id, name, version }: { id: string; name: string; version: number }) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  const remove = async () => {
    setPending(true)
    const result = await deleteTeamMemberAction({ id, version })
    setPending(false)
    setOpen(false)
    if (!result.ok) {
      toast.error(result.error.message)
      router.refresh()
      return
    }
    toast.success(`Am șters contul „${name}”.`)
    router.push('/echipa')
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="destructive">
          <Trash2 aria-hidden />
          Șterge contul
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ștergi contul „{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            N-a lucrat încă nimic în admin, deci contul se poate șterge de tot. Ștergerea nu se poate anula; dacă e
            nevoie, îi faci altul.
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
  )
}
