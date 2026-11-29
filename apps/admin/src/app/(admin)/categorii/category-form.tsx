'use client'

/**
 * Formularul unei categorii (adăugare și schimbare): nume, adresa pe site, categoria de deasupra,
 * ordinea, descrierea, poza (după ce există) și cum apare în Google. Verifică în browser cu același
 * schema zod ca serviciul. Poza și formularul împart versiunea categoriei.
 */
import { categoryFormSchema, emptyCategoryForm, type CategoryFormValues } from '@mateka/core/forms/categories'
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
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { Select } from '../produse/controls'
import {
  createCategoryAction,
  deleteCategoryAction,
  removeCategoryImageAction,
  updateCategoryAction,
} from './actions'
import { DeleteButton } from './delete-button'
import { ImageField } from './image-field'

type ParentOption = { id: number; title: string }

type Props =
  | { mode: 'create'; parents: ParentOption[] }
  | {
      mode: 'edit'
      parents: ParentOption[]
      category: {
        id: number
        version: number
        title: string
        imageFileId: number | null
        imageAlt: string | null
        childCount: number
        /** De ce nu se poate șterge (sau null). */
        deleteBlocked: string | null
        /** Adresa de acum pe site, de exemplu /catalog/cherestea/dulap. */
        path: string
        /** De ce adresa nu se poate schimba (categoria pe care o caută site-ul), sau null. */
        slugLocked: string | null
      }
      initial: CategoryFormValues
      canUpdate: boolean
      canDelete: boolean
    }

const FIELD_NAMES = Object.keys(emptyCategoryForm) as (keyof CategoryFormValues)[]

export const CategoryForm = (props: Props) => {
  const router = useRouter()
  const editing = props.mode === 'edit'
  const readOnly = editing && !props.canUpdate
  const [version, setVersion] = useState(editing ? props.category.version : 0)
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [slugTouched, setSlugTouched] = useState(editing)
  // O adresă nouă rupe linkurile vechi spre categorie: întâi întrebăm.
  const [pendingSlugChange, setPendingSlugChange] = useState<CategoryFormValues | null>(null)
  const [saving, setSaving] = useState(false)
  const initial = editing ? props.initial : emptyCategoryForm
  const slugLocked = editing ? props.category.slugLocked : null

  const form = useForm<CategoryFormValues>({
    resolver: zodResolver(categoryFormSchema),
    defaultValues: initial,
  })
  const { errors, isSubmitting, isDirty } = form.formState
  const busy = isSubmitting || saving
  const title = useWatch({ control: form.control, name: 'title' })
  useUnsavedChangesGuard(isDirty && !busy)

  /** Valoarea de pe server stă în HTML de la început (pagina nu apare goală până se încarcă scriptul). */
  const field = (name: keyof CategoryFormValues, options?: Parameters<typeof form.register>[1]) => ({
    ...form.register(name, options),
    defaultValue: initial[name],
  })

  useEffect(() => {
    if (!slugTouched) form.setValue('slug', slugify(title ?? ''), { shouldDirty: true })
  }, [title, slugTouched, form])

  const showError = ({ code, message, fields }: ServiceError) => {
    if (code === 'conflict' && !fields) {
      setConflict(message)
      return
    }
    const known = Object.entries(fields ?? {}).filter(([name]) => FIELD_NAMES.includes(name as keyof CategoryFormValues))
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as FieldPath<CategoryFormValues>, { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const save = async (values: CategoryFormValues) => {
    setFormError(null)
    setConflict(null)
    if (editing) {
      const result = await updateCategoryAction({ ...values, id: props.category.id, version })
      if (!result.ok) return showError(result.error)
      setVersion(result.data.version)
      form.reset(values)
      toast.success('Am salvat categoria.')
      router.refresh()
      return
    }
    const result = await createCategoryAction(values)
    if (!result.ok) return showError(result.error)
    toast.success(`Am adăugat categoria „${values.title}”. Acum îi poți pune poză.`)
    router.push(`/categorii/${result.data.id}`)
  }

  const submit = form.handleSubmit(async (values) => {
    if (editing && slugify(values.slug || values.title) !== props.initial.slug) {
      setPendingSlugChange(values)
      return
    }
    await save(values)
  })

  const confirmSlugChange = async () => {
    if (!pendingSlugChange) return
    setSaving(true)
    await save(pendingSlugChange)
    setSaving(false)
    setPendingSlugChange(null)
  }

  const text = (name: 'title' | 'metaTitle', label: string, optional?: boolean) => (
    <Field id={name} label={label} error={errors[name]?.message} optional={optional}>
      <Input
        id={name}
        readOnly={readOnly}
        autoComplete="off"
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { error: errors[name] })}
        {...field(name)}
      />
    </Field>
  )

  const hasChildren = editing && props.category.childCount > 0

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
          {text('title', 'Numele categoriei')}
          <Field
            id="slug"
            label="Adresa pe site"
            hint={
              editing && slugLocked
                ? `${props.category.path}. Nu se schimbă: ${slugLocked}`
                : editing
                  ? `Acum: ${props.category.path}. Dacă o schimbi, linkurile vechi spre categoria asta nu mai merg.`
                  : 'Se face singură din nume.'
            }
            error={errors.slug?.message}
          >
            <Input
              id="slug"
              readOnly={readOnly || Boolean(slugLocked)}
              autoComplete="off"
              spellCheck={false}
              aria-invalid={Boolean(errors.slug)}
              aria-describedby={describedBy('slug', { hint: true, error: errors.slug })}
              {...field('slug', { onChange: () => setSlugTouched(true) })}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              id="parentId"
              label="Categoria de deasupra"
              hint={
                hasChildren
                  ? 'Are subcategorii, deci rămâne categorie principală (site-ul are doar două niveluri).'
                  : 'Goală = categorie principală.'
              }
              error={errors.parentId?.message}
            >
              <Select
                id="parentId"
                disabled={readOnly || hasChildren}
                aria-invalid={Boolean(errors.parentId)}
                aria-describedby={describedBy('parentId', { hint: true, error: errors.parentId })}
                {...field('parentId')}
              >
                <option value="">Niciuna: e categorie principală</option>
                {props.parents.map((parent) => (
                  <option key={parent.id} value={String(parent.id)}>
                    {parent.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field id="sortOrder" label="Ordinea" hint="Numerele mici apar primele." error={errors.sortOrder?.message}>
              <Input
                id="sortOrder"
                readOnly={readOnly}
                inputMode="numeric"
                autoComplete="off"
                aria-invalid={Boolean(errors.sortOrder)}
                aria-describedby={describedBy('sortOrder', { hint: true, error: errors.sortOrder })}
                {...field('sortOrder')}
              />
            </Field>
          </div>
          <Field
            id="description"
            label="Descrierea scurtă"
            optional
            hint="Apare în catalog, sub numele categoriei."
            error={errors.description?.message}
          >
            <Textarea
              id="description"
              rows={3}
              readOnly={readOnly}
              aria-invalid={Boolean(errors.description)}
              aria-describedby={describedBy('description', { hint: true, error: errors.description })}
              {...field('description')}
            />
          </Field>

          {editing ? (
            <ImageField
              label="Poza categoriei"
              hint="Apare în catalog, pe cardul categoriei."
              target="categorie"
              id={props.category.id}
              version={version}
              onVersion={setVersion}
              fileId={props.category.imageFileId}
              alt={props.category.imageAlt ?? props.category.title}
              canUpdate={props.canUpdate}
              remove={removeCategoryImageAction}
            />
          ) : (
            <p className="text-[15px] text-muted-foreground">Poza o pui după ce adaugi categoria.</p>
          )}

          <fieldset className="flex flex-col gap-5 border-t border-line pt-5">
            <legend className="sr-only">Cum apare în Google</legend>
            <p className="text-base font-semibold" aria-hidden>
              Cum apare în Google <span className="font-normal text-muted-foreground">(gol = numele și descrierea)</span>
            </p>
            {text('metaTitle', 'Titlul din Google', true)}
            <Field id="metaDescription" label="Descrierea din Google" optional error={errors.metaDescription?.message}>
              <Textarea
                id="metaDescription"
                rows={2}
                readOnly={readOnly}
                aria-invalid={Boolean(errors.metaDescription)}
                aria-describedby={describedBy('metaDescription', { error: errors.metaDescription })}
                {...field('metaDescription')}
              />
            </Field>
          </fieldset>
        </CardContent>

        <CardFooter className="justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              disabled={readOnly || busy}
              aria-describedby={readOnly ? 'save-disabled-reason' : undefined}
            >
              {busy ? 'Salvez…' : editing ? 'Salvează' : 'Adaugă categoria'}
            </Button>
            <Button asChild variant="outline">
              <Link href="/categorii">{editing && !isDirty ? 'Înapoi la categorii' : 'Renunță'}</Link>
            </Button>
          </div>
          {editing ? (
            <DeleteButton
              label="Șterge categoria"
              question={`Ștergi categoria „${props.category.title}”?`}
              consequence="E goală: nu are produse și nici subcategorii."
              blocked={
                !props.canDelete
                  ? 'Nu poți șterge: îți lipsește dreptul „Șterge” la Categorii și mărci.'
                  : slugLocked
                    ? `Nu se poate șterge. ${slugLocked}`
                    : props.category.deleteBlocked
              }
              done={`Am șters categoria „${props.category.title}”.`}
              backTo="/categorii"
              remove={() => deleteCategoryAction({ id: props.category.id, version })}
            />
          ) : null}
        </CardFooter>
        {readOnly ? (
          <p id="save-disabled-reason" className="px-5 pb-4 text-[15px] text-muted-foreground sm:px-7">
            Nu poți salva: ai doar dreptul să vezi. Cere-i unui administrator dreptul „Modifică” la Categorii și mărci.
          </p>
        ) : null}
      </Card>

      <AlertDialog open={pendingSlugChange !== null} onOpenChange={(open) => (open ? null : setPendingSlugChange(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Schimbi adresa categoriei?</AlertDialogTitle>
            <AlertDialogDescription>
              Adresa veche {editing ? props.category.path : ''} nu va mai merge: linkurile spre ea (din Google, de pe alte
              site-uri) vor da „pagina nu există”.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Renunță</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={(event) => {
                event.preventDefault()
                void confirmSlugChange()
              }}
            >
              {saving ? 'Salvez…' : 'Da, schimbă adresa'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
