'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { CircleCheck, CircleAlert } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { authClient, authErrorMessage } from '@/lib/auth-client'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const email = z
  .string()
  .trim()
  .min(1, 'Scrie emailul cu care ai cont.')
  .refine((value) => EMAIL_PATTERN.test(value), 'Scrie o adresă de email întreagă, de forma nume@exemplu.ro.')

const loginSchema = z.object({ email, password: z.string().min(1, 'Scrie parola.') })
const forgotSchema = z.object({ email })

type LoginValues = z.infer<typeof loginSchema>
type ForgotValues = z.infer<typeof forgotSchema>

const ForgotPassword = ({ initialEmail, onBack }: { initialEmail: string; onBack: () => void }) => {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const form = useForm<ForgotValues>({ resolver: zodResolver(forgotSchema), defaultValues: { email: initialEmail } })
  const emailError = form.formState.errors.email?.message

  const submit = form.handleSubmit(async (values) => {
    setError(null)
    const result = await authClient.requestPasswordReset({ email: values.email, redirectTo: '/parola-noua' })
    if (result.error) {
      setError(authErrorMessage(result.error, 'resetRequest'))
      return
    }
    setSentTo(values.email)
  })

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-[34px] leading-tight font-bold">Am uitat parola</h1>
        <CardDescription>Scrie emailul cu care intri. Îți trimitem un link de unde îți pui o parolă nouă.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {sentTo ? (
          <Alert variant="success">
            <CircleCheck aria-hidden />
            <p>
              Dacă <strong>{sentTo}</strong> are cont, ți-am trimis linkul. Verifică emailul (și folderul Spam). Linkul
              e bun 24 de ore.
            </p>
          </Alert>
        ) : (
          <form onSubmit={submit} noValidate className="flex flex-col gap-5">
            {error ? (
              <Alert variant="error">
                <CircleAlert aria-hidden />
                <p>{error}</p>
              </Alert>
            ) : null}
            <Field id="forgot-email" label="Email" error={emailError}>
              <Input
                id="forgot-email"
                type="email"
                autoComplete="email"
                inputMode="email"
                aria-invalid={Boolean(emailError)}
                aria-describedby={describedBy('forgot-email', { error: emailError })}
                {...form.register('email')}
              />
            </Field>
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting ? 'Trimit linkul…' : 'Trimite-mi linkul'}
            </Button>
          </form>
        )}
        <Button type="button" variant="link" className="self-start" onClick={onBack}>
          Înapoi la intrare
        </Button>
      </CardContent>
    </Card>
  )
}

export const LoginForm = ({ next, passwordSet }: { next: string; passwordSet: boolean }) => {
  const router = useRouter()
  const [mode, setMode] = useState<'login' | 'forgot'>('login')
  const [error, setError] = useState<string | null>(null)
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } })
  const { errors, isSubmitting, isSubmitSuccessful } = form.formState

  const submit = form.handleSubmit(async (values) => {
    setError(null)
    const result = await authClient.signIn.email({ email: values.email, password: values.password })
    if (result.error) {
      setError(authErrorMessage(result.error))
      return
    }
    router.replace(next)
    router.refresh()
  })

  if (mode === 'forgot') {
    return <ForgotPassword initialEmail={form.getValues('email')} onBack={() => setMode('login')} />
  }

  const busy = isSubmitting || (isSubmitSuccessful && !error)

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-[34px] leading-tight font-bold">Intră în cont</h1>
        <CardDescription>Cu emailul și parola ta. Contul ți-l face administratorul.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          {passwordSet ? (
            <Alert variant="success">
              <CircleCheck aria-hidden />
              <p>Parola e pusă. Intră cu ea.</p>
            </Alert>
          ) : null}
          {error ? (
            <Alert variant="error">
              <CircleAlert aria-hidden />
              <p>{error}</p>
            </Alert>
          ) : null}
          <Field id="email" label="Email" error={errors.email?.message}>
            <Input
              id="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              aria-invalid={Boolean(errors.email)}
              aria-describedby={describedBy('email', { error: errors.email })}
              {...form.register('email')}
            />
          </Field>
          <Field id="password" label="Parolă" error={errors.password?.message}>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={describedBy('password', { error: errors.password })}
              {...form.register('password')}
            />
          </Field>
          <Button type="submit" disabled={busy}>
            {busy ? 'Intru…' : 'Intră'}
          </Button>
          <Button type="button" variant="link" className="self-start" onClick={() => setMode('forgot')}>
            Am uitat parola
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
