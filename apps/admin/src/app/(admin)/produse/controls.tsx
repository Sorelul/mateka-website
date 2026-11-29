'use client'

/**
 * Piese mici pentru formularele de catalog (produse, categorii, mărci): lista de alegere, cardurile
 * cu bulină, comutatorul „Se vede pe site” și rândul care spune de ce un buton e oprit.
 */
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Ca `Input`, pentru `<select>` nativ (merge bine cu tastatura și pe telefon). */
export const selectClassName =
  'h-12 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-80 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15'

export const Select = ({ className, ...props }: ComponentProps<'select'>) => (
  <select className={cn(selectClassName, className)} {...props} />
)

/** Un card cu bulină (radio), ca în ecranele aprobate: chenar gros pe cel ales. */
export const ChoiceCard = ({
  children,
  hint,
  className,
  disabled,
  ...input
}: Omit<ComponentProps<'input'>, 'type' | 'children'> & { children: ReactNode; hint?: ReactNode }) => (
  <label
    className={cn(
      'flex min-h-12 cursor-pointer items-center gap-3 rounded-[10px] border border-input bg-white px-3.5 py-2.5 text-base has-checked:border-2 has-checked:border-ink has-checked:font-semibold has-focus-visible:ring-3 has-focus-visible:ring-ring/30',
      disabled && 'cursor-default opacity-80',
      className,
    )}
  >
    <input type="radio" disabled={disabled} className="size-5 shrink-0 accent-ink" {...input} />
    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="flex flex-wrap items-center gap-2">{children}</span>
      {hint ? <span className="text-[15px] font-normal text-text-2">{hint}</span> : null}
    </span>
  </label>
)

/** Comutatorul (switch) „Se vede pe site”: verde pornit, gri oprit; eticheta stă lângă el. */
export const Switch = ({
  checked,
  onChange,
  labelId,
  disabled,
  describedBy,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
  labelId: string
  disabled?: boolean
  describedBy?: string
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-labelledby={labelId}
    aria-describedby={describedBy}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={cn(
      'relative inline-flex h-[30px] w-[52px] shrink-0 items-center rounded-full p-[3px] transition-colors focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60',
      checked ? 'bg-success' : 'bg-line-strong',
    )}
  >
    <span
      aria-hidden
      className={cn(
        'size-6 rounded-full bg-white shadow-sm transition-transform motion-reduce:transition-none',
        checked ? 'translate-x-[22px]' : 'translate-x-0',
      )}
    />
  </button>
)

/** De ce un buton e oprit, legat de el prin `aria-describedby`. */
export const DisabledReason = ({ id, children, className }: { id: string; children: ReactNode; className?: string }) => (
  <p id={id} className={cn('text-[15px] text-muted-foreground', className)}>
    {children}
  </p>
)

/** Mesajul de sub un câmp. */
export const FieldError = ({ id, message }: { id: string; message?: string }) =>
  message ? (
    <p id={id} className="text-[15px] font-medium text-destructive">
      {message}
    </p>
  ) : null
