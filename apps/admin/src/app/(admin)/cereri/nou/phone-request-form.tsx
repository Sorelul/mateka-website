'use client'

/**
 * „Cerere primită la telefon”: cine a sunat, cum ajunge marfa, ce vrea (rânduri din catalog sau scrise de
 * mână, sau doar ce construiește) și o notiță. La salvare cererea se leagă singură de client (după telefon
 * sau email) și se deschide pagina ei, unde se pun prețurile.
 */
import { DELIVERY_LABELS, DELIVERY_MODES, REQUEST_LIMITS, type DeliveryMode } from '@mateka/core/forms/requests'
import { CircleAlert, Plus, Trash2 } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { useUnsavedChangesGuard } from '@/components/editor/use-unsaved-changes-guard'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { createPhoneRequestAction } from '../actions'
import { AddLinePanel, type LineInput } from '../add-line'

type Values = {
  name: string
  phone: string
  email: string
  delivery: DeliveryMode
  address: string
  message: string
  needsHelp: boolean
  projectNote: string
  stage: 'oferta' | 'sunat'
  note: string
}

const EMPTY: Values = {
  name: '',
  phone: '',
  email: '',
  delivery: 'pickup',
  address: '',
  message: '',
  needsHelp: false,
  projectNote: '',
  stage: 'oferta',
  note: '',
}

type CollectedLine = { line: LineInput; label: string; key: number }

/** Cât a cerut, cum a scris omul: „20 buc”, „2 kg”, „3”. */
const collectedDetail = (line: LineInput): string => {
  if (line.source === 'manual') return line.kind === 'product' ? `${line.quantity} ${line.unit ?? 'buc'}` : `${line.quantity} buc`
  return line.lengthM ? `${line.quantity} buc` : line.quantity
}

export const PhoneRequestForm = () => {
  const router = useRouter()
  const [values, setValues] = useState<Values>(EMPTY)
  const [lines, setLines] = useState<CollectedLine[]>([])
  const [adding, setAdding] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const sending = useRef(false)
  const dirty = !done && (JSON.stringify(values) !== JSON.stringify(EMPTY) || lines.length > 0)
  useUnsavedChangesGuard(dirty)

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((current) => ({ ...current, [key]: value }))

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    // O singură trimitere (și la două apăsări în aceeași clipă, înainte ca butonul să se oprească): după
    // reușită rămâne oprit, pagina pleacă la cererea nouă.
    if (sending.current || done) return
    if (!values.name.trim()) {
      setErrors({ name: 'Scrie numele clientului.' })
      return
    }
    sending.current = true
    setBusy(true)
    setErrors({})
    setFormError(null)
    try {
      const result = await createPhoneRequestAction({ ...values, lines: lines.map((entry) => entry.line) })
      if (!result.ok) {
        setErrors(result.error.fields ?? {})
        setFormError(result.error.message)
        sending.current = false
        setBusy(false)
        return
      }
      setDone(true)
      toast.success('Am scris cererea. Pune prețurile și trimite oferta.')
      router.push(`/cereri/${result.data.id}`)
      return
    } catch {
      setFormError('Nu am putut contacta serverul. Verifică internetul și încearcă din nou.')
    }
    sending.current = false
    setBusy(false)
  }

  const lineError = (index: number) =>
    Object.entries(errors)
      .filter(([key]) => key.startsWith(`lines.${index}`))
      .map(([, message]) => message)[0]

  const text = (key: 'name' | 'phone' | 'email', label: string, options: { hint?: string; type?: string; max: number; optional?: boolean }) => (
    <Field id={`nou-${key}`} label={label} hint={options.hint} error={errors[key]} optional={options.optional}>
      <Input
        id={`nou-${key}`}
        type={options.type ?? 'text'}
        value={values[key]}
        maxLength={options.max}
        autoComplete="off"
        onChange={(event) => set(key, event.target.value)}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={describedBy(`nou-${key}`, { hint: options.hint, error: errors[key] })}
      />
    </Field>
  )

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {formError ? (
        <Alert variant="error">
          <CircleAlert aria-hidden />
          <p>{formError}</p>
        </Alert>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-5">
          <h2 className="text-xl font-bold">Cine a sunat</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            {text('name', 'Numele', { max: REQUEST_LIMITS.name })}
            {text('phone', 'Telefonul', {
              type: 'tel',
              max: REQUEST_LIMITS.phone,
              hint: 'Fără telefon și fără email, cererea ajunge la „De verificat”.',
            })}
          </div>
          {text('email', 'Emailul', { type: 'email', max: REQUEST_LIMITS.email, optional: true, hint: 'Ca să-i poți trimite oferta pe email.' })}

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-base font-semibold">Unde ați rămas</legend>
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ['oferta', 'Am vorbit, trimit oferta'],
                  ['sunat', 'De sunat înapoi'],
                ] as const
              ).map(([stage, label]) => (
                <label
                  key={stage}
                  className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-[10px] border border-input bg-white px-3.5 has-checked:border-2 has-checked:border-ink has-checked:font-semibold has-focus-visible:ring-3 has-focus-visible:ring-ring/30"
                >
                  <input type="radio" name="pas" checked={values.stage === stage} onChange={() => set('stage', stage)} className="size-5 accent-ink" />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <h2 className="text-xl font-bold">Ce vrea</h2>
          {lines.length > 0 ? (
            <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
              {lines.map((entry, index) => (
                <li key={entry.key} className="flex items-start justify-between gap-3 px-4 py-2.5">
                  <div className="flex min-w-0 flex-col">
                    <span className="font-semibold">{entry.label}</span>
                    <span className="text-[15px] text-text-2">{collectedDetail(entry.line)}</span>
                    {lineError(index) ? <span className="text-sm font-medium text-destructive">{lineError(index)}</span> : null}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Scoate rândul ${entry.label}`}
                    onClick={() => setLines((current) => current.filter((candidate) => candidate.key !== entry.key))}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[15px] text-muted-foreground">
              Adaugă ce a cerut. Prețurile le pui după, pe pagina cererii. Dacă nu știe exact ce-i trebuie, scrie mai jos ce
              construiește.
            </p>
          )}
          {adding ? (
            <AddLinePanel
              onClose={() => setAdding(false)}
              onAdd={async (line, label) => {
                if (lines.length >= REQUEST_LIMITS.lines) return `Cel mult ${REQUEST_LIMITS.lines} de rânduri.`
                setLines((current) => [...current, { line, label, key: Date.now() + Math.random() }])
                return null
              }}
            />
          ) : (
            <Button type="button" variant="outline" className="w-fit" onClick={() => setAdding(true)}>
              <Plus aria-hidden />
              Adaugă un produs
            </Button>
          )}

          <label className="flex min-h-11 items-center gap-2.5 text-base">
            <input type="checkbox" checked={values.needsHelp} onChange={(event) => set('needsHelp', event.target.checked)} className="size-5 accent-ink" />
            Nu știe exact ce-i trebuie (vrea ajutor cu lista)
          </label>
          <Field id="nou-project" label="Ce construiește" error={errors.projectNote} optional>
            <Textarea
              id="nou-project"
              rows={2}
              className="min-h-20"
              value={values.projectNote}
              maxLength={REQUEST_LIMITS.projectNote}
              placeholder="De exemplu: un gard de 20 m, un foișor 3 × 4 m"
              onChange={(event) => set('projectNote', event.target.value)}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-5">
          <h2 className="text-xl font-bold">Livrare și notițe</h2>
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-base font-semibold">Cum ajunge marfa</legend>
            <div className="flex flex-wrap gap-2">
              {DELIVERY_MODES.map((mode) => (
                <label
                  key={mode}
                  className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-[10px] border border-input bg-white px-3.5 has-checked:border-2 has-checked:border-ink has-checked:font-semibold has-focus-visible:ring-3 has-focus-visible:ring-ring/30"
                >
                  <input type="radio" name="livrare" checked={values.delivery === mode} onChange={() => set('delivery', mode)} className="size-5 accent-ink" />
                  {DELIVERY_LABELS[mode]}
                </label>
              ))}
            </div>
          </fieldset>
          {values.delivery === 'pickup' ? null : (
            <Field id="nou-address" label="Adresa de livrare" error={errors.address}>
              <Input id="nou-address" value={values.address} maxLength={REQUEST_LIMITS.address} onChange={(event) => set('address', event.target.value)} />
            </Field>
          )}
          <Field id="nou-message" label="Ce a mai spus clientul" error={errors.message} optional>
            <Textarea id="nou-message" rows={2} className="min-h-20" value={values.message} maxLength={REQUEST_LIMITS.message} onChange={(event) => set('message', event.target.value)} />
          </Field>
          <Field id="nou-note" label="Notiță pentru colegi" hint="O văd doar colegii, nu și clientul." error={errors.note} optional>
            <Textarea id="nou-note" rows={2} className="min-h-20" value={values.note} maxLength={REQUEST_LIMITS.note} onChange={(event) => set('note', event.target.value)} />
          </Field>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={busy}>
            {busy ? 'Salvez…' : 'Salvează cererea'}
          </Button>
          <Button type="button" variant="outline" onClick={() => router.push('/cereri')} disabled={busy}>
            Renunță
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
