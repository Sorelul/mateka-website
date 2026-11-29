import type { ReactNode } from 'react'

import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

/**
 * Un câmp de formular: eticheta, explicația de sub ea și mesajul de eroare, legate de control prin
 * `aria-describedby` (controlul primește `describedBy` de aici).
 */
export const fieldIds = (id: string) => ({ hint: `${id}-hint`, error: `${id}-error` })

export const describedBy = (id: string, { hint, error }: { hint?: unknown; error?: unknown }): string | undefined =>
  [hint ? fieldIds(id).hint : null, error ? fieldIds(id).error : null].filter(Boolean).join(' ') || undefined

type FieldProps = {
  id: string
  label: string
  hint?: string
  error?: string
  optional?: boolean
  className?: string
  children: ReactNode
}

export const Field = ({ id, label, hint, error, optional, className, children }: FieldProps) => (
  <div className={cn('flex flex-col gap-2', className)}>
    <Label htmlFor={id}>
      {label}
      {optional ? <span className="ml-1.5 font-normal text-muted-foreground">(dacă vrei)</span> : null}
    </Label>
    {hint ? (
      <p id={fieldIds(id).hint} className="-mt-1 text-[15px] text-muted-foreground">
        {hint}
      </p>
    ) : null}
    {children}
    {error ? (
      <p id={fieldIds(id).error} className="text-[15px] font-medium text-destructive">
        {error}
      </p>
    ) : null}
  </div>
)
