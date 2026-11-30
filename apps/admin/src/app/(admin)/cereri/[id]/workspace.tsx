'use client'

/**
 * Pagina unei cereri, ca în ecranul aprobat: sus cine e și „Unde am rămas”; în stânga „Ce vrea” (rândurile
 * cu prețurile) și „Livrare și mesaj”; în dreapta oferta (totalul se face singur), clientul, poza și
 * notițele. Pe telefon, unul sub altul, cu totalul și „Trimite oferta” lipite jos.
 * Totul se salvează singur („Salvat automat”), cu versiunea cererii (vezi editor.tsx).
 */
import { formatLei, formatWhen } from '@mateka/core/format'
import { offerProblems, QUOTE_ORIGIN_LABELS } from '@mateka/core/forms/requests'
import type { RequestDetail } from '@mateka/core/services/requests'
import { ArrowLeft, CircleAlert, CircleCheck, LoaderCircle, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useRef, useState, type ReactNode } from 'react'

import { useUnsavedChangesGuard } from '@/components/editor/use-unsaved-changes-guard'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { updateContactAction } from '../actions'
import { EMPTY_DRAFTS, hasLineDrafts, liveQuote, mergeContactEdits, ordinalRequest, settleContactEdits, type OfferDrafts } from '../lib'
import { CustomerCard, type ContactValues } from './customer-card'
import { DeleteRequestButton } from './delete-request-button'
import { DeliveryCard } from './delivery-card'
import { EditorProvider, useRequestEditor, type SaveStatus } from './editor'
import { FilesCard } from './files-card'
import { LinesCard } from './lines-card'
import { NotesCard } from './notes-card'
import { OfferCard } from './offer-card'
import { StageBar } from './stage-bar'

export type RequestRights = {
  update: boolean
  delete: boolean
  seesCustomers: boolean
  /** Poate scădea marfa din stoc („Adaugă” la Stoc): linkul „Scade marfa din stoc”. */
  stockOut?: boolean
}

const SaveIndicator = ({ status }: { status: SaveStatus }) => {
  if (status === 'saving') {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-[15px] text-muted-foreground">
        <LoaderCircle aria-hidden className="size-4 animate-spin" />
        Se salvează…
      </span>
    )
  }
  if (status === 'error') {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-destructive">
        <CircleAlert aria-hidden className="size-4" />
        Nu s-a salvat tot
      </span>
    )
  }
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-[15px] text-success">
      <CircleCheck aria-hidden className="size-4" />
      Salvat automat
    </span>
  )
}

const contactOf = (request: RequestDetail): ContactValues => ({
  name: request.name,
  phone: request.phone,
  email: request.email ?? '',
  delivery: request.delivery,
  address: request.address ?? '',
  message: request.message ?? '',
  projectNote: request.projectNote ?? '',
  needsHelp: request.needsHelp,
})

export const RequestWorkspace = ({
  request,
  actorId,
  rights,
  emailReady,
  now,
  history,
}: {
  request: RequestDetail
  actorId: string
  rights: RequestRights
  emailReady: boolean
  now: string
  history: ReactNode
}) => {
  const editor = useRequestEditor(request.id, request.version)
  const [drafts, setDrafts] = useState<OfferDrafts>(EMPTY_DRAFTS)
  const at = new Date(now)

  const live = liveQuote(request.items, drafts, { delivery: request.delivery, deliveryCostBani: request.offer.deliveryCostBani })
  const problems = offerProblems({
    items: live.items,
    delivery: live.delivery,
    address: request.address,
    deliveryCostBani: live.deliveryCostBani,
  })
  // Orice e scris și nesalvat: prețuri, prețuri standard, cantități, felul prețului, transportul, livrarea
  // (aici), plus ce țin căsuțele lor (adresa, zilele, mesajul, notița, contactul: `editor.dirtyKeys`).
  const pendingDrafts =
    hasLineDrafts(drafts) ||
    drafts.deliveryCost !== undefined ||
    drafts.delivery !== undefined ||
    editor.dirtyKeys.length > 0
  const unsaved = editor.saving || pendingDrafts
  useUnsavedChangesGuard(unsaved)

  const contact = contactOf(request)

  /**
   * Contactul se salvează întreg (serviciul cere toate câmpurile); `patch` = ce s-a schimbat. Ce a schimbat
   * omul și încă nu s-a confirmat salvat intră și el (două salvări apropiate, adresa și livrarea, nu se strică
   * una pe alta); după salvare iese (o salvare de mai târziu pleacă de la ce e pe server, nu de la o valoare
   * veche a noastră peste una nouă a unui coleg).
   */
  const editedContact = useRef<Partial<ContactValues>>({})
  const saveContact = async (patch: Partial<ContactValues>): Promise<Record<string, string> | null> => {
    editedContact.current = mergeContactEdits(editedContact.current, patch)
    const payload = { ...contact, ...editedContact.current }
    const result = await editor.save((version) => updateContactAction({ ...payload, id: request.id, version }), { quiet: true })
    editedContact.current = settleContactEdits(editedContact.current, patch)
    return result.ok ? null : { ...(result.error.fields ?? {}), _: result.error.message }
  }

  const description = [
    QUOTE_ORIGIN_LABELS[request.origin],
    formatWhen(new Date(request.createdAt), at),
    request.customerRequestNumber && request.customerRequestNumber > 1 ? `${ordinalRequest(request.customerRequestNumber)} a lui` : null,
    request.origin === 'telefon' && request.createdByName ? `scrisă de ${request.createdByName}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <EditorProvider editor={editor}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/cereri"
            className="-ml-1 inline-flex min-h-11 w-fit items-center gap-2 rounded-lg px-1 text-base font-semibold text-text-2 hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
          >
            <ArrowLeft aria-hidden className="size-5" />
            Toate cererile
          </Link>
          {rights.update ? <SaveIndicator status={editor.status} /> : null}
        </div>

        <header className="flex flex-col gap-1">
          <h1 className="font-display text-[34px] leading-[1.05] font-bold break-words md:text-[44px]">{request.name}</h1>
          <p className="text-base text-muted-foreground">{description}</p>
        </header>

        {editor.conflict ? (
          <Alert variant="warning">
            <CircleAlert aria-hidden />
            <div className="flex flex-col items-start gap-2">
              <p className="font-semibold">{editor.conflict}</p>
              <p>Ultima ta schimbare nu s-a salvat. După reîncărcare vezi cererea cum e acum și poți schimba din nou.</p>
              <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
                <RefreshCw aria-hidden />
                Reîncarcă pagina
              </Button>
            </div>
          </Alert>
        ) : null}

        {request.needsHelp || request.projectNote ? (
          <div className="flex flex-col gap-1 rounded-xl border border-primary/30 bg-primary-soft px-5 py-4">
            <span className="text-lg font-bold text-primary-hover">Vrea ajutor cu lista</span>
            {request.projectNote ? (
              <p className="text-base whitespace-pre-line">
                <span className="font-semibold">Ce construiește: </span>
                {request.projectNote}
              </p>
            ) : (
              <p className="text-base">Nu știe exact ce-i trebuie. Sună-l și faceți lista împreună.</p>
            )}
          </div>
        ) : null}
        {request.smallOrderConfirmed ? (
          <p className="text-base text-text-2">A confirmat în formular că vrea doar atât (lista e mică).</p>
        ) : null}

        <StageBar stage={request.stage} lostReason={request.lostReason} lostNote={request.lostNote} canUpdate={rights.update} />

        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col gap-5">
            {request.message ? (
              <Card>
                <CardContent className="flex flex-col gap-2">
                  <h2 className="text-xl font-bold">Mesajul clientului</h2>
                  <p className="text-base whitespace-pre-line">{request.message}</p>
                </CardContent>
              </Card>
            ) : null}
            <LinesCard
              items={request.items}
              computed={live.items}
              drafts={drafts}
              setDrafts={setDrafts}
              canUpdate={rights.update}
              totals={live}
            />
            <DeliveryCard
              delivery={request.delivery}
              address={request.address}
              deliveryCostBani={request.offer.deliveryCostBani}
              validDays={request.offer.validDays}
              offerNote={request.offer.note}
              drafts={drafts}
              setDrafts={setDrafts}
              saveContact={saveContact}
              canUpdate={rights.update}
            />
          </div>

          <aside className="flex min-w-0 flex-col gap-5" aria-label="Oferta, clientul, poza și notițele">
            <OfferCard
              requestId={request.id}
              totalBani={live.offerTotalBani}
              discount={live.discount}
              transportBani={live.transportBani}
              delivery={live.delivery}
              validDays={request.offer.validDays}
              problems={problems}
              email={request.email}
              phone={request.phone}
              sends={request.sends}
              emailReady={emailReady}
              canUpdate={rights.update}
              unsaved={unsaved}
              now={now}
            />
            <CustomerCard
              contact={contact}
              customer={request.customer}
              customerLinked={request.customerLinked}
              customerReview={request.customerReview}
              requestNumber={request.customerRequestNumber}
              saveContact={saveContact}
              canUpdate={rights.update}
              seesCustomers={rights.seesCustomers}
            />
            <FilesCard files={request.files} actorId={actorId} canUpload={rights.update} canDeleteAny={rights.delete} now={now} />
            <NotesCard notes={request.notes} actorId={actorId} canWrite={rights.update} canDeleteAny={rights.delete} now={now} />
          </aside>
        </div>

        {history}

        <Card>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[15px] text-muted-foreground">Cererea #{request.id}</p>
            <div className="flex flex-wrap items-center gap-3">
              {rights.stockOut && request.items.length > 0 ? (
                <Link
                  href={`/stoc/iesire?cerere=${request.id}`}
                  className="text-[15px] font-semibold text-primary-hover hover:underline"
                >
                  Scade marfa din stoc
                </Link>
              ) : null}
              <DeleteRequestButton name={request.name} canDelete={rights.delete} />
            </div>
          </CardContent>
        </Card>

        <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] z-30 flex items-center justify-between gap-3 rounded-xl border border-line bg-white px-4 py-3 shadow-lg md:bottom-4 lg:hidden">
          <div className="flex flex-col">
            <span className="text-sm text-muted-foreground">Total, cu TVA</span>
            <span className="text-xl font-bold tabular-nums">{live.offerTotalBani === null ? '–' : formatLei(live.offerTotalBani)}</span>
          </div>
          {rights.update ? (
            <a
              href="#oferta"
              className="inline-flex min-h-12 items-center rounded-lg bg-ink px-4 font-semibold text-white hover:bg-ink-soft focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              Trimite oferta
            </a>
          ) : null}
        </div>
      </div>
    </EditorProvider>
  )
}
