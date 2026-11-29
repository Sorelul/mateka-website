'use client'

/**
 * Confirmarea dinaintea unei salvări cu urmări care nu se văd în formular: cineva devine administrator
 * (poate tot, inclusiv echipa) sau intră cu alt email (linkurile vechi nu mai merg).
 */
import { useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

type ConfirmSaveProps = {
  open: boolean
  title: string
  consequences: string[]
  confirmLabel?: string
  onCancel: () => void
  onConfirm: () => Promise<void>
}

export const ConfirmSave = ({ open, title, consequences, confirmLabel = 'Da, salvează', onCancel, onConfirm }: ConfirmSaveProps) => {
  const [pending, setPending] = useState(false)

  return (
    <AlertDialog open={open} onOpenChange={(next) => (next || pending ? undefined : onCancel())}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-2">
              {consequences.map((text) => (
                <p key={text}>{text}</p>
              ))}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Renunță</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            className="bg-primary hover:bg-primary-hover"
            onClick={async (event) => {
              event.preventDefault()
              setPending(true)
              try {
                await onConfirm()
              } finally {
                setPending(false)
              }
            }}
          >
            {pending ? 'Salvez…' : confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
