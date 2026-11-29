'use client'

/**
 * Formularul unei mărci: nume, adresa pe site, site-ul lor, descrierea, dacă apare pe prima pagină,
 * ordinea și sigla (după ce există). Sigla și formularul împart versiunea mărcii.
 */
import { brandFormSchema, emptyBrandForm, type BrandFormValues } from '@mateka/core/forms/brands'
import { slugify } from '@mateka/core/search'
import type { ServiceError } from '@mateka/core/services/context'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useForm, useWatch, type FieldPath } from 'react-hook-form'
import { toast } from 'sonner'

import { useUnsavedChangesGuard } from '@/components/editor'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { createBrandAction, deleteBrandAction, removeBrandLogoAction, updateBrandAction } from '../actions'
import { DeleteButton } from '../delete-button'
import { ImageField } from '../image-field'

type Props =
  | { mode: 'create' }
  | {
      mode: 'edit'
      brand: { id: number; version: number; name: string; logoFileId: number | null; deleteBlocked: string | null }
      initial: BrandFormValues
      canUpdate: boolean
      canDelete: boolean
    }

const FIELD_NAMES = Object.keys(emptyBrandForm) as (keyof BrandFormValues)[]

export const BrandForm = (props: Props) => {
  const router = useRouter()
  const editing = props.mode === 'edit'
  const readOnly = editing && !props.canUpdate
  const [version, setVersion] = useState(editing ? props.brand.version : 0)
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [slugTouched, setSlugTouched] = useState(editing)

  // Valorile de pe server stau în HTML de la început (pagina nu apare goală până se încarcă scriptul).
  const initial = editing ? props.initial : emptyBrandForm

  const form = useForm<BrandFormValues>({
    resolver: zodResolver(brandFormSchema),
    defaultValues: initial,
  })
  const { errors, isSubmitting, isDirty } = form.formState
  useUnsavedChangesGuard(isDirty && !isSubmitting)
  const name = useWatch({ control: form.control, name: 'name' })

  useEffect(() => {
    if (!slugTouched) form.setValue('slug', slugify(name ?? ''), { shouldDirty: true })
  }, [name, slugTouched, form])

  const showError = ({ code, message, fields }: ServiceError) => {
    if (code === 'conflict' && !fields) {
      setConflict(message)
      return
    }
    const known = Object.entries(fields ?? {}).filter(([field]) => FIELD_NAMES.includes(field as keyof BrandFormValues))
    known.forEach(([field, fieldMessage], index) =>
      form.setError(field as FieldPath<BrandFormValues>, { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const submit = form.handleSubmit(async (values) => {
    setFormError(null)
    setConflict(null)
    if (editing) {
      const result = await updateBrandAction({ ...values, id: props.brand.id, version })
      if (!result.ok) return showError(result.error)
      setVersion(result.data.version)
      form.reset(values)
      toast.success('Am salvat marca.')
      router.refresh()
      return
    }
    const result = await createBrandAction(values)
    if (!result.ok) return showError(result.error)
    toast.success(`Am adăugat marca „${values.name}”. Acum îi poți pune sigla.`)
    router.push(`/categorii/marci/${result.data.id}`)
  })

  const field = (key: 'name' | 'slug' | 'website' | 'sortOrder', label: string, hint?: string, optional?: boolean) => (
    <Field id={key} label={label} hint={hint} error={errors[key]?.message} optional={optional}>
      <Input
        id={key}
        readOnly={readOnly}
        autoComplete="off"
        inputMode={key === 'website' ? 'url' : key === 'sortOrder' ? 'numeric' : undefined}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={describedBy(key, { hint, error: errors[key] })}
        {...form.register(key, key === 'slug' ? { onChange: () => setSlugTouched(true) } : undefined)}
        defaultValue={initial[key]}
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
          {field('name', 'Numele mărcii')}
          {field('slug', 'Adresa pe site', editing ? undefined : 'Se face singură din nume.')}
          {field('website', 'Site-ul lor', 'De exemplu www.exemplu.ro', true)}
          <Field id="description" label="Descrierea scurtă" optional error={errors.description?.message}>
            <Textarea
              id="description"
              rows={3}
              readOnly={readOnly}
              aria-invalid={Boolean(errors.description)}
              aria-describedby={describedBy('description', { error: errors.description })}
              {...form.register('description')}
              defaultValue={initial.description}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="flex min-h-12 cursor-pointer items-center gap-3 self-end rounded-lg px-1 text-base has-focus-visible:ring-3 has-focus-visible:ring-ring/30">
              <input type="checkbox" disabled={readOnly} className="size-5 accent-ink" {...form.register('showOnHome')} defaultChecked={initial.showOnHome} />
              Apare pe prima pagină a site-ului
            </label>
            {field('sortOrder', 'Ordinea', 'Numerele mici apar primele.')}
          </div>
          {editing ? (
            <ImageField
              label="Sigla"
              hint="Apare pe prima pagină și la produsele mărcii."
              target="marca"
              id={props.brand.id}
              version={version}
              onVersion={setVersion}
              fileId={props.brand.logoFileId}
              alt={props.brand.name}
              canUpdate={props.canUpdate}
              remove={removeBrandLogoAction}
            />
          ) : (
            <p className="text-[15px] text-muted-foreground">Sigla o pui după ce adaugi marca.</p>
          )}
        </CardContent>
        <CardFooter className="justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              disabled={readOnly || isSubmitting}
              aria-describedby={readOnly ? 'save-disabled-reason' : undefined}
            >
              {isSubmitting ? 'Salvez…' : editing ? 'Salvează' : 'Adaugă marca'}
            </Button>
            <Button asChild variant="outline">
              <Link href="/categorii/marci">{editing && !isDirty ? 'Înapoi la mărci' : 'Renunță'}</Link>
            </Button>
          </div>
          {editing ? (
            <DeleteButton
              label="Șterge marca"
              question={`Ștergi marca „${props.brand.name}”?`}
              consequence="Nu o folosește niciun produs."
              blocked={
                !props.canDelete ? 'Nu poți șterge: îți lipsește dreptul „Șterge” la Categorii și mărci.' : props.brand.deleteBlocked
              }
              done={`Am șters marca „${props.brand.name}”.`}
              backTo="/categorii/marci"
              remove={() => deleteBrandAction({ id: props.brand.id, version })}
            />
          ) : null}
        </CardFooter>
        {readOnly ? (
          <p id="save-disabled-reason" className="px-5 pb-4 text-[15px] text-muted-foreground sm:px-7">
            Nu poți salva: ai doar dreptul să vezi. Cere-i unui administrator dreptul „Modifică” la Categorii și mărci.
          </p>
        ) : null}
      </Card>
    </form>
  )
}
