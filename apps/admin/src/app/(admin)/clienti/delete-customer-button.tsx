'use client'

import { countRo } from '@mateka/core/format'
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

import { deleteCustomerAction } from './actions'

/** Ce se mai șterge odată cu el: notele și fișierele (cererile îl opresc; vezi mai jos). */
const consequence = (notes: number, files: number): string => {
  const parts = [
    notes > 0 ? countRo(notes, 'o notă', 'note') : null,
    files > 0 ? countRo(files, 'un fișier', 'fișiere') : null,
  ].filter(Boolean)
  return parts.length > 0
    ? `Se șterg și telefoanele și emailurile lui, plus ${parts.join(' și ')}.`
    : 'Se șterg și telefoanele și emailurile lui.'
}

/**
 * „Șterge clientul”, cu motivul scris sub buton când nu se poate: fără drept, sau clientul are cereri
 * (atunci se unește cu alt client sau rămâne).
 */
export const DeleteCustomerButton = ({
  customerId,
  name,
  version,
  hasRequests,
  noteCount,
  fileCount,
  canDelete,
}: {
  customerId: number
  name: string
  version: number
  /** Doar dacă are cereri, nu câte: numărul îl vede doar cine vede cererile. */
  hasRequests: boolean
  noteCount: number
  fileCount: number
  canDelete: boolean
}) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  const blocked = !canDelete
    ? 'Nu poți șterge: îți lipsește dreptul „Șterge” la Clienți.'
    : hasRequests
      ? 'Nu se poate șterge: are cereri. Unește-l cu alt client sau păstrează-l.'
      : null

  if (blocked) {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Button type="button" variant="destructive" disabled aria-describedby="delete-disabled-reason">
          <Trash2 aria-hidden />
          Șterge clientul
        </Button>
        <p id="delete-disabled-reason" className="max-w-xs text-sm text-muted-foreground sm:text-right">
          {blocked}
        </p>
      </div>
    )
  }

  const remove = async () => {
    setPending(true)
    const result = await deleteCustomerAction({ id: customerId, version })
    setPending(false)
    setOpen(false)
    if (!result.ok) {
      toast.error(result.error.message)
      // Altcineva l-a schimbat, unit sau șters: pagina arată din nou ce e acum.
      if (result.error.code === 'conflict' || result.error.code === 'not_found') router.refresh()
      return
    }
    toast.success(`Am șters clientul „${name}”.`)
    router.push('/clienti')
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="destructive">
          <Trash2 aria-hidden />
          Șterge clientul
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ștergi clientul „{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {consequence(noteCount, fileCount)} Ștergerea nu se poate anula.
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
