'use client'

/** Kilometrii de acum (orele, la stivuitor): ce scrie acum și când s-au scris, plus căsuța pentru cei noi. */
import { formatKm, kmFormSchema, kmLabel, type KmFormValues, type VehicleKind } from '@mateka/core/forms/fleet'
import { zodResolver } from '@hookform/resolvers/zod'
import { Gauge } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { describedBy } from '@/components/ui/field'
import { Input } from '@/components/ui/input'

import { updateVehicleKmAction } from '../actions'

export const KmCard = ({
  vehicleId,
  version,
  kind,
  km,
  updatedText,
  canUpdate,
}: {
  vehicleId: number
  version: number
  kind: VehicleKind
  km: number | null
  /** „acum 3 zile”, calculat pe server; null dacă nu s-au scris niciodată. */
  updatedText: string | null
  canUpdate: boolean
}) => {
  const router = useRouter()
  const form = useForm<KmFormValues>({ resolver: zodResolver(kmFormSchema), defaultValues: { km: '' } })
  const { errors, isSubmitting } = form.formState
  const hint = kind === 'stivuitor' ? 'Câte ore arată acum.' : 'Câți kilometri arată acum la bord.'

  const submit = form.handleSubmit(async (values) => {
    const result = await updateVehicleKmAction({ ...values, id: vehicleId, version })
    if (!result.ok) {
      if (result.error.fields?.km) form.setError('km', { message: result.error.fields.km }, { shouldFocus: true })
      else toast.error(result.error.message)
      if (result.error.code === 'conflict' || result.error.code === 'not_found') router.refresh()
      return
    }
    toast.success(kind === 'stivuitor' ? 'Am scris orele.' : 'Am scris kilometrii.')
    form.reset({ km: '' })
    router.refresh()
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Gauge aria-hidden className="size-5 text-muted-foreground" />
          {kmLabel(kind)}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4 pt-3 sm:pt-3">
        {km === null ? (
          <p className="text-base text-text-2">Încă nu i-a scris nimeni.</p>
        ) : (
          <p className="flex flex-col">
            <span className="font-display text-[32px] leading-tight font-bold tabular-nums">{formatKm(km, kind)}</span>
            {updatedText ? <span className="text-[15px] text-muted-foreground">scris {updatedText}</span> : null}
          </p>
        )}
        {canUpdate ? (
          <form onSubmit={submit} noValidate className="flex flex-col gap-2">
            <label htmlFor="km-now" className="text-base font-semibold">
              {kind === 'stivuitor' ? 'Orele de acum' : 'Kilometrii de acum'}
            </label>
            <p id="km-now-hint" className="-mt-1 text-[15px] text-muted-foreground">
              {hint}
            </p>
            <div className="flex flex-wrap gap-3">
              <Input
                id="km-now"
                inputMode="numeric"
                autoComplete="off"
                className="w-44"
                aria-invalid={Boolean(errors.km)}
                aria-describedby={describedBy('km-now', { hint: true, error: errors.km })}
                {...form.register('km')}
              />
              <Button type="submit" variant="outline" disabled={isSubmitting}>
                {isSubmitting ? 'Salvez…' : 'Salvează'}
              </Button>
            </div>
            {errors.km ? (
              <p id="km-now-error" className="text-[15px] font-medium text-destructive">
                {errors.km.message}
              </p>
            ) : null}
          </form>
        ) : null}
      </CardContent>
    </Card>
  )
}
