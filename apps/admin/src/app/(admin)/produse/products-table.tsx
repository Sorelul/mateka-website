'use client'

/**
 * Lista produselor, cu TanStack Table v9 (`useTable`, `tableFeatures`): tabel pe ecran mare, carduri pe
 * telefon, din aceleași rânduri. Coloanele: poza, numele, categoria, prețul (sau „Cere ofertă”), „Îl aveți?”.
 */
import { availabilityText, priceText } from '@mateka/core/forms/products'
import type { ProductListItem } from '@mateka/core/services/products'
import { createColumnHelper, tableFeatures, useTable } from '@tanstack/react-table'
import { ChevronRight, ImageOff } from 'lucide-react'
import Link from 'next/link'

import { Card } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { cn } from '@/lib/utils'

const features = tableFeatures({})
const helper = createColumnHelper<typeof features, ProductListItem>()

const Thumb = ({ product, size }: { product: ProductListItem; size: 'sm' | 'lg' }) => (
  <span
    className={cn(
      'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#ECE8E0] text-muted-foreground',
      size === 'sm' ? 'size-12' : 'size-16',
    )}
  >
    {product.imageFileId ? (
      // Pozele vin prin /poze/[id] (doar pentru colegi în cont): fără next/image.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={`/poze/${product.imageFileId}`} alt="" loading="lazy" className="size-full object-cover" />
    ) : (
      <ImageOff aria-hidden className="size-5" />
    )}
  </span>
)

/** Bulinele de lângă nume: ascuns, scos din vânzare, cherestea. */
const Badges = ({ product }: { product: ProductListItem }) => (
  <span className="flex flex-wrap gap-1.5">
    {product.kind === 'lumber' ? (
      <span className="rounded-full bg-paper px-2 py-0.5 text-[13px] font-semibold text-text-2">Cherestea</span>
    ) : null}
    {product.archived ? (
      <span className="rounded-full bg-ink px-2 py-0.5 text-[13px] font-semibold text-white">Scos din vânzare</span>
    ) : !product.published ? (
      <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[13px] font-semibold text-primary-hover">
        Nu se vede pe site
      </span>
    ) : null}
  </span>
)

const Price = ({ product }: { product: ProductListItem }) => {
  const shown = priceText(product)
  return shown ? (
    <span className="tabular-nums">{shown}</span>
  ) : (
    <span className="text-muted-foreground">Cere ofertă</span>
  )
}

const columns = helper.columns([
  helper.accessor('imageFileId', {
    header: () => <span className="sr-only">Poza</span>,
    cell: (info) => <Thumb product={info.row.original} size="sm" />,
  }),
  helper.accessor('title', {
    header: 'Nume',
    cell: (info) => (
      <span className="flex flex-col gap-1">
        <Link
          href={`/produse/${info.row.original.id}`}
          className="font-semibold text-ink underline-offset-4 hover:underline focus-visible:rounded focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          {info.getValue()}
        </Link>
        {/* Pe ecran mai îngust, categoria stă aici (coloana ei e ascunsă). */}
        <span className="text-sm text-muted-foreground lg:hidden">
          {info.row.original.categoryLabel ?? 'Fără categorie'}
        </span>
        <Badges product={info.row.original} />
      </span>
    ),
  }),
  helper.accessor('categoryLabel', {
    header: 'Categoria',
    cell: (info) => info.getValue() ?? <span className="text-muted-foreground">Fără categorie</span>,
  }),
  helper.accessor('priceBani', {
    header: 'Preț',
    cell: (info) => <Price product={info.row.original} />,
  }),
  helper.accessor('availability', {
    header: 'Îl aveți?',
    cell: (info) => availabilityText(info.getValue(), info.row.original.leadTimeDays),
  }),
])

/** Prețul și „Îl aveți?” stau pe un rând; numele (și categoria) se îngustează primele. */
const HEAD_CLASS: Record<string, string | undefined> = { categoryLabel: 'hidden lg:table-cell' }

const CELL_CLASS: Record<string, string | undefined> = {
  imageFileId: 'w-16 py-2 pr-0',
  title: 'min-w-[11rem]',
  categoryLabel: 'hidden lg:table-cell',
  priceBani: 'whitespace-nowrap',
  availability: 'whitespace-nowrap',
}

export const ProductsTable = ({ rows }: { rows: ProductListItem[] }) => {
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
                  <TableHead key={header.id} className={HEAD_CLASS[header.column.id]}>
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
                  <TableCell key={cell.id} className={CELL_CLASS[cell.column.id]}>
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
          const product = row.original
          return (
            <li key={row.id}>
              <Link
                href={`/produse/${product.id}`}
                className="flex items-center gap-3 rounded-xl border border-line bg-white p-3.5 focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <Thumb product={product} size="lg" />
                <span className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="text-lg leading-snug font-semibold">{product.title}</span>
                  <span className="text-[15px] text-text-2">
                    <Price product={product} /> · {availabilityText(product.availability, product.leadTimeDays)}
                  </span>
                  <span className="truncate text-sm text-muted-foreground">{product.categoryLabel ?? 'Fără categorie'}</span>
                  <Badges product={product} />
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
