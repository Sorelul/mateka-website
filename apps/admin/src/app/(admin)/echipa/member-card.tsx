'use client'

/**
 * Cardul unui coleg (dreapta): numele, emailul, ultima intrare, „Trimite-i link să-și pună parola”,
 * „Poate intra”, „Ce face în firmă” și „Pe scurt, poate să…”, ca în ecranele aprobate. Plus numele și
 * emailul (ascunse sub un buton) și ștergerea unui cont făcut din greșeală.
 * Orice regulă (ultimul administrator, propriul cont, versiunea) o verifică serviciul; aici doar se
 * explică dinainte de ce un buton nu merge.
 */
import {
  TEAM_CONFLICT,
  TEAM_CONSEQUENCES,
  teamMemberFormSchema,
  type TeamMemberFormValues,
  type TeamRole,
} from '@mateka/core/forms/team'
import type { UserPermissions } from '@mateka/core/permissions'
import type { ServiceError } from '@mateka/core/services/context'
import type { PasswordLinkResult } from '@mateka/core/services/team'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft, CircleAlert, KeyRound, RefreshCw } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'


import { sendPasswordLinkAction, setTeamMemberActiveAction, updateTeamMemberAction } from './actions'
import { ActiveSwitch } from './active-switch'
import { DeleteMemberButton } from './delete-member-button'
import { LinkResult } from './link-result'
import { ConfirmSave } from './confirm-save'
import { RightsPicker } from './rights-picker'

export type MemberCardData = {
  id: string
  name: string
  email: string
  role: TeamRole
  isAdmin: boolean
  active: boolean
  permissions: UserPermissions
  version: number
  hasPassword: boolean
  isSelf: boolean
  isLastActiveAdmin: boolean
  hasWork: boolean
  /** „acum 5 minute”, scris pe server; null = n-a intrat încă. */
  lastSeen: string | null
}

const NOT_ADMIN_ROLES: readonly TeamRole[] = ['vanzari', 'depozit', 'vede', 'altfel']

const FIELD_NAMES = ['name', 'email', 'role', 'permissions'] as const

const confirmTitle = (name: string, consequences: string[]): string => {
  const admin = consequences.includes(TEAM_CONSEQUENCES.becomesAdmin)
  const email = consequences.includes(TEAM_CONSEQUENCES.emailChanged)
  if (admin && email) return `„${name}” devine administrator și intră cu alt email?`
  if (admin) return `„${name}” devine administrator?`
  return `Schimbi emailul cu care intră „${name}”?`
}

export const MemberCard = ({ member, emailConfigured }: { member: MemberCardData; emailConfigured: boolean }) => {
  const router = useRouter()
  const [version, setVersion] = useState(member.version)
  const [active, setActive] = useState(member.active)
  const [link, setLink] = useState<PasswordLinkResult | null>(null)
  const [sending, setSending] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const [editIdentity, setEditIdentity] = useState(false)
  /** Schimbarea care așteaptă confirmarea (devine administrator, alt email). */
  const [confirming, setConfirming] = useState<{ values: TeamMemberFormValues; consequences: string[] } | null>(null)

  const initial: TeamMemberFormValues = {
    name: member.name,
    email: member.email,
    role: member.isAdmin ? 'admin' : member.role,
    // Bifele salvate, nu definiția de acum a rolului (pot diferi dacă rolul s-a schimbat în cod).
    permissions: member.isAdmin ? {} : member.permissions,
  }
  const stored = { role: initial.role, permissions: member.permissions }
  const form = useForm<TeamMemberFormValues>({ resolver: zodResolver(teamMemberFormSchema), defaultValues: initial })
  const { errors, isSubmitting, isDirty } = form.formState
  const role = useWatch({ control: form.control, name: 'role' })
  const permissions = useWatch({ control: form.control, name: 'permissions' }) as UserPermissions

  // Ce nu se poate: propriul cont și ultimul administrator rămân administratori și pot intra.
  const adminLock = member.isAdmin
    ? member.isSelf
      ? 'Nu-ți poți scoate singur drepturile de administrator și nu-ți poți opri contul. Roagă alt administrator, dacă e nevoie.'
      : member.isLastActiveAdmin
        ? 'E singurul administrator care poate intra. Fă întâi pe altcineva administrator.'
        : null
    : null

  const showError = ({ code, message, fields }: ServiceError) => {
    if (code === 'conflict' && message === TEAM_CONFLICT) {
      setConflict(message)
      return
    }
    const known = Object.entries(fields ?? {}).filter(([name]) => (FIELD_NAMES as readonly string[]).includes(name))
    if (known.some(([name]) => name === 'name' || name === 'email')) setEditIdentity(true)
    known.forEach(([name, fieldMessage], index) =>
      form.setError(name as (typeof FIELD_NAMES)[number], { message: fieldMessage }, { shouldFocus: index === 0 }),
    )
    setFormError(message)
  }

  const save = async (values: TeamMemberFormValues) => {
    setFormError(null)
    setConflict(null)
    const result = await updateTeamMemberAction({ ...values, id: member.id, version })
    if (!result.ok) return showError(result.error)
    setVersion(result.data.version)
    form.reset(values)
    setEditIdentity(false)
    toast.success('Am salvat.')
    router.refresh()
  }

  const submit = form.handleSubmit(async (values) => {
    // Ce nu se vede ușor din formular se spune înainte: devine administrator, intră cu alt email.
    const consequences: string[] = [
      values.role === 'admin' && !member.isAdmin ? TEAM_CONSEQUENCES.becomesAdmin : '',
      values.email !== member.email ? TEAM_CONSEQUENCES.emailChanged : '',
    ].filter(Boolean)
    if (consequences.length > 0) {
      setConfirming({ values, consequences })
      return
    }
    await save(values)
  })

  const changeActive = async (next: boolean): Promise<boolean> => {
    const result = await setTeamMemberActiveAction({ id: member.id, version, active: next })
    if (!result.ok) {
      if (result.error.message === TEAM_CONFLICT) setConflict(result.error.message)
      else toast.error(result.error.message)
      return false
    }
    setVersion(result.data.version)
    setActive(next)
    if (!next) setLink(null)
    toast.success(next ? `${member.name} poate intra din nou.` : `Am oprit contul. ${member.name} nu mai poate intra.`)
    router.refresh()
    return true
  }

  const sendLink = async () => {
    setSending(true)
    const result = await sendPasswordLinkAction({ id: member.id })
    setSending(false)
    if (!result.ok) {
      toast.error(result.error.message)
      return
    }
    setLink(result.data.delivered ? null : result.data)
    if (result.data.delivered) toast.success(`Am trimis linkul pe email la ${result.data.email}. E bun 24 de ore.`)
  }

  const linkLabel = emailConfigured
    ? member.hasPassword
      ? 'Trimite-i link pentru parolă nouă'
      : 'Trimite-i link să-și pună parola'
    : member.hasPassword
      ? 'Fă link pentru parolă nouă'
      : 'Fă link să-și pună parola'

  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/echipa"
        className="-ml-1 inline-flex min-h-11 w-fit items-center gap-2 rounded-lg px-1 text-base font-semibold text-text-2 hover:text-ink focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none lg:hidden"
      >
        <ArrowLeft aria-hidden className="size-5" />
        Toată echipa
      </Link>

      {conflict ? (
        <Alert variant="warning">
          <CircleAlert aria-hidden />
          <div className="flex flex-col items-start gap-2">
            <p className="font-semibold">{conflict}</p>
            <p>Ce ai schimbat tu nu s-a salvat. După reîncărcare vezi varianta nouă și poți schimba din nou.</p>
            <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
              <RefreshCw aria-hidden />
              Reîncarcă pagina
            </Button>
          </div>
        </Alert>
      ) : null}

      <Card>
        <CardContent className="flex flex-col gap-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 flex-col gap-1">
              <h2 className="text-[26px] leading-tight font-bold break-words">{member.name}</h2>
              <span className="text-base break-all text-muted-foreground">{member.email}</span>
              <span className="text-sm text-muted-foreground">
                Ultima intrare: {member.lastSeen ?? 'n-a intrat încă'}
                {member.hasPassword ? '' : ' · nu și-a pus încă parola'}
              </span>
            </div>
            <div className="flex flex-wrap items-start gap-3">
              <div className="flex flex-col items-start gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={sendLink}
                  disabled={!active || sending}
                  aria-describedby={active ? undefined : 'link-disabled'}
                >
                  <KeyRound aria-hidden />
                  {sending ? 'Fac linkul…' : linkLabel}
                </Button>
                {active ? null : (
                  <p id="link-disabled" className="text-sm text-muted-foreground">
                    Contul e oprit: pornește-l întâi.
                  </p>
                )}
              </div>
              <ActiveSwitch name={member.name} active={active} lockedReason={adminLock} onChange={changeActive} />
            </div>
          </div>

          {link ? <LinkResult link={link} /> : null}
        </CardContent>

        <form onSubmit={submit} noValidate>
          <CardContent className="flex flex-col gap-6 border-t border-line">
            {formError ? (
              <Alert variant="error">
                <CircleAlert aria-hidden />
                <p>{formError}</p>
              </Alert>
            ) : null}

            <RightsPicker
              idPrefix="member"
              role={role}
              permissions={permissions}
              stored={stored}
              onChange={(nextRole, nextPermissions) => {
                form.setValue('role', nextRole, { shouldDirty: true })
                form.setValue('permissions', nextPermissions, { shouldDirty: true })
              }}
              locked={adminLock ? { roles: NOT_ADMIN_ROLES, reason: adminLock } : null}
              error={errors.role?.message ?? (errors.permissions ? 'Bifele nu arată bine. Reîncarcă pagina.' : undefined)}
            />

            <div className="flex flex-col gap-4 border-t border-line pt-5">
              {editIdentity ? (
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field id="member-name" label="Numele" error={errors.name?.message}>
                    <Input
                      id="member-name"
                      autoComplete="off"
                      aria-invalid={Boolean(errors.name)}
                      aria-describedby={describedBy('member-name', { error: errors.name })}
                      {...form.register('name')}
                    />
                  </Field>
                  <Field
                    id="member-email"
                    label="Emailul cu care intră"
                    hint="Linkurile de parolă trimise la adresa veche nu mai merg."
                    error={errors.email?.message}
                  >
                    <Input
                      id="member-email"
                      type="email"
                      inputMode="email"
                      autoComplete="off"
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={describedBy('member-email', { hint: true, error: errors.email })}
                      {...form.register('email')}
                    />
                  </Field>
                </div>
              ) : (
                <Button type="button" variant="link" className="w-fit" onClick={() => setEditIdentity(true)}>
                  Schimbă numele sau emailul
                </Button>
              )}
            </div>
          </CardContent>
          <CardFooter className="justify-end">
            {isDirty ? (
              <>
                <p className="mr-auto text-[15px] text-text-2">Ai schimbări nesalvate.</p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={() => {
                    form.reset(initial)
                    setFormError(null)
                    setEditIdentity(false)
                  }}
                >
                  Renunță
                </Button>
              </>
            ) : null}
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? 'Salvez…' : 'Salvează'}
            </Button>
          </CardFooter>
        </form>
      </Card>

      <ConfirmSave
        open={confirming !== null}
        title={confirmTitle(confirming?.values.name ?? member.name, confirming?.consequences ?? [])}
        consequences={confirming?.consequences ?? []}
        onCancel={() => setConfirming(null)}
        onConfirm={async () => {
          if (confirming) await save(confirming.values)
          setConfirming(null)
        }}
      />

      {member.isSelf ? null : (
        <Card>
          <CardContent className="flex flex-col items-start gap-3">
            <h3 className="text-lg font-bold">Ștergerea contului</h3>
            {member.hasWork ? (
              <p className="max-w-2xl text-base text-text-2">
                Contul nu se poate șterge: a lucrat deja în admin, iar ce a făcut rămâne cu numele lui. Dacă nu mai lucrează
                la voi, oprește-i intrarea de sus, din „Poate intra”.
              </p>
            ) : member.isLastActiveAdmin ? (
              <p className="max-w-2xl text-base text-text-2">E singurul administrator care poate intra, deci nu se șterge.</p>
            ) : (
              <>
                <p className="max-w-2xl text-base text-text-2">
                  Doar pentru un cont făcut din greșeală (de exemplu cu emailul greșit): n-a lucrat încă nimic, deci se
                  poate șterge de tot. Pentru cineva care pleacă, oprește-i intrarea.
                </p>
                <DeleteMemberButton id={member.id} name={member.name} version={version} />
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
