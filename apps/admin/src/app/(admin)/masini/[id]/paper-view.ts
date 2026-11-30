/**
 * Actele mașinii, așa cum ajung în browser: doar ce arată pagina, fără momente (`Date`), plus valorile
 * de pornire ale formularelor („Schimbă”, „Am reînnoit”). Fără nimic de pe server.
 */
import { formatDecimal } from '@mateka/core/format'
import { emptyDocumentForm, type DocumentFormValues, type PaperSeries, type VehicleDocumentKind } from '@mateka/core/forms/fleet'
import { addDays, type Day, type PaperDeadline } from '@mateka/core/forms/fleet-dates'
import type { VehicleDocument } from '@mateka/core/services/fleet'

export type PaperView = {
  id: number
  version: number
  kind: VehicleDocumentKind
  label: string | null
  validFrom: Day | null
  validUntil: Day
  reference: string | null
  provider: string | null
  costBani: number | null
  note: string | null
  createdByName: string | null
}

export type SeriesView = {
  key: string
  kind: VehicleDocumentKind
  title: string
  closed: boolean
  deadline: PaperDeadline | null
  current: PaperView
  older: PaperView[]
}

const paperView = (document: VehicleDocument): PaperView => ({
  id: document.id,
  version: document.version,
  kind: document.kind,
  label: document.label,
  validFrom: document.validFrom,
  validUntil: document.validUntil,
  reference: document.reference,
  provider: document.provider,
  costBani: document.costBani,
  note: document.note,
  createdByName: document.createdByName,
})

export const toSeriesView = (series: PaperSeries<VehicleDocument>): SeriesView => ({
  key: series.key,
  kind: series.kind,
  title: series.title,
  closed: series.closed,
  deadline: series.deadline,
  current: paperView(series.current),
  older: series.older.map(paperView),
})

/** Bani → „1.450,50”, cum îl scrie omul în formular. */
const costInput = (bani: number | null): string => (bani === null ? '' : formatDecimal(bani / 100, 2))

/** „Schimbă”: actul cum e acum. */
export const editValues = (paper: PaperView): DocumentFormValues => ({
  kind: paper.kind,
  label: paper.label ?? '',
  validFrom: paper.validFrom ?? '',
  validUntil: paper.validUntil,
  reference: paper.reference ?? '',
  provider: paper.provider ?? '',
  cost: costInput(paper.costBani),
  note: paper.note ?? '',
})

/**
 * „Am reînnoit”: același fel (și nume, la „altul”), același furnizor. Prima zi = ziua de după vechiul
 * termen; dacă vechiul a expirat de mult, azi (din București), nu o zi din trecut.
 */
export const renewValues = (paper: PaperView, today: Day): DocumentFormValues => {
  const dayAfter = addDays(paper.validUntil, 1)
  return {
    ...emptyDocumentForm(paper.kind),
    label: paper.label ?? '',
    provider: paper.provider ?? '',
    validFrom: dayAfter > today ? dayAfter : today,
  }
}
