'use client'

/**
 * Fișierele clientului (contracte, facturi, poze, schițe): lista, încărcarea și scoaterea.
 * Încărcarea merge la ruta `/clienti/[id]/fisiere` (oprește peste 10 MB înainte să citească fișierul);
 * deschiderea, prin `/fisiere/[id]`, după drepturi.
 */
import { formatDecimal, formatWhen } from '@mateka/core/format'
import { CUSTOMER_LIMITS } from '@mateka/core/forms/customers'
import type { CustomerFile } from '@mateka/core/services/customers'
import { Download, FileText, ImageIcon, Trash2, Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

import { removeCustomerFileAction } from '../actions'

/** Aceeași limită ca pe server (MAX_FILE_BYTES din @mateka/core/storage, care nu se poate importa în browser). */
const MAX_BYTES = 10_000_000
const ACCEPT = 'image/*,.heic,.heif,application/pdf,.doc,.docx,.xls,.xlsx,.csv,.txt'

const formatSize = (bytes: number) =>
  bytes >= 1_000_000 ? `${formatDecimal(bytes / 1_000_000, 1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`

type UploadResponse = { ok: true } | { ok: false; error: { message: string; fields?: Record<string, string> } }

const RemoveFileButton = ({ customerId, file }: { customerId: number; file: CustomerFile }) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const label = file.title || file.originalName

  const remove = async () => {
    setPending(true)
    const result = await removeCustomerFileAction({ customerId, fileId: file.fileId })
    setPending(false)
    setOpen(false)
    if (!result.ok) {
      toast.error(result.error.message)
      if (result.error.code === 'conflict' || result.error.code === 'not_found') router.refresh()
      return
    }
    toast.success(`Am scos fișierul „${label}”.`)
    router.refresh()
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="ghost" size="icon" aria-label={`Scoate fișierul ${label}`}>
          <Trash2 aria-hidden />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Scoți fișierul „{label}”?</AlertDialogTitle>
          <AlertDialogDescription>Fișierul se șterge de tot și nu se mai poate deschide. Nu se poate anula.</AlertDialogDescription>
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
            {pending ? 'Șterg…' : 'Da, scoate-l'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

export const FilesCard = ({
  customerId,
  files,
  canUpload,
  canRemove,
  now,
}: {
  customerId: number
  files: CustomerFile[]
  canUpload: boolean
  canRemove: boolean
  now: string
}) => {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [pending, setPending] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const at = new Date(now)

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const file = data.get('file')
    if (!(file instanceof File) || file.size === 0) {
      setErrors({ file: 'Alege un fișier.' })
      return
    }
    if (file.size > MAX_BYTES) {
      setErrors({ file: 'Fișierul e prea mare: cel mult 10 MB. Trimite o poză mai mică sau un PDF mai scurt.' })
      return
    }
    setPending(true)
    setErrors({})
    try {
      const response = await fetch(`/clienti/${customerId}/fisiere`, { method: 'POST', body: data })
      const body = (await response.json().catch(() => null)) as UploadResponse | null
      if (!response.ok || !body?.ok) {
        const error = body && !body.ok ? body.error : null
        setErrors({ ...(error?.fields ?? {}), _: error?.message ?? 'Nu am putut încărca fișierul. Încearcă din nou.' })
        return
      }
      formRef.current?.reset()
      toast.success('Am încărcat fișierul.')
      router.refresh()
    } catch {
      setErrors({ _: 'Nu am putut contacta serverul. Verifică internetul și încearcă din nou.' })
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-bold">Fișiere</h2>
          <p className="text-[15px] text-muted-foreground">Contracte, facturi, poze, schițe. Se văd doar în admin.</p>
        </div>

        {files.length === 0 ? (
          <p className="text-base text-muted-foreground">Niciun fișier încă.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {files.map((file) => {
              const Icon = file.mimeType.startsWith('image/') ? ImageIcon : FileText
              return (
                <li key={file.fileId} className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
                  <Icon aria-hidden className="mt-3 size-5 shrink-0 text-muted-foreground" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <a
                      href={`/fisiere/${file.fileId}`}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex min-h-11 items-center font-semibold break-all text-ink underline-offset-4 hover:underline"
                    >
                      {file.title || file.originalName}
                    </a>
                    {file.note ? <p className="text-[15px] whitespace-pre-line text-text-2">{file.note}</p> : null}
                    <p className="text-sm text-muted-foreground">
                      {formatSize(file.sizeBytes)} · {formatWhen(new Date(file.createdAt), at)}
                      {file.uploadedByName ? ` · ${file.uploadedByName}` : ''}
                    </p>
                  </div>
                  <Button asChild variant="ghost" size="icon">
                    <a href={`/fisiere/${file.fileId}?descarca=1`} aria-label={`Descarcă ${file.title || file.originalName}`}>
                      <Download aria-hidden />
                    </a>
                  </Button>
                  {canRemove ? <RemoveFileButton customerId={customerId} file={file} /> : null}
                </li>
              )
            })}
          </ul>
        )}

        {canUpload ? (
          <form ref={formRef} onSubmit={upload} noValidate className="flex flex-col gap-3 border-t border-line pt-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="customer-file">Fișier nou</Label>
              <p id="customer-file-hint" className="-mt-1 text-[15px] text-muted-foreground">
                Poze, PDF, Word, Excel, CSV sau text, cel mult 10 MB.
              </p>
              <input
                id="customer-file"
                name="file"
                type="file"
                accept={ACCEPT}
                aria-describedby={errors.file ? 'customer-file-hint customer-file-error' : 'customer-file-hint'}
                aria-invalid={Boolean(errors.file)}
                className="min-h-12 w-full rounded-lg border border-input bg-white px-3 py-2.5 text-base file:mr-3 file:rounded-md file:border-0 file:bg-paper file:px-3 file:py-1.5 file:font-semibold"
              />
              {errors.file ? (
                <p id="customer-file-error" className="text-[15px] font-medium text-destructive">
                  {errors.file}
                </p>
              ) : null}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="customer-file-title">
                Titlu <span className="ml-1 font-normal text-muted-foreground">(dacă vrei)</span>
              </Label>
              <Input id="customer-file-title" name="title" maxLength={CUSTOMER_LIMITS.fileTitle} placeholder="Contract 2026, Factura 1043" />
              {errors.title ? <p className="text-[15px] font-medium text-destructive">{errors.title}</p> : null}
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="customer-file-note">
                Notă <span className="ml-1 font-normal text-muted-foreground">(dacă vrei)</span>
              </Label>
              <Input id="customer-file-note" name="note" maxLength={CUSTOMER_LIMITS.fileNote} />
              {errors.note ? <p className="text-[15px] font-medium text-destructive">{errors.note}</p> : null}
            </div>
            {errors._ && errors._ !== errors.file ? (
              <p role="alert" className="text-[15px] font-medium text-destructive">
                {errors._}
              </p>
            ) : null}
            <Button type="submit" variant="outline" disabled={pending} className="w-fit">
              <Upload aria-hidden />
              {pending ? 'Încarc…' : 'Încarcă fișierul'}
            </Button>
          </form>
        ) : (
          <p className="border-t border-line pt-4 text-[15px] text-muted-foreground">
            Nu poți încărca fișiere: îți lipsește dreptul „Modifică” la Clienți.
          </p>
        )}
        {canUpload && !canRemove && files.length > 0 ? (
          <p className="text-sm text-muted-foreground">Ca să scoți un fișier îți trebuie dreptul „Șterge” la Clienți.</p>
        ) : null}
      </CardContent>
    </Card>
  )
}
