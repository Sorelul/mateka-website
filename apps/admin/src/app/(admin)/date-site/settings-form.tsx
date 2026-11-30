'use client'

/**
 * Formularul „Date de pe site”, pe grupe, cu listele ca rânduri (telefoane, program, adrese).
 * Verifică în browser cu același schema zod ca serviciul. Fără dreptul „Modifică”, se vede tot, dar
 * câmpurile sunt blocate și scrie de ce.
 */
import {
  emptySiteSettingsForm,
  missingCompanyFields,
  SETTINGS_CONFLICT,
  SETTINGS_LIMITS,
  siteSettingsFormSchema,
  type SiteSettingsFormValues,
} from '@mateka/core/forms/settings'
import type { ServiceError } from '@mateka/core/services/context'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, Plus, RefreshCw, X } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useFieldArray, useForm, useWatch, type FieldPath } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'

import { updateSiteSettingsAction } from './actions'

type Props = { initial: SiteSettingsFormValues; version: number; canUpdate: boolean }

const FIELD_NAMES = new Set(Object.keys(emptySiteSettingsForm))

const Section = ({ title, description, children }: { title: string; description?: string; children: ReactNode }) => (
  <Card>
    <CardHeader>
      <CardTitle>{title}</CardTitle>
      {description ? <CardDescription>{description}</CardDescription> : null}
    </CardHeader>
    <CardContent className="flex flex-col gap-5">{children}</CardContent>
  </Card>
)

const RemoveButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={onClick} className="shrink-0 text-muted-foreground">
    <X aria-hidden />
  </Button>
)

export const SettingsForm = ({ initial, version: initialVersion, canUpdate }: Props) => {
  const [version, setVersion] = useState(initialVersion)
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const form = useForm<SiteSettingsFormValues>({ resolver: zodResolver(siteSettingsFormSchema), defaultValues: initial })
  const { errors, isSubmitting, isDirty } = form.formState
  const { register } = form

  const phones = useFieldArray({ control: form.control, name: 'phones' })
  const hours = useFieldArray({ control: form.control, name: 'openingHours' })
  const emails = useFieldArray({ control: form.control, name: 'quoteNotificationEmails' })
  // Ce lipsește din datele firmei, pe măsură ce omul scrie (avertismentul din secțiune).
  const companyValues = useWatch({
    control: form.control,
    name: ['companyName', 'companyCif', 'companyRegCom', 'companyRegisteredAddress'],
  })
  const missingCompany = missingCompanyFields({
    companyName: companyValues[0],
    companyCif: companyValues[1],
    companyRegCom: companyValues[2],
    companyRegisteredAddress: companyValues[3],
  })

  const showError = ({ code, message, fields }: ServiceError) => {
    if (code === 'conflict' && message === SETTINGS_CONFLICT) {
      setConflict(message)
      return
    }
    Object.entries(fields ?? {})
      .filter(([path]) => FIELD_NAMES.has(path.split('.')[0]!))
      .forEach(([path, fieldMessage], index) =>
        form.setError(path as FieldPath<SiteSettingsFormValues>, { message: fieldMessage }, { shouldFocus: index === 0 }),
      )
    setFormError(message)
  }

  const submit = form.handleSubmit(async (values) => {
    setFormError(null)
    setConflict(null)
    const result = await updateSiteSettingsAction({ ...values, version })
    if (!result.ok) return showError(result.error)
    setVersion(result.data.version)
    form.reset(values)
    toast.success(result.data.changed ? 'Am salvat. Site-ul se actualizează în câteva secunde.' : 'Nu era nimic de salvat.')
  })

  const text = (
    name:
      | 'whatsapp'
      | 'email'
      | 'address'
      | 'mapsUrl'
      | 'wazeUrl'
      | 'facebookUrl'
      | 'instagramUrl'
      | 'responseTime'
      | 'onOrderLeadTime'
      | 'companyName'
      | 'companyCif'
      | 'companyRegCom'
      | 'companyRegisteredAddress'
      | 'companyShareCapital',
    label: string,
    options: { hint?: string; placeholder?: string; inputMode?: 'tel' | 'email' | 'url'; capitals?: boolean } = {},
  ) => (
    <Field id={name} label={label} hint={options.hint} error={errors[name]?.message} optional>
      <Input
        id={name}
        placeholder={options.placeholder}
        inputMode={options.inputMode}
        autoCapitalize={options.capitals ? 'characters' : undefined}
        spellCheck={options.capitals ? false : undefined}
        autoComplete="off"
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(name, { hint: options.hint, error: errors[name] })}
        {...register(name)}
      />
    </Field>
  )

  const listError = (message: string | undefined) =>
    message ? <p className="text-[15px] font-medium text-destructive">{message}</p> : null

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
      {canUpdate ? null : (
        <p className="text-base text-muted-foreground">
          Poți doar să vezi datele. Ca să schimbi ceva, cere-i unui administrator dreptul „Modifică” la Date de pe site.
        </p>
      )}

      <fieldset disabled={!canUpdate} className="flex min-w-0 flex-col gap-5">
        <Section title="Telefoane și email" description="Apar sus pe site, la contact și în emailurile către clienți. Câmpurile goale nu apar.">
          <div className="flex flex-col gap-3">
            <p className="text-base font-semibold">Telefoane</p>
            {phones.fields.length === 0 ? <p className="text-[15px] text-muted-foreground">Niciun telefon încă.</p> : null}
            <ul className="flex flex-col gap-3">
              {phones.fields.map((field, index) => {
                const numberError = errors.phones?.[index]?.number?.message
                const labelError = errors.phones?.[index]?.label?.message
                return (
                  <li key={field.id} className="flex items-start gap-2">
                    <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-[1fr_1fr]">
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`phone-${index}`} className="sr-only">
                          Numărul {index + 1}
                        </label>
                        <Input
                          id={`phone-${index}`}
                          inputMode="tel"
                          placeholder="0722 523 308"
                          aria-invalid={Boolean(numberError)}
                          {...register(`phones.${index}.number`)}
                        />
                        {listError(numberError)}
                      </div>
                      <div className="flex flex-col gap-1">
                        <label htmlFor={`phone-label-${index}`} className="sr-only">
                          Eticheta numărului {index + 1}
                        </label>
                        <Input
                          id={`phone-label-${index}`}
                          placeholder="Etichetă, dacă vrei: Depozit, Birou"
                          aria-invalid={Boolean(labelError)}
                          {...register(`phones.${index}.label`)}
                        />
                        {listError(labelError)}
                      </div>
                    </div>
                    <RemoveButton label={`Scoate telefonul ${index + 1}`} onClick={() => phones.remove(index)} />
                  </li>
                )
              })}
            </ul>
            {listError(errors.phones?.message ?? errors.phones?.root?.message)}
            {phones.fields.length < SETTINGS_LIMITS.phones ? (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => phones.append({ number: '', label: '' })}>
                <Plus aria-hidden />
                Adaugă un telefon
              </Button>
            ) : null}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            {text('whatsapp', 'Număr WhatsApp', { placeholder: '0722 523 308', inputMode: 'tel' })}
            {text('email', 'Emailul de contact', { placeholder: 'contact@exemplu.ro', inputMode: 'email' })}
          </div>
        </Section>

        <Section title="Adresa și program">
          {text('address', 'Adresa', {
            placeholder: 'Str. Taberei 47, Tulcea',
            hint: 'Unde vin clienții (depozitul). Sediul social se scrie mai jos, la Datele firmei.',
          })}
          <div className="flex flex-col gap-3">
            <p className="text-base font-semibold">Programul</p>
            <p className="-mt-2 text-[15px] text-muted-foreground">Câte un rând. Primul apare sus, în antetul site-ului.</p>
            <ul className="flex flex-col gap-3">
              {hours.fields.map((field, index) => {
                const lineError = errors.openingHours?.[index]?.line?.message
                return (
                  <li key={field.id} className="flex items-start gap-2">
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <label htmlFor={`hours-${index}`} className="sr-only">
                        Rândul {index + 1} din program
                      </label>
                      <Input
                        id={`hours-${index}`}
                        placeholder={index === 0 ? 'Luni–Vineri 08–17' : 'Sâmbătă 08–13'}
                        aria-invalid={Boolean(lineError)}
                        {...register(`openingHours.${index}.line`)}
                      />
                      {listError(lineError)}
                    </div>
                    <RemoveButton label={`Scoate rândul ${index + 1} din program`} onClick={() => hours.remove(index)} />
                  </li>
                )
              })}
            </ul>
            {listError(errors.openingHours?.message ?? errors.openingHours?.root?.message)}
            {hours.fields.length < SETTINGS_LIMITS.openingHours ? (
              <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => hours.append({ line: '' })}>
                <Plus aria-hidden />
                Adaugă un rând
              </Button>
            ) : null}
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            {text('mapsUrl', 'Link Google Maps', { hint: 'Din Google Maps: Distribuie → Copiază linkul.', inputMode: 'url' })}
            {text('wazeUrl', 'Link Waze', { hint: 'Din Waze: Trimite locația → Copiază.', inputMode: 'url' })}
          </div>
        </Section>

        <Section title="Livrare și termene">
          <Field
            id="deliveryInfo"
            label="Livrare (zone și condiții)"
            hint="Apare pe site lângă cerere și la contact."
            error={errors.deliveryInfo?.message}
            optional
          >
            <Textarea
              id="deliveryInfo"
              rows={4}
              aria-invalid={Boolean(errors.deliveryInfo)}
              aria-describedby={describedBy('deliveryInfo', { hint: true, error: errors.deliveryInfo })}
              {...register('deliveryInfo')}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            {text('onOrderLeadTime', 'Termen pentru produsele aduse la comandă', { placeholder: '3–5 zile lucrătoare' })}
            {text('responseTime', 'În cât timp sunați înapoi', { placeholder: 'în 2 ore lucrătoare' })}
          </div>
        </Section>

        <Section title="Facebook și Instagram">
          <div className="grid gap-5 sm:grid-cols-2">
            {text('facebookUrl', 'Pagina de Facebook', { placeholder: 'facebook.com/…', inputMode: 'url' })}
            {text('instagramUrl', 'Contul de Instagram', { placeholder: 'instagram.com/…', inputMode: 'url' })}
          </div>
        </Section>

        <Section
          title="Datele firmei"
          description="Apar jos pe fiecare pagină a site-ului, la contact, în paginile cu termeni și confidențialitate și pe oferta în PDF. Le găsești pe certificatul de înregistrare sau pe site-ul ANAF."
        >
          {missingCompany.length > 0 ? (
            <Alert variant="warning">
              <CircleAlert aria-hidden />
              <p>
                Lipsește {missingCompany.join(', ')}. Fără ele, subsolul site-ului și paginile legale nu au datele
                firmei.
              </p>
            </Alert>
          ) : null}
          {text('companyName', 'Numele firmei', { placeholder: 'MATEKA PRO DISTRIBUTION SRL' })}
          <div className="grid gap-5 sm:grid-cols-2">
            {text('companyCif', 'Cod fiscal (CIF)', {
              placeholder: 'RO33266263',
              hint: 'Cu RO în față dacă firma plătește TVA.',
              capitals: true,
            })}
            {text('companyRegCom', 'Nr. Registrul Comerțului', {
              placeholder: 'J2014000218361',
              hint: 'Forma nouă sau cea veche (J36/218/2014).',
              capitals: true,
            })}
          </div>
          {text('companyRegisteredAddress', 'Sediul social', {
            placeholder: 'Str. Taberei nr. 47, Mun. Tulcea, jud. Tulcea',
            hint: 'Adresa din certificat. Poate fi alta decât adresa depozitului.',
          })}
          <div className="grid gap-5 sm:grid-cols-2">
            {text('companyShareCapital', 'Capital social', { placeholder: '200 lei' })}
          </div>
        </Section>

        <Section
          title="Cine primește cererile pe email"
          description="Nu apar pe site. Fiecare adresă primește un email la fiecare cerere nouă, cu poza atașată. Dacă lista e goală, cererile vin pe emailul de contact."
        >
          <ul className="flex flex-col gap-3">
            {emails.fields.map((field, index) => {
              const emailError = errors.quoteNotificationEmails?.[index]?.email?.message
              return (
                <li key={field.id} className="flex items-start gap-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <label htmlFor={`notify-${index}`} className="sr-only">
                      Adresa {index + 1}
                    </label>
                    <Input
                      id={`notify-${index}`}
                      type="email"
                      inputMode="email"
                      placeholder="nume@exemplu.ro"
                      aria-invalid={Boolean(emailError)}
                      {...register(`quoteNotificationEmails.${index}.email`)}
                    />
                    {listError(emailError)}
                  </div>
                  <RemoveButton label={`Scoate adresa ${index + 1}`} onClick={() => emails.remove(index)} />
                </li>
              )
            })}
          </ul>
          {listError(errors.quoteNotificationEmails?.message ?? errors.quoteNotificationEmails?.root?.message)}
          {emails.fields.length < SETTINGS_LIMITS.notificationEmails ? (
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => emails.append({ email: '' })}>
              <Plus aria-hidden />
              Adaugă o adresă
            </Button>
          ) : null}
        </Section>

        <Section title="Confirmarea pentru client">
          <label className="flex min-h-16 cursor-pointer items-start gap-3 rounded-xl border border-input bg-white p-4 has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:ring-3 has-focus-visible:ring-ring/30 has-disabled:cursor-default">
            <input type="checkbox" className="mt-0.5 size-[22px] shrink-0 accent-primary" {...register('sendClientConfirmation')} />
            <span className="flex flex-col gap-0.5">
              <span className="font-semibold">Clientul primește pe email o confirmare a cererii</span>
              <span className="text-[15px] text-text-2">Doar dacă și-a lăsat adresa de email în formular.</span>
            </span>
          </label>
        </Section>
      </fieldset>

      {canUpdate ? (
        <div className="sticky bottom-20 z-10 flex flex-wrap items-center justify-end gap-3 rounded-xl border border-line bg-white/95 px-5 py-3 shadow-sm backdrop-blur md:bottom-4">
          {isDirty ? (
            <>
              <p className="mr-auto text-[15px] text-text-2">Ai schimbări nesalvate.</p>
              <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => form.reset(initial)}>
                Renunță
              </Button>
            </>
          ) : null}
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Salvez…' : 'Salvează'}
          </Button>
        </div>
      ) : null}
    </form>
  )
}
