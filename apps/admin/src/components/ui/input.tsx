import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

const Input = ({ className, type = 'text', ...props }: ComponentProps<'input'>) => (
  <input
    type={type}
    data-slot="input"
    className={cn(
      'h-12 w-full min-w-0 rounded-lg border border-input bg-white px-3.5 text-base text-foreground transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15 read-only:bg-muted',
      className,
    )}
    {...props}
  />
)

export { Input }
