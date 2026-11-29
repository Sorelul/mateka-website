'use client'

/**
 * Lista furnizorilor, cu TanStack Table v9 (`useTable`, `tableFeatures`): tabel pe ecran mare,
 * carduri pe telefon, din aceleași rânduri.
 */
import { countRo } from '@mateka/core/format'
import { displayWebsite, IMPORT_SOURCE_LABELS } from '@mateka/core/forms/suppliers'
import type { SupplierListItem } from '@mateka/core/services/suppliers'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { ChevronRight } from 'lucide-react'
import Link from 'next/link'

import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, SupplierListItem>()

const firstLine = (value: string | null) => (value ?? '').split('\n')[0]?.trim() ?? ''

const productsLabel = (count: number) => (count === 0 ? 'Niciun produs' : countRo(count, 'Un produs', 'produse'))

const columns = helper.columns([
  helper.accessor('name', {
    header: 'Nume',
    cell: (info) => (
      <Link
        href={`/furnizori/${info.row.original.id}`}
        className="font-semibold text-ink underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
      >
        {info.getValue()}
      </Link>
    ),
  }),
  helper.accessor('importSource', {
    header: 'De unde vin produsele',
    cell: (info) => IMPORT_SOURCE_LABELS[info.getValue()].label,
  }),
  helper.accessor('productCount', {
    header: 'Produse',
    cell: (info) => <span className="tabular-nums">{productsLabel(info.getValue())}</span>,
  }),
  helper.accessor('contact', {
    header: 'Contact',
    cell: (info) => <span className="line-clamp-1 text-text-2">{firstLine(info.getValue()) || '—'}</span>,
  }),
  helper.accessor('website', {
    header: 'Site',
    cell: (info) => {
      const url = info.getValue()
      return url ? (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary-hover underline-offset-4 hover:underline"
        >
          {displayWebsite(url)}
        </a>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    },
  }),
])

export const SuppliersTable = ({ rows }: { rows: SupplierListItem[] }) => {
  const table = useTable({ features, columns, data: rows })
  const rowModel = table.getRowModel().rows

  return (
    <>
      <Card className="hidden overflow-hidden md:block">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id} className="hover:bg-transparent">
                {group.headers.map((header) => (
                  <TableHead key={header.id}>
                    {header.isPlaceholder ? null : <table.FlexRender header={header} />}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rowModel.map((row) => (
              <TableRow key={row.id}>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id} className="min-h-12">
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Card>

      <ul className="flex flex-col gap-3 md:hidden">
        {rowModel.map((row) => {
          const supplier = row.original
          return (
            <li key={row.id}>
              <Link
                href={`/furnizori/${supplier.id}`}
                className="flex items-center gap-3 rounded-xl border border-line bg-white p-4 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-lg font-semibold">{supplier.name}</span>
                  <span className="text-[15px] text-text-2">
                    {IMPORT_SOURCE_LABELS[supplier.importSource].label} · {productsLabel(supplier.productCount)}
                  </span>
                  {supplier.contact ? (
                    <span className="truncate text-sm text-muted-foreground">{firstLine(supplier.contact)}</span>
                  ) : null}
                </span>
                <ChevronRight aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          )
        })}
      </ul>
    </>
  )
}
