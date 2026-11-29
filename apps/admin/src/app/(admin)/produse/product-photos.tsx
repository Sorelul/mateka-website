'use client'

/**
 * Pozele unui produs (galeria sau grila de sub descriere): adăugare (una sau mai multe, pe rând),
 * ordinea cu butoane („Înainte”/„Înapoi”, „Fă-o principală”), textul pozei și scoaterea.
 * Fiecare schimbare crește versiunea produsului: o primește de la pagină și o dă înapoi (`onVersion`),
 * ca formularul să salveze apoi cu versiunea bună.
 */
import { PLACEMENT_LABELS, type ProductImagePlacement } from '@mateka/core/forms/products'
import type { ProductImage } from '@mateka/core/services/products'
import { ChevronLeft, ChevronRight, ImagePlus, Star, Trash2, Type } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useId, useRef, useState } from 'react'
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
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

import { moveImageAction, removeImageAction, updateImageAltAction } from './actions'
import { uploadImage } from './upload'

// Fără HEIC: așa, iPhone-ul trimite poza ca JPEG.
const ACCEPT = 'image/jpeg,image/png,image/webp,image/gif,image/avif'

const tileButton =
  'inline-flex h-11 items-center justify-center gap-1 rounded-lg border border-input bg-white px-2 text-sm font-semibold text-foreground hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none disabled:pointer-events-none disabled:opacity-40'

type Props = {
  productId: number
  placement: ProductImagePlacement
  images: ProductImage[]
  version: number
  onVersion: (version: number) => void
  canUpdate: boolean
  /** Produsul se vede pe site: pozele noi apar acolo imediat. */
  published?: boolean
  /** Cât timp se încarcă poze, „Salvează” din pagină așteaptă. */
  onBusyChange?: (uploading: boolean) => void
}

export const ProductPhotos = ({
  productId,
  placement,
  images,
  version,
  onVersion,
  canUpdate,
  published = false,
  onBusyChange,
}: Props) => {
  const router = useRouter()
  const headingId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const [altFor, setAltFor] = useState<number | null>(null)
  const [altText, setAltText] = useState('')
  const [altError, setAltError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<number | null>(null)
  const list = images.filter((image) => image.placement === placement).sort((a, b) => a.position - b.position)
  const labels = PLACEMENT_LABELS[placement]
  const gallery = placement === 'gallery'

  const done = (newVersion: number, message: string) => {
    onVersion(newVersion)
    setAnnouncement(message)
    router.refresh()
  }

  const upload = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    const chosen = [...files]
    onBusyChange?.(true)
    let current = version
    let added = 0
    for (const [index, file] of chosen.entries()) {
      setBusy(chosen.length > 1 ? `Încarc poza ${index + 1} din ${chosen.length}…` : 'Încarc poza…')
      const result = await uploadImage<{ fileId: number; version: number }>(
        { pentru: 'produs', id: productId, versiune: current, loc: placement },
        file,
      )
      if (!result.ok) {
        toast.error(result.error.fields?.file ? `${file.name}: ${result.error.fields.file}` : result.error.message)
        // Altcineva a schimbat produsul: nu mai are rost să trimitem restul.
        if (result.error.code === 'conflict' || result.error.code === 'forbidden') break
        continue
      }
      current = result.data.version
      added += 1
    }
    setBusy(null)
    onBusyChange?.(false)
    if (inputRef.current) inputRef.current.value = ''
    if (added > 0) {
      const message = added === 1 ? 'Am adăugat poza.' : `Am adăugat ${added} poze.`
      toast.success(message)
      done(current, message)
    }
  }

  const move = async (fileId: number, to: 'up' | 'down' | 'first', position: number) => {
    setBusy('Mut poza…')
    const result = await moveImageAction({ productId, version, placement, fileId, to })
    setBusy(null)
    if (!result.ok) return toast.error(result.error.message)
    const target = to === 'first' ? 1 : to === 'up' ? position : position + 2
    done(result.data.version, gallery && target === 1 ? 'Poza e acum principală.' : `Poza e acum pe locul ${target} din ${list.length}.`)
  }

  const remove = async (fileId: number) => {
    setBusy('Scot poza…')
    const result = await removeImageAction({ productId, version, placement, fileId })
    setBusy(null)
    setRemoving(null)
    if (!result.ok) return toast.error(result.error.message)
    toast.success('Am scos poza.')
    done(result.data.version, 'Am scos poza.')
  }

  const saveAlt = async () => {
    if (altFor === null) return
    setBusy('Salvez textul…')
    const result = await updateImageAltAction({ productId, version, fileId: altFor, alt: altText })
    setBusy(null)
    if (!result.ok) {
      setAltError(result.error.fields?.alt ?? result.error.message)
      return
    }
    setAltFor(null)
    toast.success('Am salvat textul pozei.')
    done(result.data.version, 'Am salvat textul pozei.')
  }

  const disabled = !canUpdate || busy !== null

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id={headingId} className="text-[22px] font-bold">
            {labels.title}
          </h2>
          <p className="text-[15px] text-muted-foreground">{labels.hint}</p>
        </div>
        {published && canUpdate ? (
          <p className="-mt-2 text-[15px] text-text-2">Pozele noi apar pe site imediat ce se încarcă.</p>
        ) : null}

        <ul aria-labelledby={headingId} className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-4">
          {list.map((image, index) => {
            const name = `poza ${index + 1} din ${list.length}`
            return (
              <li key={image.fileId} className="flex flex-col gap-2">
                <div
                  className={cn(
                    'relative aspect-square overflow-hidden rounded-[10px] bg-[#ECE8E0]',
                    gallery && index === 0 && 'ring-2 ring-ink',
                  )}
                >
                  {/* Pozele vin prin /poze/[id] (doar pentru colegi în cont), deja micșorate: fără next/image. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/poze/${image.fileId}`}
                    alt={image.alt ?? ''}
                    width={image.width ?? undefined}
                    height={image.height ?? undefined}
                    loading="lazy"
                    className="size-full object-cover"
                  />
                  {gallery && index === 0 ? (
                    <span className="absolute bottom-2 left-2 rounded-full bg-ink px-2 py-0.5 text-xs font-bold text-white">
                      Principală
                    </span>
                  ) : null}
                </div>
                {canUpdate ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      className={tileButton}
                      disabled={disabled || index === 0}
                      aria-label={`Mută ${name} mai în față`}
                      onClick={() => void move(image.fileId, 'up', index)}
                    >
                      <ChevronLeft aria-hidden className="size-4" />
                      Înainte
                    </button>
                    <button
                      type="button"
                      className={tileButton}
                      disabled={disabled || index === list.length - 1}
                      aria-label={`Mută ${name} mai în spate`}
                      onClick={() => void move(image.fileId, 'down', index)}
                    >
                      Înapoi
                      <ChevronRight aria-hidden className="size-4" />
                    </button>
                    <button
                      type="button"
                      className={tileButton}
                      disabled={disabled}
                      aria-label={`Ce se vede în ${name}`}
                      aria-expanded={altFor === image.fileId}
                      onClick={() => {
                        setAltFor(altFor === image.fileId ? null : image.fileId)
                        setAltText(image.alt ?? '')
                        setAltError(null)
                      }}
                    >
                      <Type aria-hidden className="size-4" />
                      Text
                    </button>
                    <button
                      type="button"
                      className={cn(tileButton, 'text-destructive')}
                      disabled={disabled}
                      aria-label={`Scoate ${name}`}
                      onClick={() => setRemoving(image.fileId)}
                    >
                      <Trash2 aria-hidden className="size-4" />
                      Scoate
                    </button>
                    {gallery && index > 0 ? (
                      <button
                        type="button"
                        className={cn(tileButton, 'col-span-2')}
                        disabled={disabled}
                        aria-label={`Fă ${name} principală (apare în catalog)`}
                        onClick={() => void move(image.fileId, 'first', index)}
                      >
                        <Star aria-hidden className="size-4" />
                        Fă-o principală
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            )
          })}

          {canUpdate ? (
            <li>
              <label
                className={cn(
                  'flex aspect-square cursor-pointer flex-col items-center justify-center gap-2 rounded-[10px] border-2 border-dashed border-[#A8A196] p-3 text-center text-[15px] font-semibold text-text-2 hover:bg-paper has-focus-visible:ring-3 has-focus-visible:ring-ring/40',
                  busy && 'pointer-events-none opacity-60',
                )}
              >
                <ImagePlus aria-hidden className="size-7" />
                {busy && busy.startsWith('Încarc') ? busy : 'Adaugă poze'}
                <span className="text-sm font-normal text-muted-foreground">JPG, PNG, WEBP · cel mult 10 MB</span>
                <input
                  ref={inputRef}
                  type="file"
                  accept={ACCEPT}
                  multiple
                  disabled={disabled}
                  className="sr-only"
                  onChange={(event) => void upload(event.target.files)}
                />
              </label>
            </li>
          ) : null}
        </ul>

        {list.length === 0 && !canUpdate ? <p className="text-base text-muted-foreground">Nicio poză încă.</p> : null}

        {altFor !== null ? (
          <div className="flex flex-col gap-2 rounded-lg border border-line bg-paper/60 p-4">
            <label htmlFor={`${headingId}-alt`} className="text-base font-semibold">
              Ce se vede în poză
            </label>
            <p id={`${headingId}-alt-hint`} className="-mt-1 text-[15px] text-muted-foreground">
              Pentru Google și pentru cine nu vede poza. De exemplu „Dulap de brad, stivuit în depozit”. Se schimbă la toate
              produsele care folosesc poza.
            </p>
            <div className="flex flex-wrap gap-2">
              <Input
                id={`${headingId}-alt`}
                value={altText}
                maxLength={300}
                aria-invalid={Boolean(altError)}
                aria-describedby={`${headingId}-alt-hint${altError ? ` ${headingId}-alt-error` : ''}`}
                onChange={(event) => {
                  setAltText(event.target.value)
                  setAltError(null)
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void saveAlt()
                  }
                }}
                className="min-w-0 flex-1"
              />
              <Button type="button" onClick={() => void saveAlt()} disabled={busy !== null}>
                Salvează textul
              </Button>
              <Button type="button" variant="outline" onClick={() => setAltFor(null)}>
                Renunță
              </Button>
            </div>
            {altError ? (
              <p id={`${headingId}-alt-error`} className="text-[15px] font-medium text-destructive">
                {altError}
              </p>
            ) : null}
          </div>
        ) : null}

        {!canUpdate ? (
          <p className="text-[15px] text-muted-foreground">
            Pozele nu se pot schimba: îți lipsește dreptul „Modifică” la Produse.
          </p>
        ) : null}
        <p className="sr-only" aria-live="polite">
          {busy ?? announcement}
        </p>
      </CardContent>

      <AlertDialog open={removing !== null} onOpenChange={(open) => (open ? null : setRemoving(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Scoți poza?</AlertDialogTitle>
            <AlertDialogDescription>
              Nu se mai vede la produs. Dacă nu o mai folosește nimic altceva, se șterge de tot.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy !== null}>Renunță</AlertDialogCancel>
            <AlertDialogAction
              disabled={busy !== null}
              onClick={(event) => {
                event.preventDefault()
                if (removing !== null) void remove(removing)
              }}
            >
              {busy === 'Scot poza…' ? 'Scot…' : 'Da, scoate-o'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
