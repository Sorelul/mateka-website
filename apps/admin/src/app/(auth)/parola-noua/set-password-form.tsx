'use client'

import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { authClient, authErrorMessage } from '@/lib/auth-client'

const MIN_LENGTH = 10

const schema = z
  .object({
    password: z
      .string()
      .min(MIN_LENGTH, `Parola trebuie să aibă cel puțin ${MIN_LENGTH} caractere.`)
      .max(128, 'Parola e prea lungă: cel mult 128 de caractere.'),
    repeat: z.string().min(1, 'Scrie parola încă o dată.'),
  })
  .refine((values) => values.password === values.repeat, {
    path: ['repeat'],
    error: 'Cele două parole nu sunt la fel. Scrie-le din nou.',
  })

type Values = z.infer<typeof schema>

export const SetPasswordForm = ({ token }: { token: string }) => {
  const router = useRouter()
  const [error, setError] = useState<{ message: string; expired: boolean } | null>(null)
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { password: '', repeat: '' } })
  const { errors, isSubmitting } = form.formState

  // Codul din link rămâne doar în pagină: îl scoatem din adresă (istoric, capturi de ecran, „Copiază linkul”).
  useEffect(() => {
    window.history.replaceState(window.history.state, '', window.location.pathname)
  }, [])

  const submit = form.handleSubmit(async (values) => {
    setError(null)
    const result = await authClient.resetPassword({ newPassword: values.password, token })
    if (result.error) {
      setError({ message: authErrorMessage(result.error, 'reset'), expired: result.error.code === 'INVALID_TOKEN' })
      return
    }
    router.replace('/login?parola=pusa')
  })

  return (
    <Card>
      <CardHeader>
        <h1 className="font-display text-[34px] leading-tight font-bold">Pune-ți parola</h1>
        <CardDescription>
          Cel puțin {MIN_LENGTH} caractere. Mai ușor de ținut minte: câteva cuvinte legate, de exemplu „scândură verde
          la poartă”.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} noValidate className="flex flex-col gap-5">
          {error ? (
            <Alert variant="error">
              <CircleAlert aria-hidden />
              <div className="flex flex-col gap-1">
                <p>{error.message}</p>
                {error.expired ? (
                  <Link href="/login" className="font-semibold text-primary-hover underline underline-offset-4">
                    Cere un link nou
                  </Link>
                ) : null}
              </div>
            </Alert>
          ) : null}
          <Field id="password" label="Parola nouă" error={errors.password?.message}>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={describedBy('password', { error: errors.password })}
              {...form.register('password')}
            />
          </Field>
          <Field id="repeat" label="Scrie-o încă o dată" error={errors.repeat?.message}>
            <Input
              id="repeat"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.repeat)}
              aria-describedby={describedBy('repeat', { error: errors.repeat })}
              {...form.register('repeat')}
            />
          </Field>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Salvez parola…' : 'Salvează parola'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
