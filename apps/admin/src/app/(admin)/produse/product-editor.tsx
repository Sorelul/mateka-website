'use client'

/**
 * Pagina unui produs (nou sau existent), după ecranul aprobat: pozele, „Despre produs” (nume, adresă,
 * categorie, marcă, descriere), dimensiunile la cherestea, prețul, „Îl aveți?”, furnizorul, Google,
 * istoricul și bara de salvare de jos („Ai schimbat prețul. Pe site apare după ce salvezi.”), care
 * apare doar după o schimbare.
 *
 * - O singură versiune pentru toată pagina: pozele, adresele vechi și scoaterea din vânzare o cresc și
 *   o dau înapoi aici, ca „Salvează” să nu dea „altcineva a schimbat” după propriile poze.
 * - Valorile vin de pe server și stau direct în câmpuri (`defaultValue`), ca pagina să nu apară goală
 *   până se încarcă scriptul; react-hook-form le preia de acolo.
 * - Formularul verifică în browser cu același schema zod ca serviciul.
 */
import {
  AVAILABILITY_LABELS,
  changedFieldsSentence,
  formatLength,
  LOCKABLE_FIELD_LABELS,
  LOCKABLE_FIELDS,
  LUMBER_TYPE_LABELS,
  LUMBER_TYPES,
  parseDecimal,
  pieceVolumeM3,
  PRICE_UNIT_LABELS,
  PRICE_UNITS,
  PRODUCT_FORM_FIELDS,
  PRODUCT_KIND_LABELS,
  PRODUCT_KINDS,
  PRODUCT_LIMITS,
  productFormSchema,
  type ProductFormValues,
} from '@mateka/core/forms/products'
import { formatNumber, formatVolume } from '@mateka/core/format'
import { slugify } from '@mateka/core/search'
import type { ServiceError } from '@mateka/core/services/context'
import type { ProductFormOptions, ProductImage } from '@mateka/core/services/products'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, ExternalLink, Plus, RefreshCw, Wand2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Controller, useFieldArray, useForm, useWatch, type FieldPath } from 'react-hook-form'
import { toast } from 'sonner'

import { DescriptionEditor, useUnsavedChangesGuard } from '@/components/editor'
import { PageHeader } from '@/components/shell/page-header'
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
import { Card, CardContent } from '@/components/ui/card'
import { describedBy, Field, fieldIds } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { createProductAction, removeSlugRedirectAction, updateProductAction } from './actions'
import { ChoiceCard, DisabledReason, FieldError, Select, Switch } from './controls'
import { LengthsField } from './lengths-field'
import { ProductDangerZone } from './product-danger-zone'
import { ProductPhotos } from './product-photos'

export type EditedProduct = {
  id: number
  version: number
  title: string
  slug: string
  /** Starea salvată (nu cea din formular): „Vezi pe site” apare doar la un produs deja publicat. */
  published: boolean
  archived: boolean
  categoryLabel: string | null
  requestCount: number
  images: ProductImage[]
  redirects: string[]
}

type Props = {
  mode: 'create' | 'edit'
  product?: EditedProduct
  initial: ProductFormValues
  options: ProductFormOptions
  /** La adăugare: „Adaugă”; la schimbare: „Modifică”. */
  canSave: boolean
  canDelete: boolean
  siteOrigin: string
  history?: ReactNode
}

type TextName = 'title' | 'priceNote' | 'species' | 'supplierCode' | 'sku' | 'metaTitle'

const sectionTitle = 'text-[22px] font-bold'

/** „dimensiunile (5 × 15 cm) și lungimile (3 m, 4 m)”: ce se pierde când un produs nu mai e cherestea. */
const lumberLoss = (values: ProductFormValues): string => {
  const parts: string[] = []
  const thickness = parseDecimal(values.thicknessCm)
  const width = parseDecimal(values.widthCm)
  if (thickness || width) {
    parts.push(`dimensiunile (${[thickness, width].map((n) => (n ? formatNumber(n, 2) : '?')).join(' × ')} cm)`)
  }
  if (values.lengthsM.length > 0) parts.push(`lungimile (${values.lengthsM.map(formatLength).join(', ')})`)
  return parts.join(' și ')
}

export const ProductEditor = ({ mode, product, initial, options, canSave, canDelete, siteOrigin, history }: Props) => {
  const router = useRouter()
  const editing = mode === 'edit' && product !== undefined
  const readOnly = !canSave
  const [version, setVersion] = useState(product?.version ?? 0)
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  // La un produs nou, adresa urmează numele până o schimbă omul.
  const [slugTouched, setSlugTouched] = useState(editing)
  // Pozele care se încarcă acum (galeria și grila de sub descriere): cât timp merg, „Salvează” așteaptă.
  const [uploading, setUploading] = useState<Record<string, boolean>>({})
  const photosBusy = Object.values(uploading).some(Boolean)
  // Întrebările de dinainte de salvare: din cherestea în produs obișnuit, scoaterea unei adrese vechi.
  const [pendingKindChange, setPendingKindChange] = useState<ProductFormValues | null>(null)
  const [redirectToRemove, setRedirectToRemove] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const form = useForm<ProductFormValues>({
    resolver: zodResolver(productFormSchema),
    defaultValues: initial,
  })
  const { errors, isSubmitting, isDirty, dirtyFields } = form.formState
  const busy = isSubmitting || saving
  const specs = useFieldArray({ control: form.control, name: 'specs' })
  const [kind, saleMode, availability, published, title, thicknessCm, widthCm, lengthsM] = useWatch({
    control: form.control,
    name: ['kind', 'saleMode', 'availability', 'published', 'title', 'thicknessCm', 'widthCm', 'lengthsM'],
  })

  const { confirmLeave } = useUnsavedChangesGuard(isDirty && !busy)

  // După salvare, pagina se reîncarcă de pe server: dacă omul n-a mai schimbat nimic între timp,
  // formularul ia valorile salvate (adresa făcută din nume, prețul scris frumos, lungimile în ordine).
  // Doar când se schimbă valorile de pe server, nu la încărcare (atunci sunt deja `defaultValues`).
  const initialKey = JSON.stringify(initial)
  const shownInitial = useRef(initialKey)
  useEffect(() => {
    if (shownInitial.current === initialKey) return
    shownInitial.current = initialKey
    if (!form.formState.isDirty) form.reset(initial)
  }, [initialKey, initial, form])

  useEffect(() => {
    if (!slugTouched) form.setValue('slug', slugify(title ?? ''), { shouldDirty: true })
  }, [title, slugTouched, form])

  // Produs nou: unitatea urmează felul (bucată / m³) până o alege omul.
  useEffect(() => {
    if (editing || form.getFieldState('priceUnit').isDirty) return
    form.setValue('priceUnit', kind === 'lumber' ? 'm3' : 'buc')
  }, [kind, editing, form])

  /** Props pentru un câmp text: valoarea de pe server stă în HTML de la început. */
  const textProps = <N extends Exclude<FieldPath<ProductFormValues>, 'specs' | 'lengthsM' | 'lockedFields' | 'published'>>(
    name: N,
  ) => ({ ...form.register(name), defaultValue: String(initial[name as keyof ProductFormValues] ?? '') })

  /** Props pentru o bulină (radio). */
  const radioProps = (name: 'kind' | 'saleMode' | 'availability', value: string) => ({
    ...form.register(name),
    value,
    defaultChecked: initial[name] === value,
  })

  const showError = ({ code, message, fields }: ServiceError) => {
    if (code === 'conflict' && !fields) {
      setConflict(message)
      return
    }
    const known = Object.entries(fields ?? {}).filter(([name]) =>
      PRODUCT_FORM_FIELDS.includes(name.split('.')[0] as keyof ProductFormValues),
    )
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as FieldPath<ProductFormValues>, { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const save = async (values: ProductFormValues) => {
    setFormError(null)
    setConflict(null)
    if (editing) {
      const result = await updateProductAction({ ...values, id: product.id, version })
      if (!result.ok) return showError(result.error)
      setVersion(result.data.version)
      form.reset({ ...values, slug: result.data.slug })
      toast.success(result.data.version === version ? 'Nu era nimic de salvat.' : 'Am salvat produsul.')
      router.refresh()
      return
    }
    const result = await createProductAction(values)
    if (!result.ok) return showError(result.error)
    form.reset(values)
    toast.success(`Am adăugat produsul „${values.title}”. Acum poți pune poze.`)
    router.push(`/produse/${result.data.id}`)
  }

  const submit = form.handleSubmit(
    async (values) => {
      // Din cherestea în produs obișnuit: dimensiunile și lungimile se șterg la salvare, deci întâi întrebăm.
      if (editing && initial.kind === 'lumber' && values.kind === 'product' && lumberLoss(initial)) {
        setPendingKindChange(values)
        return
      }
      await save(values)
    },
    () => setFormError('Verifică ce e marcat cu roșu și încearcă din nou.'),
  )

  const confirmKindChange = async () => {
    if (!pendingKindChange) return
    setSaving(true)
    await save(pendingKindChange)
    setSaving(false)
    setPendingKindChange(null)
  }

  const removeRedirect = async (oldSlug: string) => {
    if (!product) return
    setSaving(true)
    const result = await removeSlugRedirectAction({ id: product.id, version, oldSlug })
    setSaving(false)
    setRedirectToRemove(null)
    if (!result.ok) return toast.error(result.error.message)
    setVersion(result.data.version)
    toast.success(`Adresa veche /produs/${oldSlug} nu mai trimite aici.`)
    router.refresh()
  }

  const text = (
    name: TextName,
    label: string,
    fieldOptions: { hint?: string; optional?: boolean; className?: string; inputMode?: 'decimal' | 'numeric' } = {},
  ) => (
    <Field
      id={name}
      label={label}
      hint={fieldOptions.hint}
      error={errors[name]?.message}
      optional={fieldOptions.optional}
      className={fieldOptions.className}
    >
      <Input
        id={name}
        readOnly={readOnly}
        autoComplete="off"
        inputMode={fieldOptions.inputMode}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { hint: fieldOptions.hint, error: errors[name] })}
        {...textProps(name)}
      />
    </Field>
  )

  const decimal = (name: 'thicknessCm' | 'widthCm', label: string) => (
    <Field id={name} label={label} error={errors[name]?.message} className="w-40">
      <Input
        id={name}
        readOnly={readOnly}
        inputMode="decimal"
        autoComplete="off"
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { error: errors[name] })}
        {...textProps(name)}
      />
    </Field>
  )

  const lumber = kind === 'lumber'
  const thickness = parseDecimal(thicknessCm ?? '')
  const width = parseDecimal(widthCm ?? '')
  const sampleLength = lengthsM?.includes(4) ? 4 : lengthsM?.[0]
  const volumeHint =
    thickness && width && sampleLength
      ? `O bucată de ${formatLength(sampleLength)} are ${formatVolume(pieceVolumeM3(thickness, width, sampleLength))}.`
      : 'Din grosime, lățime și lungime se calculează m³ în cereri.'
  const archived = product?.archived ?? false
  const live = editing && product.published && !archived

  const dirtyNames = Object.keys(dirtyFields).filter((name) => name !== 'slug' || slugTouched)
  const siteEffect = live
    ? published
      ? 'Pe site apare după ce salvezi.'
      : 'Dispare de pe site după ce salvezi.'
    : published
      ? 'Apare pe site după ce salvezi.'
      : 'Se salvează doar aici: produsul nu se vede pe site.'
  const barMessage = !editing
    ? 'Produsul nou nu se vede pe site până nu îl pornești.'
    : photosBusy
      ? 'Se încarcă pozele… Salvezi după ce se termină.'
      : `${changedFieldsSentence(dirtyNames)} ${siteEffect}`
  // Bara de jos: la un produs nou mereu; la unul existent doar după o schimbare (sau cât merg pozele).
  const showBar = !readOnly && (!editing || isDirty || photosBusy)

  const switchReason = archived
    ? 'E scos din vânzare: pune-l întâi înapoi în vânzare.'
    : readOnly
      ? 'Îți lipsește dreptul „Modifică” la Produse.'
      : null

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      <PageHeader
        back={{ href: '/produse', label: 'Toate produsele' }}
        title={editing ? product.title : 'Produs nou'}
        description={
          editing
            ? [product.categoryLabel ?? 'Fără categorie', archived ? 'Scos din vânzare' : null].filter(Boolean).join(' · ')
            : 'Doar numele e obligatoriu. Pozele le pui după ce îl adaugi.'
        }
        actions={
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2.5">
                <Controller
                  control={form.control}
                  name="published"
                  render={({ field }) => (
                    <Switch
                      checked={field.value}
                      onChange={field.onChange}
                      labelId="published-label"
                      disabled={Boolean(switchReason)}
                      describedBy={
                        [switchReason ? 'published-reason' : null, errors.published ? fieldIds('published').error : null]
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                    />
                  )}
                />
                <span id="published-label" className="text-base font-semibold">
                  Se vede pe site
                </span>
              </div>
              {switchReason ? (
                <DisabledReason id="published-reason" className="text-sm">
                  {switchReason}
                </DisabledReason>
              ) : null}
              <FieldError id={fieldIds('published').error} message={errors.published?.message} />
            </div>
            {live ? (
              <a
                href={`${siteOrigin}/produs/${product.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 items-center gap-1.5 text-base font-semibold text-primary-hover underline-offset-4 hover:underline"
              >
                Vezi pe site
                <ExternalLink aria-hidden className="size-4" />
                <span className="sr-only">(se deschide în altă fereastră)</span>
              </a>
            ) : null}
          </div>
        }
      />

      {readOnly ? (
        <p className="-mt-2 text-base text-muted-foreground">
          Poți doar să vezi produsul. Ca să schimbi ceva, cere-i unui administrator dreptul „Modifică” la Produse.
        </p>
      ) : null}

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

      <div className="flex flex-wrap items-start gap-5">
        <div className="flex min-w-0 flex-[3_1_560px] flex-col gap-5">
          {editing ? (
            <ProductPhotos
              productId={product.id}
              placement="gallery"
              images={product.images}
              version={version}
              onVersion={setVersion}
              canUpdate={canSave}
              published={live}
              onBusyChange={(value) => setUploading((current) => ({ ...current, gallery: value }))}
            />
          ) : (
            <Card>
              <CardContent className="flex flex-col gap-2">
                <h2 className={sectionTitle}>Poze</h2>
                <p className="text-base text-text-2">Pozele le pui după ce adaugi produsul (rămâne ascuns până îl pornești).</p>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="flex flex-col gap-6">
              <h2 className={sectionTitle}>Despre produs</h2>
              {text('title', 'Nume')}

              <Field
                id="slug"
                label="Adresa pe site"
                hint={editing ? 'Dacă o schimbi, adresa veche trimite mai departe aici.' : 'Se face singură din nume.'}
                error={errors.slug?.message}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex min-w-0 flex-1 items-center rounded-lg border border-input bg-white focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
                    <span className="hidden shrink-0 pl-3.5 text-[15px] text-muted-foreground sm:inline" aria-hidden>
                      …/produs/
                    </span>
                    <input
                      id="slug"
                      readOnly={readOnly}
                      autoComplete="off"
                      spellCheck={false}
                      aria-invalid={Boolean(errors.slug)}
                      aria-describedby={describedBy('slug', { hint: true, error: errors.slug })}
                      className="h-12 min-w-0 flex-1 rounded-lg bg-transparent px-3 text-base outline-none read-only:bg-muted sm:pl-1"
                      {...form.register('slug', { onChange: () => setSlugTouched(true) })}
                      defaultValue={initial.slug}
                    />
                  </div>
                  {editing && !readOnly ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => form.setValue('slug', slugify(form.getValues('title')), { shouldDirty: true })}
                    >
                      <Wand2 aria-hidden />
                      Fă-o din nume
                    </Button>
                  ) : null}
                </div>
              </Field>

              {editing && product.redirects.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-[15px] font-semibold text-text-2">Adrese vechi care trimit aici</p>
                  <ul className="flex flex-wrap gap-2">
                    {product.redirects.map((oldSlug) => (
                      <li
                        key={oldSlug}
                        className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line-strong bg-paper py-0 pr-1 pl-4 text-[15px]"
                      >
                        /produs/{oldSlug}
                        {readOnly ? null : (
                          <button
                            type="button"
                            aria-label={`Scoate adresa veche /produs/${oldSlug}`}
                            onClick={() => setRedirectToRemove(oldSlug)}
                            className="inline-flex size-9 items-center justify-center rounded-full text-text-2 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
                          >
                            <X aria-hidden className="size-4" />
                          </button>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-base font-semibold">Ce fel de produs e</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {PRODUCT_KINDS.map((value) => (
                    <ChoiceCard key={value} disabled={readOnly} hint={PRODUCT_KIND_LABELS[value].hint} {...radioProps('kind', value)}>
                      {PRODUCT_KIND_LABELS[value].label}
                    </ChoiceCard>
                  ))}
                </div>
              </fieldset>

              <div className="grid gap-5 sm:grid-cols-2">
                <Field
                  id="categoryId"
                  label="Categoria"
                  hint="Fără ea, produsul nu poate apărea pe site."
                  error={errors.categoryId?.message}
                >
                  <Select
                    id="categoryId"
                    disabled={readOnly}
                    aria-invalid={Boolean(errors.categoryId)}
                    aria-describedby={describedBy('categoryId', { hint: true, error: errors.categoryId })}
                    {...textProps('categoryId')}
                  >
                    <option value="">Alege categoria…</option>
                    {options.categories.map((category) => (
                      <option key={category.id} value={String(category.id)}>
                        {category.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="brandId" label="Marca" optional error={errors.brandId?.message}>
                  <Select
                    id="brandId"
                    disabled={readOnly}
                    aria-invalid={Boolean(errors.brandId)}
                    aria-describedby={describedBy('brandId', { error: errors.brandId })}
                    {...textProps('brandId')}
                  >
                    <option value="">Fără marcă</option>
                    {options.brands.map((brand) => (
                      <option key={brand.id} value={String(brand.id)}>
                        {brand.name}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>

              <Field
                id="shortDescription"
                label="Textul scurt"
                optional
                hint="Un rând sub nume, în catalog și pe pagina produsului. Fără formatare."
                error={errors.shortDescription?.message}
              >
                <Textarea
                  id="shortDescription"
                  rows={2}
                  readOnly={readOnly}
                  className="min-h-20"
                  aria-invalid={Boolean(errors.shortDescription)}
                  aria-describedby={describedBy('shortDescription', { hint: true, error: errors.shortDescription })}
                  {...textProps('shortDescription')}
                />
              </Field>

              <div className="flex flex-col gap-2">
                <span id="description-label" className="text-base font-semibold">
                  Descriere
                </span>
                <Controller
                  control={form.control}
                  name="descriptionHtml"
                  render={({ field }) => (
                    <DescriptionEditor
                      value={field.value}
                      onChange={field.onChange}
                      labelledBy="description-label"
                      describedBy={errors.descriptionHtml ? fieldIds('descriptionHtml').error : undefined}
                      readOnly={readOnly}
                      invalid={Boolean(errors.descriptionHtml)}
                    />
                  )}
                />
                <FieldError id={fieldIds('descriptionHtml').error} message={errors.descriptionHtml?.message} />
              </div>

              <fieldset className="flex flex-col gap-3">
                <legend className="mb-1 text-base font-semibold">
                  Caracteristici <span className="font-normal text-muted-foreground">(dacă vrei)</span>
                </legend>
                <p className="-mt-1 text-[15px] text-muted-foreground">
                  Apar în tabelul de pe pagina produsului și, dacă se repetă la mai multe produse, ca filtre în catalog.
                </p>
                {specs.fields.map((spec, index) => (
                  <div key={spec.id} className="flex flex-wrap items-start gap-2">
                    <div className="flex min-w-[140px] flex-1 flex-col gap-1">
                      <label htmlFor={`spec-label-${index}`} className="sr-only">
                        Caracteristica {index + 1}
                      </label>
                      <Input
                        id={`spec-label-${index}`}
                        placeholder="de exemplu Culoare"
                        readOnly={readOnly}
                        aria-invalid={Boolean(errors.specs?.[index]?.label)}
                        {...form.register(`specs.${index}.label`)}
                        defaultValue={spec.label}
                      />
                      <FieldError id={`spec-label-${index}-error`} message={errors.specs?.[index]?.label?.message} />
                    </div>
                    <div className="flex min-w-[140px] flex-1 flex-col gap-1">
                      <label htmlFor={`spec-value-${index}`} className="sr-only">
                        Valoarea caracteristicii {index + 1}
                      </label>
                      <Input
                        id={`spec-value-${index}`}
                        placeholder="de exemplu Gri"
                        readOnly={readOnly}
                        aria-invalid={Boolean(errors.specs?.[index]?.value)}
                        {...form.register(`specs.${index}.value`)}
                        defaultValue={spec.value}
                      />
                      <FieldError id={`spec-value-${index}-error`} message={errors.specs?.[index]?.value?.message} />
                    </div>
                    {readOnly ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Scoate caracteristica ${index + 1}`}
                        onClick={() => specs.remove(index)}
                      >
                        <X aria-hidden />
                      </Button>
                    )}
                  </div>
                ))}
                {readOnly || specs.fields.length >= PRODUCT_LIMITS.specs ? null : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start"
                    onClick={() => specs.append({ label: '', value: '' })}
                  >
                    <Plus aria-hidden />
                    Adaugă caracteristică
                  </Button>
                )}
              </fieldset>
            </CardContent>
          </Card>

          {editing ? (
            <ProductPhotos
              productId={product.id}
              placement="description"
              images={product.images}
              version={version}
              onVersion={setVersion}
              canUpdate={canSave}
              published={live}
              onBusyChange={(value) => setUploading((current) => ({ ...current, description: value }))}
            />
          ) : null}

          {lumber ? (
            <Card>
              <CardContent className="flex flex-col gap-6">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className={sectionTitle}>Dimensiuni</h2>
                  <p className="text-[15px] text-muted-foreground">Din ele se calculează m³ în cereri.</p>
                </div>
                <Field id="lumberType" label="Tipul" error={errors.lumberType?.message} className="max-w-xs">
                  <Select
                    id="lumberType"
                    disabled={readOnly}
                    aria-invalid={Boolean(errors.lumberType)}
                    aria-describedby={describedBy('lumberType', { error: errors.lumberType })}
                    {...textProps('lumberType')}
                  >
                    <option value="">Alege tipul…</option>
                    {LUMBER_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {LUMBER_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="flex flex-wrap gap-4">
                  {decimal('thicknessCm', 'Grosime (cm)')}
                  {decimal('widthCm', 'Lățime (cm)')}
                  {text('species', 'Esența', { optional: true, className: 'min-w-[180px] flex-1' })}
                </div>
                <div className="flex flex-col gap-2">
                  <span id="lengths-label" className="text-base font-semibold">
                    Lungimi pe care le aveți
                  </span>
                  <Controller
                    control={form.control}
                    name="lengthsM"
                    render={({ field }) => (
                      <LengthsField
                        value={field.value}
                        onChange={field.onChange}
                        disabled={readOnly}
                        error={errors.lengthsM?.message ?? errors.lengthsM?.root?.message}
                        labelId="lengths-label"
                      />
                    )}
                  />
                  <p className="text-[15px] text-muted-foreground">{volumeHint}</p>
                </div>
              </CardContent>
            </Card>
          ) : null}

          <Card>
            <CardContent className="flex flex-col gap-6">
              <h2 className={sectionTitle}>{options.canSeeSuppliers ? 'Furnizor și coduri' : 'Coduri și import'}</h2>
              <div className="grid gap-5 sm:grid-cols-2">
                {options.canSeeSuppliers ? (
                  <>
                    <Field id="supplierId" label="Furnizorul" optional error={errors.supplierId?.message}>
                      <Select
                        id="supplierId"
                        disabled={readOnly}
                        aria-invalid={Boolean(errors.supplierId)}
                        aria-describedby={describedBy('supplierId', { error: errors.supplierId })}
                        {...textProps('supplierId')}
                      >
                        <option value="">Fără furnizor</option>
                        {options.suppliers.map((supplier) => (
                          <option key={supplier.id} value={String(supplier.id)}>
                            {supplier.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                    {text('supplierCode', 'Codul de la furnizor', { optional: true })}
                  </>
                ) : null}
                {text('sku', 'Codul nostru', { optional: true, hint: 'Apare și pentru Google.' })}
              </div>
              {options.canSeeSuppliers ? null : (
                <p className="text-[15px] text-muted-foreground">
                  Furnizorul și codul lui le vede doar cine are dreptul „Vede” la Furnizori. Rămân cum sunt când salvezi.
                </p>
              )}
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 text-base font-semibold">Ce nu schimbă importul de la furnizor</legend>
                <p className="-mt-1 text-[15px] text-muted-foreground">
                  Bifează ce ai potrivit de mână, ca importul să nu scrie peste.
                </p>
                <div className="grid gap-2 sm:grid-cols-3">
                  {LOCKABLE_FIELDS.map((field) => (
                    <label
                      key={field}
                      className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-base has-focus-visible:ring-3 has-focus-visible:ring-ring/30"
                    >
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        className="size-5 accent-ink"
                        {...form.register('lockedFields')}
                        value={field}
                        defaultChecked={initial.lockedFields.includes(field)}
                      />
                      {LOCKABLE_FIELD_LABELS[field]}
                    </label>
                  ))}
                </div>
              </fieldset>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col gap-6">
              <div className="flex flex-col gap-1">
                <h2 className={sectionTitle}>Cum apare în Google</h2>
                <p className="text-[15px] text-muted-foreground">Gol = se folosesc numele și textul scurt.</p>
              </div>
              {text('metaTitle', 'Titlul din Google', { optional: true })}
              <Field id="metaDescription" label="Descrierea din Google" optional error={errors.metaDescription?.message}>
                <Textarea
                  id="metaDescription"
                  rows={3}
                  readOnly={readOnly}
                  aria-invalid={Boolean(errors.metaDescription)}
                  aria-describedby={describedBy('metaDescription', { error: errors.metaDescription })}
                  {...textProps('metaDescription')}
                />
              </Field>
            </CardContent>
          </Card>

          {editing ? (
            <ProductDangerZone
              productId={product.id}
              title={product.title}
              version={version}
              onVersion={setVersion}
              archived={archived}
              requestCount={product.requestCount}
              canUpdate={canSave}
              canDelete={canDelete}
            />
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-[2_1_320px] flex-col gap-5">
          <Card>
            <CardContent className="flex flex-col gap-4">
              <h2 className="text-xl font-bold">Preț</h2>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-[15px] font-semibold text-muted-foreground">Ce vede clientul pe site</legend>
                <ChoiceCard disabled={readOnly} {...radioProps('saleMode', 'price')}>
                  Prețul
                </ChoiceCard>
                <ChoiceCard disabled={readOnly} {...radioProps('saleMode', 'quote')}>
                  „Cere ofertă” (fără preț)
                </ChoiceCard>
              </fieldset>
              <div className="flex flex-wrap items-start gap-3">
                <Field
                  id="price"
                  label="Lei, cu TVA"
                  optional={saleMode === 'quote'}
                  error={errors.price?.message}
                  className="min-w-[130px] flex-1"
                >
                  <Input
                    id="price"
                    readOnly={readOnly}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="1.450,50"
                    aria-invalid={Boolean(errors.price)}
                    aria-describedby={describedBy('price', { error: errors.price })}
                    {...textProps('price')}
                  />
                </Field>
                <Field id="priceUnit" label="Se vinde la" error={errors.priceUnit?.message} className="min-w-[130px] flex-1">
                  <Select
                    id="priceUnit"
                    disabled={readOnly}
                    aria-invalid={Boolean(errors.priceUnit)}
                    aria-describedby={describedBy('priceUnit', { error: errors.priceUnit })}
                    {...textProps('priceUnit')}
                  >
                    <option value="">—</option>
                    {PRICE_UNITS.map((unit) => (
                      <option key={unit} value={unit}>
                        {PRICE_UNIT_LABELS[unit]}
                      </option>
                    ))}
                  </Select>
                </Field>
              </div>
              {text('priceNote', 'Notă la preț', { optional: true, hint: 'De exemplu „de la”.' })}
              {saleMode === 'quote' ? (
                <p className="text-[15px] text-text-2">
                  Pe site apare „Cere ofertă”. Prețul scris aici rămâne doar pentru voi, la oferte.
                </p>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex flex-col gap-3">
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-xl font-bold">Îl aveți?</legend>
                <ChoiceCard disabled={readOnly} {...radioProps('availability', 'in_stock')}>
                  {AVAILABILITY_LABELS.in_stock}
                </ChoiceCard>
                <ChoiceCard disabled={readOnly} {...radioProps('availability', 'on_order')}>
                  Îl aducem în
                  <input
                    aria-label="Câte zile (gol: „La comandă”)"
                    inputMode="numeric"
                    autoComplete="off"
                    readOnly={readOnly}
                    onFocus={() => form.setValue('availability', 'on_order', { shouldDirty: true })}
                    aria-invalid={Boolean(errors.leadTimeDays)}
                    aria-describedby={errors.leadTimeDays ? fieldIds('leadTimeDays').error : undefined}
                    className="h-10 w-16 rounded-md border border-input bg-white px-2 text-base font-normal outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 aria-invalid:border-destructive"
                    {...textProps('leadTimeDays')}
                  />
                  zile
                </ChoiceCard>
                <ChoiceCard disabled={readOnly} {...radioProps('availability', 'on_request')}>
                  {AVAILABILITY_LABELS.on_request}
                </ChoiceCard>
              </fieldset>
              {availability === 'on_order' ? (
                <p className="text-[15px] text-muted-foreground">Fără zile, pe site scrie „La comandă”.</p>
              ) : null}
              <FieldError id={fieldIds('leadTimeDays').error} message={errors.leadTimeDays?.message} />
            </CardContent>
          </Card>

          {history}
        </aside>
      </div>

      {showBar ? (
        <div
          className={cn(
            'sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-white px-4 py-3.5 shadow-[0_-6px_16px_rgba(28,26,23,0.06)] sm:-mx-6 sm:px-6 md:bottom-0 md:-mx-10 md:px-10',
            editing && 'border-t-2 border-t-primary',
          )}
        >
          <p id="save-bar-message" className="min-w-0 flex-1 text-base text-text-2" aria-live="polite">
            {barMessage}
          </p>
          <div className="flex flex-wrap gap-2.5">
            {editing ? (
              <Button type="button" variant="outline" onClick={() => form.reset()} disabled={busy || !isDirty}>
                Renunță
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => (confirmLeave() ? router.push('/produse') : null)}>
                Renunță
              </Button>
            )}
            <Button type="submit" disabled={busy || photosBusy} aria-describedby="save-bar-message">
              {busy ? 'Salvez…' : editing ? 'Salvează' : 'Adaugă produsul'}
            </Button>
          </div>
        </div>
      ) : null}

      <AlertDialog open={pendingKindChange !== null} onOpenChange={(open) => (open ? null : setPendingKindChange(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Nu mai e cherestea?</AlertDialogTitle>
            <AlertDialogDescription>
              La salvare se șterg {lumberLoss(initial)}. Cererile vechi își păstrează ce au copiat atunci.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Renunță</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={(event) => {
                event.preventDefault()
                void confirmKindChange()
              }}
            >
              {saving ? 'Salvez…' : 'Da, salvează'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={redirectToRemove !== null} onOpenChange={(open) => (open ? null : setRedirectToRemove(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Scoți adresa veche?</AlertDialogTitle>
            <AlertDialogDescription>
              Linkurile vechi spre /produs/{redirectToRemove} nu vor mai merge. Adresa poate fi apoi folosită de alt produs.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Renunță</AlertDialogCancel>
            <AlertDialogAction
              disabled={saving}
              onClick={(event) => {
                event.preventDefault()
                if (redirectToRemove) void removeRedirect(redirectToRemove)
              }}
            >
              {saving ? 'Scot…' : 'Da, scoate-o'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  )
}
