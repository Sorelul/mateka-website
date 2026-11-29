'use client'

/**
 * Schimbarea parolei: prin Better Auth (`/change-password`, din browser), ca să se aplice limita lui de
 * încercări și să primească browserul sesiunea nouă. Celelalte sesiuni (alt calculator, telefonul) se
 * închid; linkurile de parolă încă nefolosite le anulează hook-ul din apps/admin/src/lib/auth.ts.
 */
import {
  emptyPasswordChange,
  PASSWORD_MIN_LENGTH,
  passwordChangeErrorMessage,
  passwordChangeSchema,
  type PasswordChangeValues,
} from '@mateka/core/forms/account'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { authClient } from '@/lib/auth-client'

export const PasswordForm = ({ hasPassword }: { hasPassword: boolean }) => {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<PasswordChangeValues>({ resolver: zodResolver(passwordChangeSchema), defaultValues: emptyPasswordChange })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    setError(null)
    const result = await authClient.changePassword({
      currentPassword: values.currentPassword,
      newPassword: values.newPassword,
      revokeOtherSessions: true,
    })
    if (result.error) {
      const { message, field } = passwordChangeErrorMessage(result.error)
      if (field) form.setError(field, { message }, { shouldFocus: true })
      else setError(message)
      return
    }
    form.reset(emptyPasswordChange)
    toast.success('Am schimbat parola. Pe celelalte calculatoare și telefoane trebuie să intri din nou.')
    router.refresh()
  })

  if (!hasPassword) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Parola</CardTitle>
          <CardDescription>Încă nu ți-ai pus parola. Cere-i unui administrator un link de unde ți-o pui.</CardDescription>
        </CardHeader>
      </Card>
    )
  }

  const passwordField = (name: keyof PasswordChangeValues, label: string, autoComplete: string, hint?: string) => (
    <Field id={`pw-${name}`} label={label} hint={hint} error={errors[name]?.message}>
      <Input
        id={`pw-${name}`}
        type="password"
        autoComplete={autoComplete}
        aria-invalid={Boolean(errors[name])}
        aria-describedby={describedBy(`pw-${name}`, { hint, error: errors[name] })}
        {...form.register(name)}
      />
    </Field>
  )

  return (
    <form onSubmit={submit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Parola</CardTitle>
          <CardDescription>După schimbare ieși din cont pe celelalte calculatoare și telefoane. Aici rămâi în cont.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {error ? (
            <Alert variant="error">
              <CircleAlert aria-hidden />
              <p>{error}</p>
            </Alert>
          ) : null}
          {passwordField('currentPassword', 'Parola de acum', 'current-password')}
          {passwordField(
            'newPassword',
            'Parola nouă',
            'new-password',
            `Cel puțin ${PASSWORD_MIN_LENGTH} caractere. Mai ușor de ținut minte: câteva cuvinte legate.`,
          )}
          {passwordField('repeat', 'Parola nouă, încă o dată', 'new-password')}
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Schimb parola…' : 'Schimbă parola'}
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
