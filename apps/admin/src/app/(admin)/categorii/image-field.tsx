'use client'

/**
 * O singură poză (poza categoriei, sigla mărcii): se pune sau se schimbă prin ruta /poze și se scoate
 * printr-o acțiune. Versiunea lucrului crește; formularul o primește înapoi (`onVersion`).
 */
import type { Result } from '@mateka/core/services/context'
import { ImagePlus, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'

import { DisabledReason } from '../produse/controls'
import { uploadImage } from '../produse/upload'

type Props = {
  label: string
  hint: string
  target: 'categorie' | 'marca'
  id: number
  version: number
  onVersion: (version: number) => void
  fileId: number | null
  alt: string
  canUpdate: boolean
  remove: (input: { id: number; version: number }) => Promise<Result<{ version: number }>>
}

export const ImageField = ({ label, hint, target, id, version, onVersion, fileId, alt, canUpdate, remove }: Props) => {
  const router = useRouter()
  const labelId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy('Încarc poza…')
    const result = await uploadImage<{ fileId: number; version: number }>({ pentru: target, id, versiune: version }, file)
    setBusy(null)
    if (inputRef.current) inputRef.current.value = ''
    if (!result.ok) return toast.error(result.error.fields?.file ?? result.error.message)
    onVersion(result.data.version)
    toast.success('Am pus poza.')
    router.refresh()
  }

  const removeImage = async () => {
    setBusy('Scot poza…')
    const result = await remove({ id, version })
    setBusy(null)
    if (!result.ok) return toast.error(result.error.message)
    onVersion(result.data.version)
    toast.success('Am scos poza.')
    router.refresh()
  }

  return (
    <div className="flex flex-col gap-3" role="group" aria-labelledby={labelId}>
      <div className="flex flex-col gap-1">
        <span id={labelId} className="text-base font-semibold">
          {label} <span className="font-normal text-muted-foreground">(dacă vrei)</span>
        </span>
        <p className="text-[15px] text-muted-foreground">{hint}</p>
      </div>
      <div className="flex flex-wrap items-center gap-4">
        <span className="inline-flex size-28 items-center justify-center overflow-hidden rounded-[10px] border border-line bg-[#ECE8E0] text-sm text-muted-foreground">
          {fileId ? (
            // Pozele vin prin /poze/[id] (doar pentru colegi în cont): fără next/image.
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`/poze/${fileId}`} alt={alt} className="size-full object-contain" />
          ) : (
            'Fără poză'
          )}
        </span>
        {canUpdate ? (
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex h-12 cursor-pointer items-center gap-2 rounded-lg border border-input bg-white px-5 text-base font-semibold hover:bg-accent has-focus-visible:ring-3 has-focus-visible:ring-ring/40">
              <ImagePlus aria-hidden className="size-5" />
              {busy === 'Încarc poza…' ? busy : fileId ? 'Schimbă poza' : 'Pune poză'}
              <input
                ref={inputRef}
                type="file"
                // Fără HEIC: așa, iPhone-ul trimite poza ca JPEG.
                accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                disabled={busy !== null}
                className="sr-only"
                onChange={(event) => void upload(event.target.files?.[0])}
              />
            </label>
            {fileId ? (
              <Button type="button" variant="destructive" disabled={busy !== null} onClick={() => void removeImage()}>
                <Trash2 aria-hidden />
                {busy === 'Scot poza…' ? 'Scot…' : 'Scoate poza'}
              </Button>
            ) : null}
          </div>
        ) : (
          <DisabledReason id={`${labelId}-reason`}>
            Nu poți schimba poza: îți lipsește dreptul „Modifică” la Categorii și mărci.
          </DisabledReason>
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {busy ?? ''}
      </p>
    </div>
  )
}
