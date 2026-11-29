'use client'

/**
 * Lista clienților, cu TanStack Table v9 (`useTable`, `tableFeatures`): tabel pe ecran mare, carduri pe
 * telefon, din aceleași rânduri. `now` vine de pe server, ca datele să arate la fel la prima afișare.
 * Fără „Vede” la Cereri, coloanele „Cereri” și „Ultima cerere” lipsesc (serviciul nici nu le trimite).
 */
import { countRo, formatWhen } from '@mateka/core/format'
import { CUSTOMER_KIND_LABELS } from '@mateka/core/forms/customers'
import type { CustomerListItem } from '@mateka/core/services/customers'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { ChevronRight, TriangleAlert } from 'lucide-react'
import Link from 'next/link'

import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, CustomerListItem>()

const requestsLabel = (count: number) => (count === 0 ? 'Nicio cerere' : countRo(count, 'O cerere', 'cereri'))

const ReviewBadge = ({ count }: { count: number | null }) =>
  count ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-0.5 text-sm font-semibold text-primary-hover">
      <TriangleAlert aria-hidden className="size-4" />
      {count === 1 ? 'O cerere de verificat' : `${count} de verificat`}
    </span>
  ) : null

const subtitle = (customer: CustomerListItem) =>
  [customer.kind === 'person' ? null : CUSTOMER_KIND_LABELS[customer.kind], customer.company].filter(Boolean).join(' · ')

const columnsFor = (now: Date, seesRequests: boolean) => {
  const columns = [
    helper.accessor('name', {
      header: 'Nume',
      cell: (info) => {
        const customer = info.row.original
        const extra = subtitle(customer)
        return (
          <span className="flex flex-col gap-0.5">
            <Link
              href={`/clienti/${customer.id}`}
              className="font-semibold text-ink underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              {info.getValue()}
            </Link>
            {extra ? <span className="text-sm text-muted-foreground">{extra}</span> : null}
          </span>
        )
      },
    }),
    helper.accessor('primaryPhone', {
      header: 'Telefon',
      cell: (info) => <span className="tabular-nums">{info.getValue() ?? <span className="text-muted-foreground">—</span>}</span>,
    }),
  ]
  if (!seesRequests) return helper.columns(columns)
  return helper.columns([
    ...columns,
    helper.accessor('requestCount', {
      header: 'Cereri',
      cell: (info) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="tabular-nums">{requestsLabel(info.getValue() ?? 0)}</span>
          <ReviewBadge count={info.row.original.reviewCount} />
        </span>
      ),
    }),
    helper.accessor('lastRequestAt', {
      header: 'Ultima cerere',
      cell: (info) => {
        const value = info.getValue()
        return value ? formatWhen(new Date(value), now) : <span className="text-muted-foreground">—</span>
      },
    }),
  ])
}

export const CustomersTable = ({ rows, now, seesRequests }: { rows: CustomerListItem[]; now: string; seesRequests: boolean }) => {
  const at = new Date(now)
  const table = useTable({ features, columns: columnsFor(at, seesRequests), data: rows })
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
          const customer = row.original
          const extra = subtitle(customer)
          return (
            <li key={row.id}>
              <Link
                href={`/clienti/${customer.id}`}
                className="flex items-center gap-3 rounded-xl border border-line bg-white p-4 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-lg font-semibold">{customer.name}</span>
                  {extra ? <span className="truncate text-sm text-muted-foreground">{extra}</span> : null}
                  {customer.primaryPhone ? (
                    <span className="text-[17px] tabular-nums">{customer.primaryPhone}</span>
                  ) : null}
                  {customer.requestCount !== null ? (
                    <span className="text-[15px] text-text-2">
                      {requestsLabel(customer.requestCount)}
                      {customer.lastRequestAt ? ` · ultima ${formatWhen(new Date(customer.lastRequestAt), at)}` : ''}
                    </span>
                  ) : null}
                  <ReviewBadge count={customer.reviewCount} />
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
