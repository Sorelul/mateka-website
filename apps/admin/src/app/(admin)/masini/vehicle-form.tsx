'use client'

/**
 * Datele unei mașini: la adăugare (cu kilometrii de acum, dacă vrei) și pe pagina mașinii. Verifică în
 * browser cu același schema zod ca serviciul; răspunsul serviciului (numărul e deja la altă mașină,
 * „altcineva a schimbat”, fără drept) apare lângă câmp sau deasupra formularului.
 */
import {
  emptyVehicleForm,
  kmLabel,
  newVehicleFormSchema,
  plateRequired,
  VEHICLE_KIND_LABELS,
  VEHICLE_KINDS,
  type NewVehicleFormValues,
} from '@mateka/core/forms/fleet'
import type { ServiceError } from '@mateka/core/services/context'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { createVehicleAction, updateVehicleAction } from './actions'

type VehicleFormProps =
  | { mode: 'create' }
  | {
      mode: 'edit'
      vehicleId: number
      version: number
      initial: Omit<NewVehicleFormValues, 'km'>
      canUpdate: boolean
    }

type FieldName = keyof NewVehicleFormValues
const FIELD_NAMES = Object.keys(emptyVehicleForm) as FieldName[]

export const VehicleForm = (props: VehicleFormProps) => {
  const router = useRouter()
  const editing = props.mode === 'edit'
  const readOnly = editing && !props.canUpdate
  // Versiunile doar cresc: cea mai nouă dintre cea de la server (după kilometri, scoatere din folosință)
  // și cea primită la ultima salvare de aici. Formularul nu se refăce la o versiune nouă.
  const [savedVersion, setSavedVersion] = useState(0)
  const version = editing ? Math.max(props.version, savedVersion) : 0
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)

  const form = useForm<NewVehicleFormValues>({
    // Pe pagina mașinii kilometrii au cardul lor: câmpul rămâne gol (e opțional), iar serviciul nu-l citește.
    resolver: zodResolver(newVehicleFormSchema),
    defaultValues: editing ? { ...props.initial, km: '' } : emptyVehicleForm,
  })
  const { errors, isSubmitting, isDirty } = form.formState
  const kind = useWatch({ control: form.control, name: 'kind' })

  // Datele din bază s-au schimbat (pagina reîncărcată): câmpurile neatinse le iau, cele scrise de om rămân.
  const initialKey = editing ? JSON.stringify(props.initial) : ''
  useEffect(() => {
    if (!editing) return
    form.reset({ ...props.initial, km: '' }, { keepDirtyValues: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialKey])

  const showError = ({ code, message, fields }: ServiceError) => {
    // Conflict fără câmpuri = altcineva a salvat între timp; cu câmpuri (numărul e deja luat) = lângă câmp.
    if (code === 'conflict' && !fields) {
      setConflict(message)
      return
    }
    const known = Object.entries(fields ?? {}).filter(([name]) => FIELD_NAMES.includes(name as FieldName))
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as FieldName, { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const submit = form.handleSubmit(async (values) => {
    setFormError(null)
    setConflict(null)

    if (editing) {
      const { km: _km, ...data } = values
      const result = await updateVehicleAction({ ...data, id: props.vehicleId, version })
      if (!result.ok) return showError(result.error)
      setSavedVersion(result.data.version)
      form.reset(values)
      toast.success('Am salvat datele mașinii.')
      router.refresh()
      return
    }

    const result = await createVehicleAction(values)
    if (!result.ok) return showError(result.error)
    toast.success('Am adăugat mașina. Acum pune-i actele.')
    router.push(`/masini/${result.data.id}`)
  })

  const textField = (
    name: 'plate' | 'name' | 'brand' | 'model' | 'year' | 'vin' | 'km',
    label: string,
    options: { hint?: string; optional?: boolean; inputMode?: 'numeric'; className?: string; upper?: boolean } = {},
  ) => (
    <Field
      id={name}
      label={label}
      hint={options.hint}
      error={errors[name]?.message}
      optional={options.optional}
      className={options.className}
    >
      <Input
        id={name}
        readOnly={readOnly}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { hint: options.hint, error: errors[name] })}
        autoComplete="off"
        inputMode={options.inputMode}
        className={cn(options.upper && 'uppercase placeholder:normal-case')}
        {...form.register(name)}
      />
    </Field>
  )

  const needsPlate = plateRequired(kind)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {conflict ? (
        <Alert variant="warning">
          <CircleAlert aria-hidden />
          <div className="flex flex-col items-start gap-2">
            <p className="font-semibold">{conflict}</p>
            <p>Ce ai scris tu nu s-a salvat. După reîncărcare vezi varianta nouă și poți schimba din nou.</p>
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

      <Card>
        {editing ? (
          <CardHeader>
            <CardTitle>Datele mașinii</CardTitle>
          </CardHeader>
        ) : null}
        {/* Coloanele se aleg după lățimea cardului (@container), nu a ecranului: pe pagina mașinii cardul stă
            într-o coloană îngustă. */}
        <CardContent className="@container flex flex-col gap-6">
          <fieldset className="flex flex-col gap-3" aria-describedby={errors.kind ? 'kind-error' : undefined}>
            <legend className="mb-1 text-base font-semibold">Ce fel de mașină e</legend>
            <div className="grid grid-cols-2 gap-3 @lg:grid-cols-3">
              {VEHICLE_KINDS.map((value) => (
                <label
                  key={value}
                  className={cn(
                    'flex min-h-12 min-w-0 cursor-pointer items-center gap-3 rounded-[10px] border border-input bg-white px-3.5 py-2.5 text-base has-checked:border-2 has-checked:border-ink has-checked:font-semibold has-focus-visible:ring-3 has-focus-visible:ring-ring/30',
                    readOnly && 'cursor-default',
                  )}
                >
                  <input
                    type="radio"
                    value={value}
                    disabled={readOnly}
                    className="size-5 shrink-0 accent-ink"
                    {...form.register('kind')}
                  />
                  {VEHICLE_KIND_LABELS[value]}
                </label>
              ))}
            </div>
            {errors.kind ? (
              <p id="kind-error" className="text-[15px] font-medium text-destructive">
                {errors.kind.message}
              </p>
            ) : null}
          </fieldset>

          <div className="grid gap-6 @md:grid-cols-2">
            {textField('plate', 'Numărul de înmatriculare', {
              hint: needsPlate ? 'De exemplu TL 12 ABC.' : 'Un stivuitor poate rămâne fără număr.',
              optional: !needsPlate,
              upper: true,
            })}
            {textField('name', 'Cum îi spuneți', {
              hint: 'De exemplu „Duba mare”. Ajută când aveți mai multe la fel.',
              optional: needsPlate,
            })}
            {textField('brand', 'Marca', { optional: true })}
            {textField('model', 'Modelul', { optional: true })}
            {textField('year', 'Anul fabricației', { optional: true, inputMode: 'numeric' })}
            {textField('vin', 'Seria de șasiu (VIN)', { optional: true, upper: true })}
            {editing
              ? null
              : textField('km', kmLabel(kind), {
                  hint: kind === 'stivuitor' ? 'Câte ore arată acum.' : 'Câți kilometri arată acum la bord.',
                  optional: true,
                  inputMode: 'numeric',
                })}
          </div>

          <Field id="note" label="Note" hint="Orice e bine de știut: cine o conduce, unde stă, ce are de reparat." error={errors.note?.message} optional>
            <Textarea
              id="note"
              readOnly={readOnly}
              rows={3}
              aria-invalid={Boolean(errors.note)}
              aria-describedby={describedBy('note', { hint: true, error: errors.note })}
              {...form.register('note')}
            />
          </Field>
        </CardContent>

        <CardFooter>
          <Button
            type="submit"
            disabled={readOnly || isSubmitting}
            aria-describedby={readOnly ? 'vehicle-save-disabled-reason' : undefined}
          >
            {isSubmitting ? 'Salvez…' : editing ? 'Salvează datele' : 'Adaugă mașina'}
          </Button>
          {editing ? (
            isDirty ? (
              <Button type="button" variant="outline" onClick={() => form.reset()}>
                Renunță la schimbări
              </Button>
            ) : null
          ) : (
            <Button asChild variant="outline">
              <Link href="/masini">Renunță</Link>
            </Button>
          )}
        </CardFooter>
        {readOnly ? (
          <p id="vehicle-save-disabled-reason" className="px-5 pb-4 text-[15px] text-muted-foreground sm:px-7">
            Nu poți salva: îți lipsește dreptul „Modifică” la Mașini.
          </p>
        ) : null}
      </Card>
    </form>
  )
}
