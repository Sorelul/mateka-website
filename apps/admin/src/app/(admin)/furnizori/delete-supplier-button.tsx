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

import { deleteSupplierAction } from './actions'

/** Ce se întâmplă cu produsele lui: rămân în catalog, fără furnizor. */
const consequence = (count: number): string => {
  if (count === 0) return 'Nu are produse în catalog, deci nu se schimbă nimic altceva.'
  if (count === 1) return 'Produsul lui rămâne în catalog, dar fără furnizor.'
  return `Cele ${countRo(count, '', 'produse')} ale lui rămân în catalog, dar fără furnizor.`
}

export const DeleteSupplierButton = ({
  supplierId,
  name,
  version,
  productCount,
  canDelete,
}: {
  supplierId: number
  name: string
  version: number
  productCount: number
  canDelete: boolean
}) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  if (!canDelete) {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Button type="button" variant="destructive" disabled aria-describedby="delete-disabled-reason">
          <Trash2 aria-hidden />
          Șterge furnizorul
        </Button>
        <p id="delete-disabled-reason" className="text-sm text-muted-foreground">
          Nu poți șterge: îți lipsește dreptul „Șterge” la Furnizori.
        </p>
      </div>
    )
  }

  const remove = async () => {
    setPending(true)
    const result = await deleteSupplierAction({ id: supplierId, version })
    setPending(false)
    if (!result.ok) {
      setOpen(false)
      toast.error(result.error.message)
      return
    }
    setOpen(false)
    toast.success(`Am șters furnizorul „${name}”.`)
    router.push('/furnizori')
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="destructive">
          <Trash2 aria-hidden />
          Șterge furnizorul
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Ștergi furnizorul „{name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            {consequence(productCount)} Ștergerea nu se poate anula.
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
