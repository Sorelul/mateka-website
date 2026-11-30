/**
 * Piese mici pentru ecranele de stoc, fără stare (merg și pe server, și în browser): semnele de pe un rând
 * („Sub minim”, „Stoc negativ — numără”, „Nenumărat încă”), felul mișcării și rândul de stoc al unui produs.
 */
import { formatVolume } from '@mateka/core/format'
import { formatLength } from '@mateka/core/forms/products'
import { formatStockQuantity, STOCK_FLAG_LABELS, STOCK_KIND_LABELS, type StockMovementKind } from '@mateka/core/forms/stock'
import type { StockItem, StockRow } from '@mateka/core/services/stock'
import type { ComponentProps, ReactNode } from 'react'

import { cn } from '@/lib/utils'

/** Lista de alegere nativă (merge bine cu tastatura și pe telefon), ca în restul adminului. */
export const selectClassName =
  'h-12 w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-80 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/15'

export const Select = ({ className, ...props }: ComponentProps<'select'>) => (
  <select className={cn(selectClassName, className)} {...props} />
)

type Tone = 'warning' | 'danger' | 'muted' | 'success' | 'info'

const TONES: Record<Tone, string> = {
  warning: 'bg-primary-soft text-primary-hover',
  danger: 'bg-destructive-soft text-destructive',
  muted: 'bg-[#eceae6] text-[#57534e]',
  success: 'bg-success-soft text-success',
  info: 'bg-[#e3edfb] text-[#1e40af]',
}

export const Chip = ({ tone, children, className }: { tone: Tone; children: ReactNode; className?: string }) => (
  <span
    className={cn(
      'inline-flex min-h-[26px] items-center rounded-full px-2.5 text-[13px] font-semibold whitespace-nowrap',
      TONES[tone],
      className,
    )}
  >
    {children}
  </span>
)

const KIND_TONES: Record<StockMovementKind, Tone> = {
  intrare: 'success',
  iesire: 'warning',
  inventar: 'info',
  anulare: 'muted',
}

export const KindChip = ({ kind }: { kind: StockMovementKind }) => <Chip tone={KIND_TONES[kind]}>{STOCK_KIND_LABELS[kind]}</Chip>

/** Semnele unui rând de stoc. Un produs scos din vânzare nu mai cere numărare. */
export const RowFlags = ({ row, archivedProduct }: { row: StockRow; archivedProduct: boolean }) => (
  <>
    {row.negative ? <Chip tone="danger">{STOCK_FLAG_LABELS.negative}</Chip> : null}
    {row.underMinimum ? <Chip tone="warning">{STOCK_FLAG_LABELS.underMinimum}</Chip> : null}
    {!row.counted && !row.lengthArchived && !archivedProduct ? <Chip tone="muted">{STOCK_FLAG_LABELS.uncounted}</Chip> : null}
    {row.lengthArchived ? <Chip tone="muted">Lungime scoasă de la produs</Chip> : null}
  </>
)

/** Stocul unui rând: „20 buc.”; fără nicio mișcare, „—” (nu se știe încă). */
export const rowQuantity = (row: StockRow, item: Pick<StockItem, 'unit'>): string =>
  row.hasMovements ? formatStockQuantity(row.quantity, item.unit) : '—'

/** Totalul unui produs: „120 buc. · 2,400 m³”. */
export const itemTotal = (item: StockItem): string => {
  const quantity = formatStockQuantity(item.total.quantity, item.unit)
  return item.kind === 'lumber' && item.total.volumeM3 !== null ? `${quantity} · ${formatVolume(item.total.volumeM3)}` : quantity
}

/** Totalul are rost la cherestea cu mai multe lungimi, dintre care cel puțin una are mișcări. */
export const showTotal = (item: StockItem): boolean =>
  item.kind === 'lumber' && item.rows.length > 1 && item.rows.some((row) => row.hasMovements)

/** „4 m” sau nimic. */
export const lengthLabel = (lengthM: number | null): string => (lengthM === null ? '' : formatLength(lengthM))

/** Rândurile de stoc ale unui produs, ca listă (merge la fel pe telefon și pe ecran mare). */
export const StockRows = ({
  item,
  renderMinimum,
}: {
  item: StockItem
  /** Pe pagina produsului, minimul se poate schimba pe loc. */
  renderMinimum?: (row: StockRow) => ReactNode
}) => {
  if (item.rows.length === 0) {
    return (
      <p className="text-[15px] text-muted-foreground">
        Nu are lungimi. Adaugă lungimile la produs (Produse) ca să-i ții stocul.
      </p>
    )
  }
  return (
    <ul className="flex flex-col divide-y divide-line">
      {item.rows.map((row) => (
        <li key={row.lengthId ?? 'fara-lungime'} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-2.5 first:pt-0 last:pb-0">
          {item.kind === 'lumber' ? (
            <span className="w-14 shrink-0 text-base font-semibold tabular-nums">{lengthLabel(row.lengthM)}</span>
          ) : null}
          <span className={cn('min-w-20 text-base font-semibold tabular-nums', row.negative && 'text-destructive')}>
            {rowQuantity(row, item)}
          </span>
          {row.volumeM3 !== null && row.hasMovements ? (
            <span className="text-[15px] text-muted-foreground tabular-nums">{formatVolume(row.volumeM3)}</span>
          ) : null}
          {renderMinimum ? (
            renderMinimum(row)
          ) : row.minimum ? (
            <span className="text-[15px] text-text-2">minim {formatStockQuantity(row.minimum.quantity, item.unit)}</span>
          ) : null}
          <span className="flex flex-wrap gap-1.5">
            <RowFlags row={row} archivedProduct={item.archived} />
          </span>
        </li>
      ))}
    </ul>
  )
}
