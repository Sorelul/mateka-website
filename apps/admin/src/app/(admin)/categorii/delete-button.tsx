'use client'

/**
 * Ștergerea unei categorii sau mărci, cu confirmare. Când nu se poate (are produse, subcategorii),
 * butonul e oprit și spune de ce.
 */
import type { Result } from '@mateka/core/services/context'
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

import { DisabledReason } from '../produse/controls'

type Props = {
  /** „Șterge categoria”, „Șterge marca”. */
  label: string
  question: string
  consequence: string
  /** De ce nu se poate șterge; null = se poate. */
  blocked: string | null
  done: string
  backTo: string
  remove: () => Promise<Result<unknown>>
}

export const DeleteButton = ({ label, question, consequence, blocked, done, backTo, remove }: Props) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  if (blocked) {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Button type="button" variant="destructive" disabled aria-describedby="delete-disabled-reason">
          <Trash2 aria-hidden />
          {label}
        </Button>
        <DisabledReason id="delete-disabled-reason" className="max-w-sm text-sm sm:text-right">
          {blocked}
        </DisabledReason>
      </div>
    )
  }

  const confirm = async () => {
    setPending(true)
    const result = await remove()
    setPending(false)
    setOpen(false)
    if (!result.ok) return toast.error(result.error.message)
    toast.success(done)
    router.push(backTo)
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="destructive">
          <Trash2 aria-hidden />
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{question}</AlertDialogTitle>
          <AlertDialogDescription>{consequence} Ștergerea nu se poate anula.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Renunță</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault()
              void confirm()
            }}
          >
            {pending ? 'Șterg…' : 'Da, șterge'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
