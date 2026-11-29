import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

/** Un mesaj în pagină: ce s-a întâmplat și ce e de făcut. */
const alertVariants = cva('flex gap-3 rounded-lg border px-4 py-3 text-base [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0', {
  variants: {
    variant: {
      info: 'border-line bg-white text-foreground',
      warning: 'border-primary/30 bg-primary-soft text-ink',
      error: 'border-destructive/30 bg-destructive-soft text-ink [&>svg]:text-destructive',
      success: 'border-success/30 bg-success-soft text-ink [&>svg]:text-success',
    },
  },
  defaultVariants: { variant: 'info' },
})

const Alert = ({ className, variant, ...props }: ComponentProps<'div'> & VariantProps<typeof alertVariants>) => (
  <div data-slot="alert" role={variant === 'error' ? 'alert' : 'status'} className={cn(alertVariants({ variant }), className)} {...props} />
)

export { Alert }
