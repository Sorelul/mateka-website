'use client'

/**
 * Actele mașinii, pe feluri: actul de acum sus (cu bulina lui și „Am reînnoit”), cele vechi dedesubt,
 * strânse. Actele care trebuie să existe și lipsesc apar gri, cu „Adaugă”. Formularele se deschid pe loc,
 * sub actul ales, câte unul odată.
 * Butoanele apar doar cui are dreptul: „Adaugă” un act nou, „Modifică” reînnoirea, schimbarea și
 * „Nu se mai reînnoiește”, „Șterge” ștergerea unui act.
 */
import { formatLei } from '@mateka/core/format'
import {
  DOCUMENT_KIND_LABELS,
  emptyDocumentForm,
  EXPECTED_DOCUMENTS,
  VEHICLE_DOCUMENT_KINDS,
  type VehicleDocumentKind,
  type VehicleKind,
} from '@mateka/core/forms/fleet'
import { formatDay, type Day } from '@mateka/core/forms/fleet-dates'
import { CircleDashed, FilePlus2, Pencil, RefreshCw, Trash2, Undo2, Ban } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

import { deleteVehicleDocumentAction, setVehicleDocumentClosedAction } from '../actions'
import { PaperChip } from '../paper-chip'
import { ConfirmDialog } from './confirm-dialog'
import { DocumentForm } from './document-form'
import { editValues, renewValues, type PaperView, type SeriesView } from './paper-view'

type Rights = { create: boolean; update: boolean; delete: boolean }

type Open =
  /** `top`: din „Adaugă un act” (sus); `block`: din „Adaugă RCA”, deschis în căsuța actului care lipsește. */
  | { mode: 'add'; kind: VehicleDocumentKind; place: 'top' | 'block' }
  | { mode: 'renew'; key: string }
  | { mode: 'edit'; id: number }
  | null

type Ask = { action: 'close' | 'reopen' | 'delete'; paper: PaperView; title: string } | null

const kindOrder = (kind: VehicleDocumentKind) => VEHICLE_DOCUMENT_KINDS.indexOf(kind)

/** „De la 13.03.2026 până la 12.03.2027”, apoi stația sau asigurătorul, numărul, costul. */
const PaperDetails = ({ paper, muted = false }: { paper: PaperView; muted?: boolean }) => {
  const info = DOCUMENT_KIND_LABELS[paper.kind]
  const facts = [
    paper.provider ? `${info.provider}: ${paper.provider}` : null,
    paper.reference ? `${info.reference}: ${paper.reference}` : null,
    paper.costBani !== null ? `Cost: ${formatLei(paper.costBani)}` : null,
  ].filter(Boolean)
  return (
    <div className={muted ? 'flex flex-col gap-0.5 text-[15px] text-text-2' : 'flex flex-col gap-1 text-base'}>
      <p>
        {paper.validFrom ? `De la ${formatDay(paper.validFrom)} ` : ''}
        {paper.validFrom ? 'până la' : 'Până la'} <span className="font-semibold">{formatDay(paper.validUntil)}</span>
      </p>
      {facts.length > 0 ? <p className="text-[15px] text-text-2">{facts.join(' · ')}</p> : null}
      {paper.note ? <p className="text-[15px] whitespace-pre-line text-text-2">{paper.note}</p> : null}
    </div>
  )
}

/** Ce act propune „Adaugă un act” de sus: CASCO la mașinile de drum care nu-l au, altfel „Alt act”. */
const suggestedKind = (vehicleKind: VehicleKind, series: SeriesView[]): VehicleDocumentKind =>
  EXPECTED_DOCUMENTS[vehicleKind].includes('rca') && !series.some((item) => item.kind === 'casco') ? 'casco' : 'altul'

export const PapersCard = ({
  vehicleId,
  vehicleKind,
  archived,
  today,
  series,
  missing,
  rights,
}: {
  vehicleId: number
  vehicleKind: VehicleKind
  archived: boolean
  today: Day
  series: SeriesView[]
  missing: VehicleDocumentKind[]
  rights: Rights
}) => {
  const router = useRouter()
  const [open, setOpen] = useState<Open>(null)
  const [ask, setAsk] = useState<Ask>(null)
  const [pending, setPending] = useState(false)
  const currentIds = Object.fromEntries(series.map((item) => [item.key, item.current.id]))
  const close = () => setOpen(null)

  const confirm = async () => {
    if (!ask) return
    setPending(true)
    const { paper, action, title } = ask
    const result =
      action === 'delete'
        ? await deleteVehicleDocumentAction({ id: paper.id, version: paper.version })
        : await setVehicleDocumentClosedAction({ id: paper.id, version: paper.version, closed: action === 'close' })
    setPending(false)
    setAsk(null)
    if (!result.ok) {
      toast.error(result.error.message)
      // Altcineva a schimbat sau a șters actul: pagina arată ce e acum în bază.
      if (result.error.code === 'conflict' || result.error.code === 'not_found') router.refresh()
      return
    }
    toast.success(
      action === 'delete'
        ? `Am șters ${title} valabil până la ${formatDay(paper.validUntil)}.`
        : action === 'close'
          ? `${title}: nu se mai reînnoiește. Nu mai primești alertă pentru el.`
          : `${title} se reînnoiește din nou.`,
    )
    router.refresh()
  }

  const formFor = (mode: Parameters<typeof DocumentForm>[0]['mode'], initial: Parameters<typeof DocumentForm>[0]['initial'], key: string) => (
    <DocumentForm
      mode={mode}
      vehicleId={vehicleId}
      initial={initial}
      today={today}
      idPrefix={`act-${key}`}
      currentIds={currentIds}
      onClose={close}
    />
  )

  /** Formularul unui act nou; cheia pe fel: alt fel = formular nou, cu felul ales (nu cel rămas de dinainte). */
  const addForm = (kind: VehicleDocumentKind, place: 'top' | 'block') => (
    <DocumentForm
      key={`${place}-${kind}`}
      mode={{ kind: 'add' }}
      vehicleId={vehicleId}
      initial={emptyDocumentForm(kind)}
      today={today}
      idPrefix="act-nou"
      currentIds={currentIds}
      onClose={close}
    />
  )

  const rightsNote =
    !rights.create && !rights.update
      ? 'Poți doar să vezi actele. Ca să pui sau să reînnoiești un act, cere-i unui administrator dreptul.'
      : !rights.update
        ? 'Poți pune acte noi, dar nu le poți reînnoi sau schimba: îți lipsește dreptul „Modifică” la Mașini.'
        : !rights.create
          ? 'Poți reînnoi și schimba actele, dar nu poți pune un fel nou de act: îți lipsește dreptul „Adaugă” la Mașini.'
          : null

  const entries = [
    ...series.map((item) => ({ order: kindOrder(item.kind), key: item.key, item, kind: item.kind })),
    ...missing.map((kind) => ({ order: kindOrder(kind), key: `lipsa-${kind}`, item: null, kind })),
  ].sort((a, b) => a.order - b.order)

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <CardTitle>Actele</CardTitle>
          <CardDescription>
            {archived
              ? 'Mașina e scoasă din folosință: actele rămân aici, dar nu dau alerte.'
              : 'Cel de acum e sus; cele vechi stau dedesubt. Alerta pornește cu 30 de zile înainte.'}
          </CardDescription>
        </div>
        {rights.create && !(open?.mode === 'add' && open.place === 'top') ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => setOpen({ mode: 'add', kind: suggestedKind(vehicleKind, series), place: 'top' })}
          >
            <FilePlus2 aria-hidden />
            Adaugă un act
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pt-4 sm:pt-4">
        {rightsNote ? <p className="text-[15px] text-muted-foreground">{rightsNote}</p> : null}
        {open?.mode === 'add' && open.place === 'top' ? addForm(open.kind, 'top') : null}
        {entries.length === 0 && open?.mode !== 'add' ? (
          <p className="text-base text-text-2">
            Încă nu are niciun act cu termen.{rights.create ? ' Apasă „Adaugă un act” ca să pui unul.' : ''}
          </p>
        ) : null}

        {entries.map((entry) =>
          entry.item ? (
            <SeriesBlock
              key={entry.key}
              series={entry.item}
              archived={archived}
              rights={rights}
              open={open}
              setOpen={setOpen}
              setAsk={setAsk}
              today={today}
              formFor={formFor}
            />
          ) : (
            <section
              key={entry.key}
              aria-label={`${DOCUMENT_KIND_LABELS[entry.kind].label} lipsește`}
              className="flex flex-col gap-3 rounded-xl border border-dashed border-line-strong bg-paper/60 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h3 className="text-lg font-bold">{DOCUMENT_KIND_LABELS[entry.kind].label}</h3>
                  <p className="text-[15px] text-text-2">{DOCUMENT_KIND_LABELS[entry.kind].hint}</p>
                </div>
                <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#d9d4cb] bg-[#eceae6] px-2.5 text-[14px] font-semibold text-[#57534e]">
                  <CircleDashed aria-hidden className="size-4" />
                  Lipsește
                </span>
              </div>
              {open?.mode === 'add' && open.place === 'block' && open.kind === entry.kind ? (
                // Formularul stă în căsuța actului care lipsește, unde a apăsat omul (pe telefon se vede).
                addForm(entry.kind, 'block')
              ) : rights.create ? (
                <Button
                  type="button"
                  variant="outline"
                  className="self-start"
                  onClick={() => setOpen({ mode: 'add', kind: entry.kind, place: 'block' })}
                >
                  <FilePlus2 aria-hidden />
                  Adaugă {DOCUMENT_KIND_LABELS[entry.kind].label}
                </Button>
              ) : null}
            </section>
          ),
        )}
      </CardContent>

      <ConfirmDialog
        open={ask !== null}
        onOpenChange={(value) => (value ? null : setAsk(null))}
        pending={pending}
        destructive={ask?.action === 'delete'}
        title={
          ask?.action === 'delete'
            ? `Ștergi ${ask.title} valabil până la ${formatDay(ask.paper.validUntil)}?`
            : ask?.action === 'close'
              ? `${ask.title} nu se mai reînnoiește?`
              : `${ask?.title ?? ''} se reînnoiește din nou?`
        }
        description={
          ask?.action === 'delete'
            ? 'E pentru un act pus din greșeală. Dacă l-ați reînnoit, apasă „Am reînnoit” în loc: așa rămâne și cel vechi. Ștergerea nu se poate anula.'
            : ask?.action === 'close'
              ? 'Nu mai primești alertă pentru el (de exemplu, ați renunțat la CASCO). Dacă îl faceți din nou, apasă „Am reînnoit”.'
              : 'Alerta pornește iar, după ultima zi a actului de acum.'
        }
        confirmLabel={ask?.action === 'delete' ? 'Da, șterge-l' : ask?.action === 'close' ? 'Da, nu se mai reînnoiește' : 'Da, se reînnoiește'}
        onConfirm={() => void confirm()}
      />
    </Card>
  )
}

const SeriesBlock = ({
  series,
  archived,
  rights,
  open,
  setOpen,
  setAsk,
  today,
  formFor,
}: {
  series: SeriesView
  archived: boolean
  rights: Rights
  open: Open
  setOpen: (open: Open) => void
  setAsk: (ask: Ask) => void
  today: Day
  formFor: (
    mode: Parameters<typeof DocumentForm>[0]['mode'],
    initial: Parameters<typeof DocumentForm>[0]['initial'],
    key: string,
  ) => ReactNode
}) => {
  const { current, deadline, title } = series
  const headingId = `serie-${series.key.replace(/[^a-z0-9]+/gi, '-')}`
  const renewing = open?.mode === 'renew' && open.key === series.key
  const editingCurrent = open?.mode === 'edit' && open.id === current.id
  const urgent = deadline !== null && deadline.state !== 'ok' && !archived

  const actions = (paper: PaperView, isCurrent: boolean) => (
    <div className="flex flex-wrap gap-2">
      {isCurrent && rights.update ? (
        <Button type="button" variant={urgent ? 'default' : 'outline'} size="sm" onClick={() => setOpen({ mode: 'renew', key: series.key })}>
          <RefreshCw aria-hidden />
          Am reînnoit
        </Button>
      ) : null}
      {rights.update ? (
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen({ mode: 'edit', id: paper.id })}>
          <Pencil aria-hidden />
          Schimbă
        </Button>
      ) : null}
      {isCurrent && rights.update ? (
        series.closed ? (
          <Button type="button" variant="ghost" size="sm" onClick={() => setAsk({ action: 'reopen', paper, title })}>
            <Undo2 aria-hidden />
            Se reînnoiește din nou
          </Button>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={() => setAsk({ action: 'close', paper, title })}>
            <Ban aria-hidden />
            Nu se mai reînnoiește
          </Button>
        )
      ) : null}
      {rights.delete ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-destructive hover:bg-destructive-soft"
          onClick={() => setAsk({ action: 'delete', paper, title })}
        >
          <Trash2 aria-hidden />
          Șterge
        </Button>
      ) : null}
    </div>
  )

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3 rounded-xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={headingId} className="text-lg font-bold">
          {title}
        </h3>
        {series.closed ? (
          <span className="inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[#d9d4cb] bg-[#eceae6] px-2.5 text-[14px] font-semibold text-[#57534e]">
            <Ban aria-hidden className="size-4" />
            Nu se mai reînnoiește
          </span>
        ) : deadline && !archived ? (
          <PaperChip state={deadline.state}>{deadline.text}</PaperChip>
        ) : null}
      </div>

      {editingCurrent ? formFor({ kind: 'edit', documentId: current.id, version: current.version }, editValues(current), `edit-${current.id}`) : <PaperDetails paper={current} />}
      {renewing ? formFor({ kind: 'renew' }, renewValues(current, today), `renew-${current.id}`) : null}
      {!editingCurrent && !renewing ? actions(current, true) : null}

      {series.older.length > 0 ? (
        <details className="group rounded-lg bg-paper/70 px-3 py-2">
          <summary className="min-h-11 cursor-pointer content-center text-[15px] font-semibold text-text-2">
            Actele de dinainte ({series.older.length})
          </summary>
          <ul className="flex flex-col divide-y divide-line">
            {series.older.map((paper) => (
              <li key={paper.id} className="flex flex-col gap-2 py-3">
                {open?.mode === 'edit' && open.id === paper.id ? (
                  formFor({ kind: 'edit', documentId: paper.id, version: paper.version }, editValues(paper), `edit-${paper.id}`)
                ) : (
                  <>
                    <PaperDetails paper={paper} muted />
                    {rights.update || rights.delete ? actions(paper, false) : null}
                  </>
                )}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  )
}
