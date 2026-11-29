'use client'

/**
 * Formularul unui furnizor (adăugare și schimbare). Verifică în browser cu același schema zod ca
 * serviciul; răspunsul serviciului (câmpuri greșite, „altcineva a schimbat”, fără drept) apare lângă
 * câmpuri sau deasupra formularului.
 */
import {
  IMPORT_SOURCE_LABELS,
  SUPPLIER_IMPORT_SOURCES,
  emptySupplierForm,
  supplierFormSchema,
  type SupplierFormValues,
} from '@mateka/core/forms/suppliers'
import type { ServiceError } from '@mateka/core/services/context'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { createSupplierAction, updateSupplierAction } from './actions'
import { DeleteSupplierButton } from './delete-supplier-button'

type SupplierFormProps =
  | { mode: 'create' }
  | {
      mode: 'edit'
      supplierId: number
      version: number
      initial: SupplierFormValues
      productCount: number
      canUpdate: boolean
      canDelete: boolean
    }

const FIELD_NAMES = Object.keys(emptySupplierForm) as (keyof SupplierFormValues)[]

export const SupplierForm = (props: SupplierFormProps) => {
  const router = useRouter()
  const editing = props.mode === 'edit'
  const readOnly = editing && !props.canUpdate
  const [version, setVersion] = useState(editing ? props.version : 0)
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)

  const form = useForm<SupplierFormValues>({
    resolver: zodResolver(supplierFormSchema),
    defaultValues: editing ? props.initial : emptySupplierForm,
  })
  const { errors, isSubmitting, isDirty } = form.formState

  const showError = ({ code, message, fields }: ServiceError) => {
    // Conflict fără câmpuri = altcineva a salvat între timp (se reîncarcă pagina); cu câmpuri (de
    // exemplu numele e deja luat) = mesajul stă lângă câmp, ca la orice greșeală din formular.
    if (code === 'conflict' && !fields) {
      setConflict(message)
      return
    }
    const known = Object.entries(fields ?? {}).filter(([name]) => FIELD_NAMES.includes(name as keyof SupplierFormValues))
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as keyof SupplierFormValues, { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const submit = form.handleSubmit(async (values) => {
    setFormError(null)
    setConflict(null)

    if (editing) {
      const result = await updateSupplierAction({ ...values, id: props.supplierId, version })
      if (!result.ok) return showError(result.error)
      setVersion(result.data.version)
      form.reset(values)
      toast.success('Am salvat furnizorul.')
      router.refresh()
      return
    }

    const result = await createSupplierAction(values)
    if (!result.ok) return showError(result.error)
    toast.success(`Am adăugat furnizorul „${values.name}”.`)
    router.push('/furnizori')
  })

  const textField = (name: 'name' | 'website', label: string, hint?: string, optional?: boolean) => (
    <Field id={name} label={label} hint={hint} error={errors[name]?.message} optional={optional}>
      <Input
        id={name}
        readOnly={readOnly}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { hint, error: errors[name] })}
        autoComplete="off"
        inputMode={name === 'website' ? 'url' : undefined}
        {...form.register(name)}
      />
    </Field>
  )

  const areaField = (name: 'contact' | 'notes', label: string, hint: string) => (
    <Field id={name} label={label} hint={hint} error={errors[name]?.message} optional>
      <Textarea
        id={name}
        readOnly={readOnly}
        rows={name === 'contact' ? 3 : 4}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { hint, error: errors[name] })}
        {...form.register(name)}
      />
    </Field>
  )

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
          {textField('name', 'Numele furnizorului')}
          {textField('website', 'Site-ul lor', 'De exemplu www.exemplu.ro', true)}

          <fieldset className="flex flex-col gap-3" aria-describedby={errors.importSource ? 'importSource-error' : undefined}>
            <legend className="mb-1 text-base font-semibold">De unde vin produsele lor</legend>
            <div className="grid gap-3 sm:grid-cols-2">
              {SUPPLIER_IMPORT_SOURCES.map((source) => (
                <label
                  key={source}
                  className={cn(
                    'flex min-h-[72px] cursor-pointer items-start gap-3 rounded-xl border border-input bg-white p-4 has-checked:border-2 has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:ring-3 has-focus-visible:ring-ring/30',
                    readOnly && 'cursor-default',
                  )}
                >
                  <input
                    type="radio"
                    value={source}
                    disabled={readOnly}
                    className="mt-1 size-5 accent-primary"
                    {...form.register('importSource')}
                  />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-semibold">{IMPORT_SOURCE_LABELS[source].label}</span>
                    <span className="text-[15px] text-text-2">{IMPORT_SOURCE_LABELS[source].hint}</span>
                  </span>
                </label>
              ))}
            </div>
            {errors.importSource ? (
              <p id="importSource-error" className="text-[15px] font-medium text-destructive">
                {errors.importSource.message}
              </p>
            ) : null}
          </fieldset>

          {areaField('contact', 'Contact', 'Persoana de contact, telefonul, emailul.')}
          {areaField('notes', 'Note', 'Orice e bine de știut: termene, condiții, cu cine vorbim.')}
        </CardContent>

        <CardFooter className="justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              disabled={readOnly || isSubmitting}
              aria-describedby={readOnly ? 'save-disabled-reason' : undefined}
            >
              {isSubmitting ? 'Salvez…' : editing ? 'Salvează' : 'Adaugă furnizorul'}
            </Button>
            <Button asChild variant="outline">
              <Link href="/furnizori">{editing && !isDirty ? 'Înapoi la listă' : 'Renunță'}</Link>
            </Button>
          </div>
          {editing ? (
            <DeleteSupplierButton
              supplierId={props.supplierId}
              name={props.initial.name}
              version={version}
              productCount={props.productCount}
              canDelete={props.canDelete}
            />
          ) : null}
        </CardFooter>
        {readOnly ? (
          <p id="save-disabled-reason" className="px-5 pb-4 text-[15px] text-muted-foreground sm:px-7">
            Nu poți salva: ai doar dreptul să vezi furnizorii. Cere-i unui administrator dreptul „Modifică” la Furnizori.
          </p>
        ) : null}
      </Card>
    </form>
  )
}
