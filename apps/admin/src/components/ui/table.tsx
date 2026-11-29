import type { ComponentProps } from 'react'

import { cn } from '@/lib/utils'

const Table = ({ className, ...props }: ComponentProps<'table'>) => (
  <div data-slot="table-container" className="relative w-full overflow-x-auto">
    <table data-slot="table" className={cn('w-full caption-bottom text-base', className)} {...props} />
  </div>
)

const TableHeader = ({ className, ...props }: ComponentProps<'thead'>) => (
  <thead data-slot="table-header" className={cn('[&_tr]:border-b', className)} {...props} />
)

const TableBody = ({ className, ...props }: ComponentProps<'tbody'>) => (
  <tbody data-slot="table-body" className={cn('[&_tr:last-child]:border-0', className)} {...props} />
)

const TableRow = ({ className, ...props }: ComponentProps<'tr'>) => (
  <tr
    data-slot="table-row"
    className={cn('border-b border-line transition-colors hover:bg-paper/60', className)}
    {...props}
  />
)

const TableHead = ({ className, ...props }: ComponentProps<'th'>) => (
  <th
    data-slot="table-head"
    className={cn(
      'h-11 px-4 text-left align-middle text-sm font-semibold whitespace-nowrap text-muted-foreground',
      className,
    )}
    {...props}
  />
)

const TableCell = ({ className, ...props }: ComponentProps<'td'>) => (
  <td data-slot="table-cell" className={cn('px-4 py-3 align-middle', className)} {...props} />
)

export { Table, TableBody, TableCell, TableHead, TableHeader, TableRow }
