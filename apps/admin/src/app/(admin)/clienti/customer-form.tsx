'use client'

/**
 * Formularul unui client (adăugare și schimbare a datelor de contact). Verifică în browser cu același
 * schema zod ca serviciul; răspunsul serviciului (câmpuri greșite, „altcineva a schimbat”, fără drept)
 * apare lângă câmpuri sau deasupra formularului. Telefoanele și emailurile sunt rânduri: dublurile
 * (același număr scris altfel) le scoate serviciul la salvare.
 */
import {
  CUSTOMER_KIND_LABELS,
  CUSTOMER_KINDS,
  CUSTOMER_LIMITS,
  customerFormSchema,
  emptyCustomerForm,
  type CustomerFormValues,
} from '@mateka/core/forms/customers'
import { normalizePhone } from '@mateka/core/search'
import type { ServiceError } from '@mateka/core/services/context'
import type { PhoneOwner } from '@mateka/core/services/customers'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, Plus, RefreshCw, X } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { useFieldArray, useForm, useWatch, type FieldPath } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { createCustomerAction, phoneOwnersAction, updateCustomerAction } from './actions'

type CustomerFormProps =
  | { mode: 'create' }
  | {
      mode: 'edit'
      customerId: number
      version: number
      initial: CustomerFormValues
      canUpdate: boolean
      /** Butonul de ștergere, sub formular (are regulile lui). */
      footer?: ReactNode
    }

const TOP_FIELDS = Object.keys(emptyCustomerForm)

export const CustomerForm = (props: CustomerFormProps) => {
  const router = useRouter()
  const editing = props.mode === 'edit'
  const readOnly = editing && !props.canUpdate
  const [version, setVersion] = useState(editing ? props.version : 0)
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)

  const form = useForm<CustomerFormValues>({
    resolver: zodResolver(customerFormSchema),
    defaultValues: editing ? props.initial : emptyCustomerForm,
  })
  const { errors, isSubmitting, isDirty } = form.formState
  const phones = useFieldArray({ control: form.control, name: 'phones' })
  const phoneValues = useWatch({ control: form.control, name: 'phones' })
  // Semn, nu oprire: telefonul e deja la alt client (de obicei o dublură; uneori un telefon de birou).
  const [owners, setOwners] = useState<PhoneOwner[]>([])
  const checkPhoneOwners = async () => {
    const numbers = form.getValues('phones').map((row) => row.number)
    if (!numbers.some((number) => normalizePhone(number))) {
      setOwners([])
      return
    }
    try {
      const result = await phoneOwnersAction({ phones: numbers, exceptId: editing ? props.customerId : undefined })
      if (result.ok) setOwners(result.data)
    } catch {
      // Doar un semn: dacă nu se poate verifica acum, formularul merge mai departe.
    }
  }
  const ownersOf = (number: string | undefined) => {
    const key = normalizePhone(number)
    return key ? (owners.find((owner) => owner.normalized === key)?.customers ?? []) : []
  }
  const emails = useFieldArray({ control: form.control, name: 'emails' })
  const backHref = editing ? `/clienti/${props.customerId}` : '/clienti'

  const showError = ({ code, message, fields }: ServiceError) => {
    if (code === 'conflict' && !fields) {
      setConflict(message)
      return
    }
    // Câmpurile cunoscute: „name”, „phones.0.number”, „emails.1.email”…
    const known = Object.entries(fields ?? {}).filter(([name]) => TOP_FIELDS.includes(name.split('.')[0]!))
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as FieldPath<CustomerFormValues>, { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const submit = form.handleSubmit(async (values) => {
    setFormError(null)
    setConflict(null)

    if (editing) {
      const result = await updateCustomerAction({ ...values, id: props.customerId, version })
      if (!result.ok) return showError(result.error)
      setVersion(result.data.version)
      form.reset(values)
      toast.success('Am salvat datele clientului.')
      router.push(`/clienti/${props.customerId}`)
      router.refresh()
      return
    }

    const result = await createCustomerAction(values)
    if (!result.ok) return showError(result.error)
    toast.success(`Am adăugat clientul „${values.name}”.`)
    router.push(`/clienti/${result.data.id}`)
  })

  const textField = (name: 'name' | 'company' | 'cui', label: string, hint?: string, optional?: boolean) => (
    <Field id={name} label={label} hint={hint} error={errors[name]?.message} optional={optional}>
      <Input
        id={name}
        readOnly={readOnly}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { hint, error: errors[name] })}
        autoComplete="off"
        {...form.register(name)}
      />
    </Field>
  )

  const rowError = (list: 'phones' | 'emails', index: number) =>
    list === 'phones' ? errors.phones?.[index]?.number?.message : errors.emails?.[index]?.email?.message

  /** Mesajul pe toată lista (de exemplu „Cel mult 10 telefoane.”, după o unire), sub rânduri. */
  const listError = (list: 'phones' | 'emails') => {
    const error = errors[list]
    const message = error?.root?.message ?? error?.message
    return message ? (
      <p role="alert" className="text-[15px] font-medium text-destructive">
        {message}
      </p>
    ) : null
  }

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
        <CardContent className="flex flex-col gap-6">
          {textField('name', 'Numele clientului', 'Cum îi spunem: „Ion Marin”, „Firma Lemn Tulcea”.')}

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-base font-semibold">Ce fel de client e</legend>
            <div className="grid gap-3 sm:grid-cols-3">
              {CUSTOMER_KINDS.map((kind) => (
                <label
                  key={kind}
                  className={cn(
                    'flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-input bg-white px-4 py-3 has-checked:border-2 has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:ring-3 has-focus-visible:ring-ring/30',
                    readOnly && 'cursor-default',
                  )}
                >
                  <input type="radio" value={kind} disabled={readOnly} className="size-5 accent-primary" {...form.register('kind')} />
                  <span className="font-semibold">{CUSTOMER_KIND_LABELS[kind]}</span>
                </label>
              ))}
            </div>
            {errors.kind ? <p className="text-[15px] font-medium text-destructive">{errors.kind.message}</p> : null}
          </fieldset>

          <div className="grid gap-6 sm:grid-cols-[2fr_1fr]">
            {textField('company', 'Firma', undefined, true)}
            {textField('cui', 'CUI', undefined, true)}
          </div>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-base font-semibold">Telefoane</legend>
            <p className="-mt-1 text-[15px] text-muted-foreground">
              După telefon recunoaștem clientul la o cerere nouă. Primul e cel care apare în listă.
            </p>
            {phones.fields.map((field, index) => {
              const id = `phones-${index}`
              const error = rowError('phones', index)
              return (
                <div key={field.id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Input
                      id={id}
                      aria-label={`Telefonul ${index + 1}`}
                      readOnly={readOnly}
                      inputMode="tel"
                      autoComplete="off"
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? `${id}-error` : undefined}
                      {...form.register(`phones.${index}.number`, { onBlur: () => void checkPhoneOwners() })}
                    />
                    {!readOnly ? (
                      <Button type="button" variant="ghost" size="icon" aria-label={`Scoate telefonul ${index + 1}`} onClick={() => phones.remove(index)}>
                        <X aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                  {error ? (
                    <p id={`${id}-error`} className="text-[15px] font-medium text-destructive">
                      {error}
                    </p>
                  ) : null}
                  {ownersOf(phoneValues?.[index]?.number).length > 0 ? (
                    <p className="text-[15px] text-text-2">
                      Telefonul e deja la{' '}
                      {ownersOf(phoneValues?.[index]?.number).map((owner, ownerIndex) => (
                        <span key={owner.id}>
                          {ownerIndex > 0 ? ', ' : ''}clientul{' '}
                          <Link
                            href={`/clienti/${owner.id}`}
                            target="_blank"
                            className="font-semibold text-primary-hover underline-offset-4 hover:underline"
                          >
                            {owner.name}
                          </Link>
                        </span>
                      ))}
                      . Poți salva oricum; dacă e același om, unește-i din pagina clientului.
                    </p>
                  ) : null}
                </div>
              )
            })}
            {listError('phones')}
            {!readOnly && phones.fields.length < CUSTOMER_LIMITS.phones ? (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => phones.append({ number: '' })}>
                <Plus aria-hidden />
                Adaugă un telefon
              </Button>
            ) : null}
          </fieldset>

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-base font-semibold">Emailuri</legend>
            {emails.fields.map((field, index) => {
              const id = `emails-${index}`
              const error = rowError('emails', index)
              return (
                <div key={field.id} className="flex flex-col gap-1">
                  <div className="flex items-center gap-2">
                    <Input
                      id={id}
                      type="email"
                      aria-label={`Emailul ${index + 1}`}
                      readOnly={readOnly}
                      inputMode="email"
                      autoComplete="off"
                      aria-invalid={Boolean(error)}
                      aria-describedby={error ? `${id}-error` : undefined}
                      {...form.register(`emails.${index}.email`)}
                    />
                    {!readOnly ? (
                      <Button type="button" variant="ghost" size="icon" aria-label={`Scoate emailul ${index + 1}`} onClick={() => emails.remove(index)}>
                        <X aria-hidden />
                      </Button>
                    ) : null}
                  </div>
                  {error ? (
                    <p id={`${id}-error`} className="text-[15px] font-medium text-destructive">
                      {error}
                    </p>
                  ) : null}
                </div>
              )
            })}
            {listError('emails')}
            {!readOnly && emails.fields.length < CUSTOMER_LIMITS.emails ? (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => emails.append({ email: '' })}>
                <Plus aria-hidden />
                Adaugă un email
              </Button>
            ) : null}
          </fieldset>

          <Field id="address" label="Adresa" hint="Unde livrăm de obicei." error={errors.address?.message} optional>
            <Textarea
              id="address"
              rows={2}
              readOnly={readOnly}
              aria-invalid={Boolean(errors.address)}
              aria-describedby={describedBy('address', { hint: true, error: errors.address })}
              {...form.register('address')}
            />
          </Field>

          <Field
            id="tags"
            label="Etichete"
            hint="Ce vrei să știi dintr-o privire, despărțite prin virgulă: client fidel, livrare doar dimineața."
            error={errors.tags?.message}
            optional
          >
            <Input
              id="tags"
              readOnly={readOnly}
              autoComplete="off"
              aria-invalid={Boolean(errors.tags)}
              aria-describedby={describedBy('tags', { hint: true, error: errors.tags })}
              {...form.register('tags')}
            />
          </Field>
        </CardContent>

        <CardFooter className="justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={readOnly || isSubmitting} aria-describedby={readOnly ? 'save-disabled-reason' : undefined}>
              {isSubmitting ? 'Salvez…' : editing ? 'Salvează' : 'Adaugă clientul'}
            </Button>
            <Button asChild variant="outline">
              <Link href={backHref}>{editing && !isDirty ? 'Înapoi la client' : 'Renunță'}</Link>
            </Button>
          </div>
          {editing ? props.footer : null}
        </CardFooter>
        {readOnly ? (
          <p id="save-disabled-reason" className="px-5 pb-4 text-[15px] text-muted-foreground sm:px-7">
            Nu poți salva: ai doar dreptul să vezi clienții. Cere-i unui administrator dreptul „Modifică” la Clienți.
          </p>
        ) : null}
      </Card>
    </form>
  )
}
