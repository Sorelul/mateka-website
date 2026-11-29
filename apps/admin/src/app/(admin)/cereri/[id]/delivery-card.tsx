'use client'

/**
 * „Livrare și mesaj”: cum ajunge marfa, transportul (doar la livrare), adresa, câte zile e bună oferta și
 * mesajul pentru client. Fiecare se salvează singur, când omul iese din căsuță sau alege altă livrare.
 */
import { DELIVERY_LABELS, DELIVERY_MODES, REQUEST_LIMITS, type DeliveryMode } from '@mateka/core/forms/requests'
import { useRef, useState, type Dispatch, type SetStateAction } from 'react'

type LocalField = 'address' | 'days' | 'note'

import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

import { updateOfferAction } from '../actions'
import { createSentValues, leiInput, readLei, type OfferDrafts } from '../lib'
import { useEditor } from './editor'

type Props = {
  delivery: DeliveryMode
  address: string | null
  deliveryCostBani: number | null
  validDays: number
  offerNote: string | null
  drafts: OfferDrafts
  setDrafts: Dispatch<SetStateAction<OfferDrafts>>
  /** Întoarce null dacă s-a salvat, altfel mesajele (pe câmp, și `_` pentru cel general). */
  saveContact: (patch: { delivery?: DeliveryMode; address?: string }) => Promise<Record<string, string> | null>
  canUpdate: boolean
}

export const DeliveryCard = ({
  delivery,
  address,
  deliveryCostBani,
  validDays,
  offerNote,
  drafts,
  setDrafts,
  saveContact,
  canUpdate,
}: Props) => {
  const editor = useEditor()
  // Ce scrie omul acum (null = nimic nesalvat). `latest` ține aceleași valori pentru după o salvare: ciorna
  // se șterge doar dacă e încă textul trimis (dacă a scris altceva între timp, rămâne și pleacă la ieșire).
  const [local, setLocal] = useState<Record<LocalField, string | null>>({ address: null, days: null, note: null })
  const latest = useRef<Record<LocalField, string | null>>({ address: null, days: null, note: null })
  const [errors, setErrors] = useState<Record<string, string>>({})
  // Ce am trimis noi și pagina n-a adus încă (vezi createSentValues).
  const [sentValues] = useState(createSentValues)
  const changed = (field: string, value: string, onPage: string) => value !== sentValues.baseline(field, onPage, editor.pageVersion)
  const tracked = async (field: string, value: string, save: () => Promise<boolean>): Promise<boolean> => {
    const token = sentValues.send(field, value)
    const ok = await save()
    sentValues.done(field, token, value, ok ? editor.currentVersion() : null)
    return ok
  }
  const setDraft = (field: LocalField, value: string | null) => {
    latest.current = { ...latest.current, [field]: value }
    setLocal(latest.current)
    editor.markDirty(`livrare-${field}`, value !== null)
  }
  const settle = (field: LocalField, sent: string) => {
    if (latest.current[field] === sent) setDraft(field, null)
  }
  const addressDraft = local.address
  const daysDraft = local.days
  const noteDraft = local.note
  const shownDelivery = drafts.delivery ?? delivery
  const pickup = shownDelivery === 'pickup'

  const setError = (name: string, message: string | null) =>
    setErrors((current) => {
      const next = { ...current }
      if (message) next[name] = message
      else delete next[name]
      return next
    })

  const offer = async (fields: Record<string, unknown>, name: string): Promise<boolean> => {
    const result = await editor.save((version) => updateOfferAction({ requestId: editor.requestId, version, ...fields }), { quiet: true })
    setError(name, result.ok ? null : (Object.values(result.error.fields ?? {})[0] ?? result.error.message))
    return result.ok
  }

  const changeDelivery = async (next: DeliveryMode) => {
    setDrafts((current) => ({ ...current, delivery: next }))
    const problems = await saveContact({ delivery: next })
    setError('delivery', problems ? (problems.delivery ?? problems._ ?? 'Nu s-a salvat livrarea. Încearcă din nou.') : null)
    // Reușit sau nu, pe ecran rămâne ce e pe server, dacă omul n-a ales între timp alta.
    setDrafts((current) => (current.delivery === next ? { ...current, delivery: undefined } : current))
  }

  const commitCost = async () => {
    const text = drafts.deliveryCost
    if (text === undefined) return
    const bani = readLei(text)
    if (bani === undefined) return setError('deliveryCost', 'Scrie transportul în lei, de exemplu 150 (0 = gratuit).')
    const cost = String(bani)
    if (changed('deliveryCost', cost, String(deliveryCostBani)) && !(await tracked('deliveryCost', cost, () => offer({ deliveryCost: text }, 'deliveryCost'))))
      return
    setError('deliveryCost', null)
    setDrafts((current) => (current.deliveryCost === text ? { ...current, deliveryCost: undefined } : current))
  }

  const commitAddress = async () => {
    const sent = latest.current.address
    if (sent === null) return
    if (changed('address', sent.trim(), address ?? '')) {
      const ok = await tracked('address', sent.trim(), async () => {
        const problems = await saveContact({ address: sent })
        setError('address', problems ? (problems.address ?? problems._ ?? 'Nu s-a salvat adresa. Încearcă din nou.') : null)
        return !problems
      })
      if (!ok) return
    }
    settle('address', sent)
  }

  const commitDays = async () => {
    const sent = latest.current.days
    if (sent === null) return
    if (changed('validDays', sent.trim(), String(validDays)) && !(await tracked('validDays', sent.trim(), () => offer({ validDays: sent }, 'validDays'))))
      return
    settle('days', sent)
  }

  const commitNote = async () => {
    const sent = latest.current.note
    if (sent === null) return
    if (changed('note', sent.trim(), offerNote ?? '') && !(await tracked('note', sent.trim(), () => offer({ note: sent }, 'note')))) return
    settle('note', sent)
  }

  const errorText = (name: string) =>
    errors[name] ? (
      <p id={`${name}-error`} className="text-[15px] font-medium text-destructive">
        {errors[name]}
      </p>
    ) : null

  return (
    <Card>
      <CardContent className="flex flex-col gap-5">
        <h2 className="text-xl font-bold">Livrare și mesaj</h2>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-base font-semibold">Cum ajunge marfa</legend>
          <div className="flex flex-wrap gap-2">
            {DELIVERY_MODES.map((mode) => (
              <label
                key={mode}
                className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-[10px] border border-input bg-white px-3.5 text-base has-checked:border-2 has-checked:border-ink has-checked:font-semibold has-focus-visible:ring-3 has-focus-visible:ring-ring/30 has-disabled:cursor-default"
              >
                <input
                  type="radio"
                  name="livrare"
                  value={mode}
                  checked={shownDelivery === mode}
                  disabled={!canUpdate}
                  onChange={() => void changeDelivery(mode)}
                  className="size-5 accent-ink"
                />
                {DELIVERY_LABELS[mode]}
              </label>
            ))}
          </div>
          {errorText('delivery')}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-[160px_minmax(0,1fr)_150px]">
          <div className="flex flex-col gap-2">
            <Label htmlFor="transport">Transport (lei)</Label>
            <Input
              id="transport"
              inputMode="decimal"
              value={drafts.deliveryCost ?? leiInput(deliveryCostBani)}
              readOnly={!canUpdate}
              disabled={pickup}
              placeholder={pickup ? '–' : '0 = gratuit'}
              onChange={(event) => setDrafts((current) => ({ ...current, deliveryCost: event.target.value }))}
              onBlur={commitCost}
              aria-invalid={Boolean(errors.deliveryCost)}
              aria-describedby={pickup ? 'transport-hint' : errors.deliveryCost ? 'deliveryCost-error' : undefined}
            />
            {pickup ? (
              <p id="transport-hint" className="text-sm text-muted-foreground">
                La ridicare din depozit nu se pune transport.
              </p>
            ) : null}
            {errorText('deliveryCost')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="adresa">Adresa</Label>
            <Input
              id="adresa"
              value={addressDraft ?? address ?? ''}
              readOnly={!canUpdate}
              maxLength={REQUEST_LIMITS.address}
              placeholder={pickup ? 'Nu e nevoie la ridicare' : 'Strada, numărul, localitatea'}
              onChange={(event) => setDraft('address', event.target.value)}
              onBlur={commitAddress}
              aria-invalid={Boolean(errors.address)}
              aria-describedby={errors.address ? 'address-error' : undefined}
            />
            {errorText('address')}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="zile">Oferta e bună (zile)</Label>
            <Input
              id="zile"
              inputMode="numeric"
              value={daysDraft ?? String(validDays)}
              readOnly={!canUpdate}
              onChange={(event) => setDraft('days', event.target.value)}
              onBlur={commitDays}
              aria-invalid={Boolean(errors.validDays)}
              aria-describedby={errors.validDays ? 'validDays-error' : undefined}
            />
            {errorText('validDays')}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="mesaj-oferta">Mesaj pentru client (apare în ofertă)</Label>
          <Textarea
            id="mesaj-oferta"
            rows={2}
            className="min-h-20"
            value={noteDraft ?? offerNote ?? ''}
            readOnly={!canUpdate}
            maxLength={REQUEST_LIMITS.offerNote}
            placeholder={canUpdate ? 'De exemplu: Livrăm joi dimineață. Cheresteaua e uscată.' : undefined}
            onChange={(event) => setDraft('note', event.target.value)}
            onBlur={commitNote}
            aria-invalid={Boolean(errors.note)}
            aria-describedby={errors.note ? 'note-error' : undefined}
          />
          {errorText('note')}
        </div>
      </CardContent>
    </Card>
  )
}
