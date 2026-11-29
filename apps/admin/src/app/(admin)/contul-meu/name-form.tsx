'use client'

import { ACCOUNT_CONFLICT, accountNameSchema, type AccountNameValues } from '@mateka/core/forms/account'
import { zodResolver } from '@hookform/resolvers/zod'
import { CircleAlert, RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { describedBy, Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { updateMyNameAction } from './actions'

/** Numele, cum apare colegilor (note, istoric, meniu). Emailul îl schimbă doar un administrator. */
export const NameForm = ({ name, email, version }: { name: string; email: string; version: number }) => {
  const router = useRouter()
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null)
  const form = useForm<AccountNameValues>({ resolver: zodResolver(accountNameSchema), defaultValues: { name } })
  const { errors, isSubmitting } = form.formState

  const submit = form.handleSubmit(async (values) => {
    setError(null)
    const result = await updateMyNameAction({ ...values, version })
    if (!result.ok) {
      if (result.error.fields?.name) form.setError('name', { message: result.error.fields.name }, { shouldFocus: true })
      setError({ message: result.error.message, conflict: result.error.message === ACCOUNT_CONFLICT })
      return
    }
    toast.success('Am salvat numele.')
    router.refresh()
  })

  return (
    <form onSubmit={submit} noValidate>
      <Card>
        <CardHeader>
          <CardTitle>Numele tău</CardTitle>
          <CardDescription>Așa te văd colegii în note, în istoric și în meniu.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          {error ? (
            <Alert variant={error.conflict ? 'warning' : 'error'}>
              <CircleAlert aria-hidden />
              <div className="flex flex-col items-start gap-2">
                <p>{error.message}</p>
                {error.conflict ? (
                  <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>
                    <RefreshCw aria-hidden />
                    Reîncarcă pagina
                  </Button>
                ) : null}
              </div>
            </Alert>
          ) : null}
          <Field id="account-name" label="Numele" error={errors.name?.message}>
            <Input
              id="account-name"
              autoComplete="name"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={describedBy('account-name', { error: errors.name })}
              {...form.register('name')}
            />
          </Field>
          <div className="flex flex-col gap-1">
            <p className="text-base font-semibold">Emailul cu care intri</p>
            <p className="text-base break-all">{email}</p>
            <p className="text-[15px] text-muted-foreground">Dacă trebuie schimbat, cere-i unui administrator.</p>
          </div>
        </CardContent>
        <CardFooter>
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? 'Salvez…' : 'Salvează numele'}
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
