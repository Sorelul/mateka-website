'use client'

/**
 * Formularul unui act, deschis chiar sub actul la care s-a apăsat (nu într-o fereastră): un act nou,
 * „Am reînnoit” (felul e deja ales, prima zi e ziua de după vechiul termen sau azi) sau „Schimbă” (o greșeală de
 * scris). Datele se aleg din calendarul telefonului; butoanele „6 luni”, „1 an”, „2 ani” pun ultima zi.
 */
import {
  DOCUMENT_KIND_LABELS,
  documentFormSchema,
  seriesKey,
  VEHICLE_DOCUMENT_KINDS,
  type DocumentFormValues,
} from '@mateka/core/forms/fleet'
import {
  farFutureMessage,
  formatDay,
  isFarFuture,
  parseDayInput,
  periodEnd,
  type Day,
} from '@mateka/core/forms/fleet-dates'
import { normalizeSearch } from '@mateka/core/search'
import type { ServiceError } from '@mateka/core/services/context'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { addVehicleDocumentAction, updateVehicleDocumentAction } from '../actions'

export type DocumentFormMode =
  | { kind: 'add' }
  | { kind: 'renew' }
  | { kind: 'edit'; documentId: number; version: number }

type FieldName = keyof DocumentFormValues
const FIELD_NAMES: FieldName[] = ['kind', 'label', 'validFrom', 'validUntil', 'reference', 'provider', 'cost', 'note']

const PERIODS = [
  { months: 6, label: '6 luni' },
  { months: 12, label: '1 an' },
  { months: 24, label: '2 ani' },
] as const

const selectClassName =
  'h-12 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive'

/** Ce scrie omul după ce a pus actul: reînnoit, adăugat, sau pus la cele de dinainte. */
const savedMessage = (mode: DocumentFormMode, data: object): string => {
  if ('older' in data && data.older && 'currentUntil' in data && typeof data.currentUntil === 'string') {
    return `Am pus actul la cele de dinainte (cel de acum e valabil până la ${formatDay(data.currentUntil)}).`
  }
  return mode.kind === 'edit' ? 'Am salvat actul.' : mode.kind === 'renew' ? 'Am pus actul nou.' : 'Am adăugat actul.'
}

export const DocumentForm = ({
  mode,
  vehicleId,
  initial,
  today,
  idPrefix,
  currentIds,
  onClose,
}: {
  mode: DocumentFormMode
  vehicleId: number
  initial: DocumentFormValues
  /** Ziua de azi din București, de la server (pentru „1 an” fără prima zi și „Sigur 2072?”). */
  today: Day
  /** Id-urile câmpurilor trebuie să fie unice în pagină. */
  idPrefix: string
  /**
   * Actul de acum al fiecărei serii pe care o are mașina (cheia: `seriesKey`). Un act nou îl trimite pe cel
   * al seriei lui (`currentId`), ca serviciul să refuze dacă între timp a pus altcineva unul.
   */
  currentIds: Readonly<Record<string, number>>
  onClose: () => void
}) => {
  const router = useRouter()
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  /** Ultima zi pe care omul a confirmat-o după „Sigur 2072?” (a doua apăsare o trimite). */
  const [confirmedFor, setConfirmedFor] = useState<string | null>(null)
  const form = useForm<DocumentFormValues>({ resolver: zodResolver(documentFormSchema), defaultValues: initial })
  const { errors, isSubmitting } = form.formState
  const kind = useWatch({ control: form.control, name: 'kind' })
  const info = DOCUMENT_KIND_LABELS[kind]
  const id = (name: string) => `${idPrefix}-${name}`

  const showError = ({ code, message, fields }: ServiceError, validUntil: string) => {
    if (code === 'not_found') {
      toast.error(message)
      onClose()
      router.refresh()
      return
    }
    if (code === 'conflict' && !fields) {
      setConflict(message)
      router.refresh()
      return
    }
    if (fields?.confirm === 'validUntil') setConfirmedFor(validUntil)
    const known = Object.entries(fields ?? {}).filter(([name]) => FIELD_NAMES.includes(name as FieldName))
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as FieldName, { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const submit = form.handleSubmit(async (values) => {
    setFormError(null)
    setConflict(null)
    // „Sigur 2072?”: o ultimă zi la peste 5 ani se trimite doar după a doua apăsare (ca greșelile de an).
    const until = parseDayInput(values.validUntil)
    const changed = mode.kind !== 'edit' || values.validUntil !== initial.validUntil
    const far = Boolean(until && changed && isFarFuture(until, today))
    if (far && confirmedFor !== values.validUntil) {
      setConfirmedFor(values.validUntil)
      form.setError('validUntil', { message: farFutureMessage(until!) }, { shouldFocus: true })
      return
    }
    const confirmFarDate = far && confirmedFor === values.validUntil
    const result =
      mode.kind === 'edit'
        ? await updateVehicleDocumentAction({ ...values, confirmFarDate, id: mode.documentId, version: mode.version })
        : await addVehicleDocumentAction({
            ...values,
            confirmFarDate,
            vehicleId,
            currentId:
              currentIds[seriesKey({ kind: values.kind, labelKey: values.kind === 'altul' ? normalizeSearch(values.label) : null })] ??
              null,
          })
    if (!result.ok) return showError(result.error, values.validUntil)
    toast.success(savedMessage(mode, result.data))
    onClose()
    router.refresh()
  })

  const setPeriod = (months: number) => {
    const from = parseDayInput(form.getValues('validFrom')) ?? today
    if (!form.getValues('validFrom')) form.setValue('validFrom', from, { shouldDirty: true })
    form.setValue('validUntil', periodEnd(from, months), { shouldDirty: true, shouldValidate: true })
  }

  const text = (name: 'label' | 'reference' | 'provider' | 'cost', label: string, hint?: string, optional = true) => (
    <Field id={id(name)} label={label} hint={hint} error={errors[name]?.message} optional={optional}>
      <Input
        id={id(name)}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(id(name), { hint, error: errors[name] })}
        autoComplete="off"
        inputMode={name === 'cost' ? 'decimal' : undefined}
        {...form.register(name)}
      />
    </Field>
  )

  const date = (name: 'validFrom' | 'validUntil', label: string, hint: string, optional: boolean) => (
    <Field id={id(name)} label={label} hint={hint} error={errors[name]?.message} optional={optional}>
      <Input
        id={id(name)}
        type="date"
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(id(name), { hint, error: errors[name] })}
        {...form.register(name)}
      />
    </Field>
  )

  const willRenew = mode.kind === 'add' && kind !== 'altul' && seriesKey({ kind, labelKey: null }) in currentIds

  return (
    <form
      onSubmit={submit}
      noValidate
      className="@container flex flex-col gap-5 rounded-xl border-2 border-ink/80 bg-white p-4 sm:p-5"
      aria-label={mode.kind === 'edit' ? 'Schimbă actul' : mode.kind === 'renew' ? 'Actul nou' : 'Adaugă un act'}
    >
      {conflict ? (
        <Alert variant="warning">
          <CircleAlert aria-hidden />
          <div className="flex flex-col items-start gap-2">
            <p className="font-semibold">{conflict}</p>
            <p>Ce ai scris tu nu s-a salvat. După reîncărcare vezi varianta nouă.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
              <RefreshCw aria-hidden />
              Reîncarcă pagina
            </Button>
          </div>
        </Alert>
      ) : null}
      {formError ? (
        <Alert variant="error">
          <CircleAlert aria-hidden />
          <p>{formError}</p>
        </Alert>
      ) : null}

      {mode.kind === 'add' ? (
        <Field id={id('kind')} label="Ce act e" hint={info.hint} error={errors.kind?.message}>
          <select
            id={id('kind')}
            className={selectClassName}
            aria-invalid={Boolean(errors.kind)}
            aria-describedby={describedBy(id('kind'), { hint: true, error: errors.kind })}
            {...form.register('kind')}
          >
            {VEHICLE_DOCUMENT_KINDS.map((value) => (
              <option key={value} value={value}>
                {value === 'altul' ? 'Alt act (scrii tu ce)' : DOCUMENT_KIND_LABELS[value].label}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {willRenew ? (
        <p className="-mt-2 text-[15px] text-text-2">
          Mașina are deja {info.label}. Dacă actul ăsta e mai nou, devine cel de acum și cel vechi trece la „Actele de
          dinainte”; dacă e mai vechi, intră acolo.
        </p>
      ) : null}

      {kind === 'altul' ? text('label', 'Ce act e', 'De exemplu „Verificare extinctor”.', false) : null}

      <div className="grid gap-5 @md:grid-cols-2">
        {date('validFrom', 'Prima zi', 'De când e valabil.', true)}
        {date('validUntil', 'Ultima zi', 'Ultima zi în care e bun, ca pe act.', false)}
      </div>
      <div className="-mt-2 flex flex-wrap items-center gap-2">
        <span className="text-[15px] text-muted-foreground">E valabil</span>
        {PERIODS.map((period) => (
          <Button key={period.months} type="button" variant="outline" size="sm" onClick={() => setPeriod(period.months)}>
            {period.label}
          </Button>
        ))}
      </div>

      <div className="grid gap-5 @md:grid-cols-2">
        {text('reference', info.reference)}
        {text('provider', info.provider)}
        {text('cost', 'Cât a costat (lei)', 'De exemplu 450 sau 1.450,50.')}
      </div>

      <Field id={id('note')} label="Notă" error={errors.note?.message} optional>
        <Textarea
          id={id('note')}
          rows={2}
          aria-invalid={Boolean(errors.note)}
          aria-describedby={describedBy(id('note'), { error: errors.note })}
          {...form.register('note')}
        />
      </Field>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? 'Salvez…' : mode.kind === 'edit' ? 'Salvează actul' : 'Pune actul'}
        </Button>
        <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
          Renunță
        </Button>
      </div>
    </form>
  )
}
