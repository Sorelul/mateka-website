'use client'

/**
 * Oferta: totalul (refăcut pe loc din ce scrie omul, cu reducerea, dacă e), ce mai lipsește, trimiterea pe
 * WhatsApp sau pe email, „Descarcă PDF” (oferta din ce e salvat, de pus de mână pe WhatsApp) și trimiterile
 * de până acum, fiecare cu PDF-ul ei. „Vezi exact ce primește clientul” deschide previzualizarea: emailul, cum
 * arată, și textul de WhatsApp, făcute pe server din ce e salvat. Trimiterea pleacă doar pe versiunea
 * cererii din previzualizare (dacă între timp s-a schimbat ceva, serviciul refuză și previzualizarea se reface).
 */
import { formatLei, formatWhen } from '@mateka/core/format'
import { OFFER_CHANNEL_LABELS, REQUEST_CONFLICT, type DiscountTotals } from '@mateka/core/forms/requests'
import type { RequestOfferSend } from '@mateka/core/services/requests'
import type { OfferPreview } from '@mateka/core/services/requests-offer'
import { normalizePhone } from '@mateka/core/search'
import { Copy, Eye, FileDown, FileText, Mail, MessageCircle } from 'lucide-react'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Sheet, SheetContent, SheetDescription, SheetTitle } from '@/components/ui/sheet'
import { cn } from '@/lib/utils'

import { previewOfferAction, recordWhatsappAction, sendOfferEmailAction } from '../actions'
import { useEditor } from './editor'

type Mode = 'email' | 'whatsapp' | 'view'

export const NO_EMAIL_SETUP =
  'Emailurile nu sunt configurate pe server, deci oferta nu poate pleca pe email. Trimite-o pe WhatsApp.'

type Props = {
  requestId: number
  totalBani: number | null
  /** Rândurile la prețul standard și reducerea; null până are preț fiecare rând. */
  discount: DiscountTotals | null
  transportBani: number
  delivery: 'pickup' | 'city' | 'county'
  validDays: number
  problems: string[]
  email: string | null
  phone: string
  sends: RequestOfferSend[]
  emailReady: boolean
  canUpdate: boolean
  /** Se salvează ceva sau sunt căsuțe nesalvate: oferta așteaptă. */
  unsaved: boolean
  now: string
}

const PREVIEW_FAILED = 'Nu am putut face previzualizarea. Verifică internetul și încearcă din nou.'

/** Previzualizarea, din ce e salvat acum. Panoul se face din nou la fiecare deschidere (`key`). */
const PreviewSheet = ({
  mode,
  setMode,
  canUpdate,
}: {
  mode: Mode
  setMode: (mode: Mode | null) => void
  canUpdate: boolean
}) => {
  const editor = useEditor()
  const [preview, setPreview] = useState<OfferPreview | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [tab, setTab] = useState<'email' | 'whatsapp'>(mode === 'whatsapp' ? 'whatsapp' : 'email')
  const [confirmResend, setConfirmResend] = useState<string | null>(null)
  const [opened, setOpened] = useState(false)
  const [busy, setBusy] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)

  const applyPreview = (result: Awaited<ReturnType<typeof previewOfferAction>>) => {
    if (result.ok) setPreview(result.data)
    else setLoadError(result.error.message)
    setLoading(false)
  }

  useEffect(() => {
    let stale = false
    previewOfferAction(editor.requestId).then(
      (result) => {
        if (!stale) applyPreview(result)
      },
      () => {
        if (stale) return
        setLoadError(PREVIEW_FAILED)
        setLoading(false)
      },
    )
    return () => {
      stale = true
    }
    // Doar la deschidere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const reload = async () => {
    setLoading(true)
    setLoadError(null)
    setPreview(null)
    try {
      applyPreview(await previewOfferAction(editor.requestId))
    } catch {
      setLoadError(PREVIEW_FAILED)
      setLoading(false)
    }
  }

  const failed = (message: string) => {
    if (message === REQUEST_CONFLICT) {
      setSendError('Cererea s-a schimbat de când ai deschis previzualizarea. Uită-te din nou la ofertă: am refăcut-o.')
      setConfirmResend(null)
      void reload()
    } else setSendError(message)
  }

  const sendEmail = async (confirm: boolean) => {
    if (!preview) return
    setBusy(true)
    setSendError(null)
    try {
      const result = await sendOfferEmailAction({ id: editor.requestId, version: preview.version, confirmResend: confirm })
      if (!result.ok) return failed(result.error.message)
      if (!result.data.sent) return setConfirmResend(result.data.message)
      toast.success(result.data.message)
      setMode(null)
    } catch {
      setSendError('Nu am putut contacta serverul. Verifică internetul: oferta poate să nu fi plecat.')
    } finally {
      setBusy(false)
    }
  }

  const recordWhatsapp = async () => {
    if (!preview) return
    setBusy(true)
    setSendError(null)
    try {
      const result = await recordWhatsappAction({ id: editor.requestId, version: preview.version })
      if (!result.ok) return failed(result.error.message)
      toast.success(result.data.message)
      setMode(null)
    } catch {
      setSendError('Nu am putut contacta serverul. Verifică internetul și apasă din nou „Am trimis”.')
    } finally {
      setBusy(false)
    }
  }

  const copy = async () => {
    if (!preview?.offer) return
    try {
      await navigator.clipboard.writeText(preview.offer.whatsappText)
      toast.success('Am copiat textul ofertei.')
    } catch {
      toast.error('Nu am putut copia textul. Selectează-l și copiază-l de mână.')
    }
  }

  const offer = preview?.offer ?? null
  const showEmail = mode === 'view' ? tab === 'email' : mode === 'email'

  return (
    <Sheet open onOpenChange={(open) => (open ? null : setMode(null))}>
      <SheetContent className="sm:mx-auto sm:max-w-3xl">
        <SheetTitle>{mode === 'email' ? 'Trimite oferta pe email' : mode === 'whatsapp' ? 'Trimite oferta pe WhatsApp' : 'Ce primește clientul'}</SheetTitle>
        <SheetDescription>Oferta e făcută din ce e salvat acum în cerere.</SheetDescription>

        {mode === 'view' ? (
          <div role="tablist" aria-label="Cum o primește" className="flex gap-2">
            {(['email', 'whatsapp'] as const).map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={cn(
                  'inline-flex min-h-11 items-center rounded-full border px-4 text-[15px] font-semibold',
                  tab === key ? 'border-ink bg-ink text-white' : 'border-input bg-white hover:bg-accent',
                )}
              >
                {key === 'email' ? 'Emailul' : 'WhatsApp'}
              </button>
            ))}
          </div>
        ) : null}

        {loading ? <p className="text-base text-muted-foreground">Fac previzualizarea…</p> : null}
        {loadError ? <Alert variant="error">{loadError}</Alert> : null}
        {preview && !offer ? (
          <Alert variant="warning">
            <div className="flex flex-col gap-1">
              <p className="font-semibold">Oferta nu poate pleca încă:</p>
              <ul className="list-disc pl-5">
                {preview.problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          </Alert>
        ) : null}

        {offer && showEmail ? (
          <div className="flex flex-col gap-3">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-[15px]">
              <dt className="text-muted-foreground">Către</dt>
              <dd className="break-all">{preview?.email ?? 'clientul nu și-a lăsat emailul'}</dd>
              <dt className="text-muted-foreground">Subiect</dt>
              <dd>{offer.subject}</dd>
            </dl>
            <iframe
              title="Emailul cu oferta, cum îl primește clientul"
              srcDoc={offer.html}
              sandbox=""
              className="h-[420px] w-full rounded-lg border border-line bg-paper"
            />
            {mode === 'email' ? (
              preview?.emailReady === false ? (
                <Alert variant="warning">{NO_EMAIL_SETUP}</Alert>
              ) : !preview?.email ? (
                <Alert variant="warning">Clientul nu și-a lăsat emailul. Scrie-l la contact sau trimite oferta pe WhatsApp.</Alert>
              ) : confirmResend ? (
                <Alert variant="warning">
                  <div className="flex flex-col items-start gap-3">
                    <p className="font-semibold">{confirmResend}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" onClick={() => void sendEmail(true)} disabled={busy}>
                        {busy ? 'Trimit…' : 'Da, trimite din nou'}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => setMode(null)} disabled={busy}>
                        Nu, las-o așa
                      </Button>
                    </div>
                  </div>
                </Alert>
              ) : (
                <Button type="button" onClick={() => void sendEmail(false)} disabled={busy || !canUpdate} className="w-fit">
                  <Mail aria-hidden />
                  {busy ? 'Trimit…' : `Trimite emailul (${formatLei(offer.totalBani)})`}
                </Button>
              )
            ) : null}
          </div>
        ) : null}

        {offer && !showEmail ? (
          <div className="flex flex-col gap-3">
            <pre className="max-h-[360px] overflow-auto rounded-lg border border-line bg-paper p-4 font-sans text-[15px] whitespace-pre-wrap">
              {offer.whatsappText}
            </pre>
            {mode === 'whatsapp' ? (
              preview?.whatsapp ? (
                <div className="flex flex-col gap-3">
                  <div className="flex flex-wrap gap-2">
                    <Button asChild>
                      <a
                        href={preview.whatsapp.url ?? preview.whatsapp.chatUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => {
                          setOpened(true)
                          if (!preview.whatsapp?.url) void copy()
                        }}
                      >
                        <MessageCircle aria-hidden />
                        Deschide WhatsApp cu oferta
                      </a>
                    </Button>
                    <Button type="button" variant="outline" onClick={() => void copy()}>
                      <Copy aria-hidden />
                      Copiază textul
                    </Button>
                  </div>
                  {preview.whatsapp.url ? null : (
                    <p className="text-[15px] text-text-2">
                      Oferta e prea lungă pentru link: WhatsApp se deschide fără text, iar textul e copiat. Lipește-l în chat.
                    </p>
                  )}
                  <div className="flex flex-col items-start gap-2 border-t border-line pt-3">
                    <p className="text-base">{opened ? 'Ai trimis oferta din WhatsApp?' : 'După ce trimiți oferta din WhatsApp, apasă „Am trimis”.'}</p>
                    <Button type="button" variant="ink" onClick={() => void recordWhatsapp()} disabled={busy || !canUpdate}>
                      {busy ? 'Notez…' : 'Am trimis'}
                    </Button>
                  </div>
                </div>
              ) : (
                <Alert variant="warning">Telefonul clientului nu arată a număr de WhatsApp. Corectează-l la contact sau trimite pe email.</Alert>
              )
            ) : null}
          </div>
        ) : null}

        {sendError ? <Alert variant="error">{sendError}</Alert> : null}
      </SheetContent>
    </Sheet>
  )
}

/** Adresa PDF-ului: oferta în lucru (de descărcat înainte de trimitere) sau o trimitere. */
export const offerPdfHref = (requestId: number, sendId?: number): string =>
  sendId === undefined ? `/cereri/${requestId}/pdf` : `/cereri/${requestId}/pdf/${sendId}`

export const OfferCard = ({
  requestId,
  totalBani,
  discount,
  transportBani,
  delivery,
  validDays,
  problems,
  email,
  phone,
  sends,
  emailReady,
  canUpdate,
  unsaved,
  now,
}: Props) => {
  const [mode, setModeState] = useState<Mode | null>(null)
  // Fiecare deschidere face previzualizarea din nou (alt `key`).
  const [opens, setOpens] = useState(0)
  const setMode = (next: Mode | null) => {
    if (next) setOpens((count) => count + 1)
    setModeState(next)
  }
  const at = new Date(now)
  const ready = problems.length === 0 && totalBani !== null
  const hasWhatsapp = normalizePhone(phone) !== null

  const blockedBy = !canUpdate
    ? 'Nu poți trimite oferte: îți lipsește dreptul „Modifică” la Cereri.'
    : unsaved
      ? 'Așteaptă să se salveze ce ai scris (sus apare „Salvat automat”), apoi trimite.'
      : null

  // Ce lipsește la canal se spune de la început (nu doar când oferta e gata), ca omul să știe pe unde o poate trimite.
  const emailReason = blockedBy ?? (!email ? 'Clientul nu și-a lăsat emailul.' : !emailReady ? NO_EMAIL_SETUP : null)
  const whatsappReason = blockedBy ?? (!hasWhatsapp ? 'Telefonul nu arată a număr de WhatsApp.' : null)

  return (
    <Card id="oferta" className="scroll-mt-4">
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold text-muted-foreground">Totalul ofertei, cu TVA</span>
          <span className="font-display text-[40px] leading-none font-bold tabular-nums">
            {totalBani === null ? '–' : formatLei(totalBani)}
          </span>
          {discount && discount.discountBani > 0 ? (
            <span className="text-[15px] text-text-2">
              La prețul standard <span className="tabular-nums line-through">{formatLei(discount.standardTotalBani + transportBani)}</span>
              {' · '}
              <span className="font-semibold text-primary-hover">reducere {formatLei(discount.discountBani)}</span>
            </span>
          ) : null}
          <span className="text-[15px] text-text-2">
            {delivery === 'pickup' ? 'Ridică de la depozit' : transportBani > 0 ? `Cu transport ${formatLei(transportBani)}` : 'Transport gratuit'}
            {` · bună ${validDays === 1 ? 'o zi' : `${validDays} zile`} de la trimitere`}
          </span>
        </div>

        {problems.length > 0 ? (
          <div className="flex flex-col gap-1 rounded-lg bg-paper px-4 py-3 text-[15px]">
            <span className="font-semibold">Ca oferta să poată pleca:</span>
            <ul className="list-disc pl-5 text-text-2">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          <Button type="button" variant="ink" disabled={!ready || Boolean(whatsappReason)} onClick={() => setMode('whatsapp')}>
            <MessageCircle aria-hidden />
            Trimite pe WhatsApp
          </Button>
          {whatsappReason ? <p className="text-sm text-muted-foreground">{whatsappReason}</p> : null}
          <Button type="button" variant="outline" disabled={!ready || Boolean(emailReason)} onClick={() => setMode('email')}>
            <Mail aria-hidden />
            Trimite pe email
          </Button>
          {emailReason && emailReason !== whatsappReason ? <p className="text-sm text-muted-foreground">{emailReason}</p> : null}
          {ready && !unsaved ? (
            <Button asChild variant="outline">
              <a href={offerPdfHref(requestId)} download>
                <FileDown aria-hidden />
                Descarcă PDF
              </a>
            </Button>
          ) : (
            <Button type="button" variant="outline" disabled>
              <FileDown aria-hidden />
              Descarcă PDF
            </Button>
          )}
          {ready && unsaved ? <p className="text-sm text-muted-foreground">PDF-ul se face din ce e salvat: așteaptă „Salvat automat”.</p> : null}
          <Button type="button" variant="link" className="w-fit" disabled={unsaved} onClick={() => setMode('view')}>
            <Eye aria-hidden />
            Vezi exact ce primește clientul
          </Button>
        </div>

        {sends.length > 0 ? (
          <div className="flex flex-col gap-2 border-t border-line pt-4">
            <h3 className="text-base font-semibold">Trimise până acum</h3>
            <ul className="flex flex-col gap-2 text-[15px]">
              {sends.map((send) => (
                <li key={send.id} className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-col">
                    <span>
                      {formatWhen(new Date(send.sentAt), at)} · {OFFER_CHANNEL_LABELS[send.sentVia]} · {formatLei(send.totalBani)}
                    </span>
                    <span className="text-sm break-all text-muted-foreground">
                      Oferta nr. {requestId}-{send.number} · {send.sentVia === 'email' ? send.recipient : `la ${send.recipient}`}
                      {send.sentByName ? ` · de ${send.sentByName}` : ''}
                    </span>
                  </div>
                  <a
                    href={offerPdfHref(requestId, send.id)}
                    target="_blank"
                    rel="noopener"
                    aria-label={`PDF-ul ofertei nr. ${requestId}-${send.number}`}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 font-semibold text-primary-hover underline-offset-4 hover:underline focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
                  >
                    <FileText aria-hidden className="size-4" />
                    PDF
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
      {mode ? <PreviewSheet key={`${mode}-${opens}`} mode={mode} setMode={setMode} canUpdate={canUpdate} /> : null}
    </Card>
  )
}
