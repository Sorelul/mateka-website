import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

/** Cardurile albe, cu margine fină și colțuri de 14 px. */
const Card = ({ className, ...props }: ComponentProps<'div'>) => (
  <div data-slot="card" className={cn('rounded-xl border border-line bg-card text-card-foreground', className)} {...props} />
)

const CardHeader = ({ className, ...props }: ComponentProps<'div'>) => (
  <div data-slot="card-header" className={cn('flex flex-col gap-1 px-5 pt-5 sm:px-7 sm:pt-7', className)} {...props} />
)

const CardTitle = ({ className, ...props }: ComponentProps<'h2'>) => (
  <h2 data-slot="card-title" className={cn('text-xl font-bold', className)} {...props} />
)

const CardDescription = ({ className, ...props }: ComponentProps<'p'>) => (
  <p data-slot="card-description" className={cn('text-base text-muted-foreground', className)} {...props} />
)

const CardContent = ({ className, ...props }: ComponentProps<'div'>) => (
  <div data-slot="card-content" className={cn('px-5 py-5 sm:px-7 sm:py-6', className)} {...props} />
)

const CardFooter = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-slot="card-footer"
    className={cn('flex flex-wrap items-center gap-3 border-t border-line px-5 py-4 sm:px-7', className)}
    {...props}
  />
)

export { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle }
