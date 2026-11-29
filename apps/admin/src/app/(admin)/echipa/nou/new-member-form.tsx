'use client'

/**
 * „Adaugă un coleg”: numele, emailul și ce face în firmă. Contul se face fără parolă, iar colegul
 * primește linkul de unde și-o pune (24 de ore). Dacă emailul nu pleacă, linkul apare aici, de copiat.
 */
import {
  emptyTeamMemberForm,
  TEAM_CONSEQUENCES,
  teamMemberFormSchema,
  teamPermissions,
  type TeamMemberFormValues,
} from '@mateka/core/forms/team'
import type { UserPermissions } from '@mateka/core/permissions'
import type { ServiceError } from '@mateka/core/services/context'
import type { PasswordLinkResult } from '@mateka/core/services/team'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, CircleAlert, CircleCheck } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { createTeamMemberAction } from '../actions'
import { ConfirmSave } from '../confirm-save'
import { LinkResult } from '../link-result'
import { RightsPicker } from '../rights-picker'

const FIELD_NAMES = ['name', 'email', 'role', 'permissions'] as const

type Created = { id: string; name: string; link: PasswordLinkResult | null; linkError: string | null }

/** Formularul gol, cu bifele rolului de pornire (Vânzări) arătate în tabel. */
const initialValues: TeamMemberFormValues = {
  ...emptyTeamMemberForm,
  permissions: teamPermissions(emptyTeamMemberForm.role).permissions,
}

export const NewMemberForm = ({ emailConfigured }: { emailConfigured: boolean }) => {
  const router = useRouter()
  const [formError, setFormError] = useState<string | null>(null)
  const [created, setCreated] = useState<Created | null>(null)
  /** Un administrator nou se confirmă: va putea tot, inclusiv echipa. */
  const [confirming, setConfirming] = useState<TeamMemberFormValues | null>(null)
  const form = useForm<TeamMemberFormValues>({ resolver: zodResolver(teamMemberFormSchema), defaultValues: initialValues })
  const { errors, isSubmitting } = form.formState
  const role = useWatch({ control: form.control, name: 'role' })
  const permissions = useWatch({ control: form.control, name: 'permissions' }) as UserPermissions

  const showError = ({ message, fields }: ServiceError) => {
    const known = Object.entries(fields ?? {}).filter(([name]) => (FIELD_NAMES as readonly string[]).includes(name))
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as (typeof FIELD_NAMES)[number], { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const create = async (values: TeamMemberFormValues) => {
    setFormError(null)
    const result = await createTeamMemberAction(values)
    if (!result.ok) return showError(result.error)
    const { id, link, linkError } = result.data
    if (link?.delivered) {
      toast.success(`Am făcut contul și am trimis linkul de parolă la ${link.email}.`)
      router.push(`/echipa/${encodeURIComponent(id)}`)
      return
    }
    // Emailul n-a plecat (sau linkul nu s-a făcut): rămânem aici, ca administratorul să vadă ce urmează.
    setCreated({ id, name: values.name.trim(), link, linkError })
    router.refresh()
  }

  const submit = form.handleSubmit(async (values) => {
    if (values.role === 'admin') {
      setConfirming(values)
      return
    }
    await create(values)
  })

  const back = (
    <Link
      href="/echipa"
      className="-ml-1 inline-flex min-h-11 w-fit items-center gap-2 rounded-lg px-1 text-base font-semibold text-text-2 hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none lg:hidden"
    >
      <ArrowLeft aria-hidden className="size-5" />
      Toată echipa
    </Link>
  )

  if (created) {
    return (
      <div className="flex flex-col gap-4">
        {back}
        <Card>
          <CardContent className="flex flex-col gap-4">
            <p className="flex items-center gap-2 text-lg font-bold">
              <CircleCheck aria-hidden className="size-6 text-success" />
              Am făcut contul pentru {created.name}.
            </p>
            {created.link ? (
              <LinkResult link={created.link} />
            ) : (
              <Alert variant="warning">
                <CircleAlert aria-hidden />
                <p>{created.linkError}</p>
              </Alert>
            )}
            <Button asChild className="w-fit">
              <Link href={`/echipa/${encodeURIComponent(created.id)}`}>Deschide contul</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {back}
      <form onSubmit={submit} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Coleg nou</CardTitle>
            <p className="text-base text-muted-foreground">
              {emailConfigured
                ? 'Primește pe email un link de unde își pune singur parola (bun 24 de ore).'
                : 'Serverul nu trimite încă emailuri: îți arătăm linkul de parolă (bun 24 de ore), ca să i-l trimiți tu.'}
            </p>
          </CardHeader>
          <CardContent className="flex flex-col gap-6">
            {formError ? (
              <Alert variant="error">
                <CircleAlert aria-hidden />
                <p>{formError}</p>
              </Alert>
            ) : null}
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="new-name" label="Numele" hint="Cum îl știți în firmă: „Maria”, „Andrei de la depozit”." error={errors.name?.message}>
                <Input
                  id="new-name"
                  autoComplete="off"
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={describedBy('new-name', { hint: true, error: errors.name })}
                  {...form.register('name')}
                />
              </Field>
              <Field
                id="new-email"
                label="Emailul"
                hint={emailConfigured ? 'Cu el intră în admin și aici primește linkul.' : 'Cu el intră în admin.'}
                error={errors.email?.message}
              >
                <Input
                  id="new-email"
                  type="email"
                  inputMode="email"
                  autoComplete="off"
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={describedBy('new-email', { hint: true, error: errors.email })}
                  {...form.register('email')}
                />
              </Field>
            </div>
            <RightsPicker
              idPrefix="new"
              role={role}
              permissions={permissions}
              onChange={(nextRole, nextPermissions) => {
                form.setValue('role', nextRole, { shouldDirty: true })
                form.setValue('permissions', nextPermissions, { shouldDirty: true })
              }}
              error={errors.role?.message}
            />
          </CardContent>
          <CardFooter className="justify-end">
            <Button asChild variant="outline">
              <Link href="/echipa">Renunță</Link>
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Fac contul…' : emailConfigured ? 'Adaugă și trimite linkul' : 'Adaugă și fă linkul'}
            </Button>
          </CardFooter>
        </Card>
      </form>

      <ConfirmSave
        open={confirming !== null}
        title={`„${confirming?.name.trim() ?? ''}” va fi administrator?`}
        consequences={[TEAM_CONSEQUENCES.becomesAdmin]}
        confirmLabel="Da, fă contul"
        onCancel={() => setConfirming(null)}
        onConfirm={async () => {
          if (confirming) await create(confirming)
          setConfirming(null)
        }}
      />
    </div>
  )
}
