'use client'

/**
 * Poza (sau PDF-ul) trimisă de client și ce mai pun colegii (o poză primită pe WhatsApp). Pozele se văd
 * mici aici și „mare” prin `/fisiere/[id]`, doar pentru cine vede cererile. Încărcarea merge la ruta
 * `/cereri/[id]/fisiere` (oprește peste 10 MB înainte să citească fișierul). Scoți fișierele puse de tine;
 * pe celelalte (și poza clientului) doar cu dreptul „Șterge” la Cereri.
 */
import { formatDecimal, formatWhen } from '@mateka/core/format'
import { QUOTE_ATTACHMENT_MAX_BYTES } from '@mateka/core/forms/requests'
import type { RequestFile } from '@mateka/core/services/requests'
import { Download, FileText, ImageIcon, Trash2, Upload } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { removeFileAction } from '../actions'
import { ConfirmDialog } from '../confirm-dialog'
import { useEditor } from './editor'

const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif,application/pdf'
/** Pozele pe care browserul le poate arăta (HEIC de pe iPhone, nu peste tot). */
const SHOWN_IN_PAGE = ['image/jpeg', 'image/png', 'image/webp']

const formatSize = (bytes: number) =>
  bytes >= 1_000_000 ? `${formatDecimal(bytes / 1_000_000, 1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`

type UploadResponse = { ok: true; data: { version: number } } | { ok: false; error: { message: string; fields?: Record<string, string> } }

export const FilesCard = ({
  files,
  actorId,
  canUpload,
  canDeleteAny,
  now,
}: {
  files: RequestFile[]
  actorId: string
  canUpload: boolean
  canDeleteAny: boolean
  now: string
}) => {
  const editor = useEditor()
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const at = new Date(now)

  const upload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const file = data.get('file')
    if (!(file instanceof File) || file.size === 0) return setError('Alege o poză sau un PDF.')
    if (file.size > QUOTE_ATTACHMENT_MAX_BYTES) return setError('Fișierul e prea mare: cel mult 10 MB. Alege o poză mai mică.')
    setBusy(true)
    setError(null)
    const result = await editor.save(
      async () => {
        try {
          const response = await fetch(`/cereri/${editor.requestId}/fisiere`, { method: 'POST', body: data })
          const body = (await response.json().catch(() => null)) as UploadResponse | null
          if (body) return body.ok ? body : { ok: false as const, error: { code: 'invalid' as const, ...body.error } }
          return { ok: false as const, error: { code: 'invalid' as const, message: 'Nu am putut încărca fișierul. Încearcă din nou.' } }
        } catch {
          return { ok: false as const, error: { code: 'invalid' as const, message: 'Nu am putut contacta serverul. Verifică internetul și încearcă din nou.' } }
        }
      },
      { quiet: true, versioned: false },
    )
    setBusy(false)
    if (!result.ok) return setError(result.error.fields?.file ?? result.error.message)
    formRef.current?.reset()
    toast.success('Am pus fișierul la cerere.')
    router.refresh()
  }

  const [removing, setRemoving] = useState<RequestFile | null>(null)
  const remove = async (file: RequestFile) => {
    await editor.save(() => removeFileAction({ requestId: editor.requestId, fileId: file.fileId }), {
      success: `Am scos fișierul „${file.originalName}”.`,
      versioned: false,
    })
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">{files.some((file) => file.uploadedById === null) ? 'Poza trimisă de client' : 'Poze și fișiere'}</h2>
        {files.length === 0 ? <p className="text-base text-muted-foreground">Niciun fișier.</p> : null}
        <ul className="flex flex-col gap-4">
          {files.map((file) => {
            const image = file.mimeType.startsWith('image/')
            const removable = canUpload && (file.uploadedById === actorId || canDeleteAny)
            return (
              <li key={file.fileId} className="flex flex-col gap-2">
                {SHOWN_IN_PAGE.includes(file.mimeType) ? (
                  <a href={`/fisiere/${file.fileId}`} target="_blank" rel="noopener" className="block overflow-hidden rounded-lg border border-line bg-paper">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/fisiere/${file.fileId}`} alt={`Poza: ${file.originalName}`} loading="lazy" className="max-h-72 w-full object-contain" />
                  </a>
                ) : null}
                <div className="flex items-start gap-2">
                  {image ? (
                    <ImageIcon aria-hidden className="mt-3 size-5 shrink-0 text-muted-foreground" />
                  ) : (
                    <FileText aria-hidden className="mt-3 size-5 shrink-0 text-muted-foreground" />
                  )}
                  <div className="flex min-w-0 flex-1 flex-col">
                    <a
                      href={`/fisiere/${file.fileId}`}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex min-h-11 items-center font-semibold break-all text-ink underline-offset-4 hover:underline"
                    >
                      {image ? 'Deschide mare' : file.originalName}
                    </a>
                    <span className="text-sm text-muted-foreground">
                      {image ? `${file.originalName} · ` : ''}
                      {formatSize(file.sizeBytes)} · {formatWhen(new Date(file.createdAt), at)} ·{' '}
                      {file.uploadedByName ? `pus de ${file.uploadedByName}` : 'de la client'}
                    </span>
                  </div>
                  <Button asChild variant="ghost" size="icon">
                    <a href={`/fisiere/${file.fileId}?descarca=1`} aria-label={`Descarcă ${file.originalName}`}>
                      <Download aria-hidden />
                    </a>
                  </Button>
                  {removable ? (
                    <Button type="button" variant="ghost" size="icon" aria-label={`Scoate fișierul ${file.originalName}`} onClick={() => setRemoving(file)} disabled={editor.saving}>
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
        {canUpload ? (
          <form ref={formRef} onSubmit={upload} noValidate className="flex flex-col gap-3 border-t border-line pt-4">
            <label htmlFor="request-file" className="text-base font-semibold">
              Pune o poză sau un PDF
            </label>
            <p id="request-file-hint" className="-mt-2 text-[15px] text-muted-foreground">
              De exemplu lista primită pe WhatsApp. JPG, PNG, WebP, HEIC sau PDF, cel mult 10 MB.
            </p>
            <input
              id="request-file"
              name="file"
              type="file"
              accept={ACCEPT}
              aria-describedby={error ? 'request-file-hint request-file-error' : 'request-file-hint'}
              aria-invalid={Boolean(error)}
              className="min-h-12 w-full rounded-lg border border-input bg-white px-3 py-2.5 text-base file:mr-3 file:rounded-md file:border-0 file:bg-paper file:px-3 file:py-1.5 file:font-semibold"
            />
            {error ? (
              <p id="request-file-error" role="alert" className="text-[15px] font-medium text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="submit" variant="outline" disabled={busy} className="w-fit">
              <Upload aria-hidden />
              {busy ? 'Încarc…' : 'Încarcă'}
            </Button>
          </form>
        ) : null}
        {canUpload && !canDeleteAny && files.some((file) => file.uploadedById !== actorId) ? (
          <p className="text-sm text-muted-foreground">Poza clientului (și ce au pus alții) o poate scoate doar cine are dreptul „Șterge” la Cereri.</p>
        ) : null}
        <ConfirmDialog
          open={removing !== null}
          onOpenChange={(open) => (open ? null : setRemoving(null))}
          title={`Scoți fișierul „${removing?.originalName ?? ''}”?`}
          description="Se șterge de tot și nu se mai poate deschide. Nu se poate anula."
          confirmLabel="Da, scoate-l"
          onConfirm={() => {
            if (removing) void remove(removing)
          }}
        />
      </CardContent>
    </Card>
  )
}
