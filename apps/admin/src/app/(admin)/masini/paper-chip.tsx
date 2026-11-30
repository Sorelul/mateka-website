/**
 * Bulina unui act: roșu = a expirat, galben = expiră în cel mult 30 de zile, verde = în regulă,
 * gri = lipsește. Culoarea nu e singurul semn: textul spune și el („a expirat de 3 zile”), plus iconița.
 */
import type { ChipState, PaperChip as PaperChipData } from '@mateka/core/forms/fleet'
import { CircleAlert, CircleCheck, CircleDashed, Clock, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export const CHIP_STYLES: Record<ChipState, { className: string; icon: LucideIcon }> = {
  expired: { className: 'bg-destructive-soft text-destructive border-destructive/25', icon: CircleAlert },
  soon: { className: 'bg-[#fdf1d6] text-[#7a4b00] border-[#e9c46a]', icon: Clock },
  ok: { className: 'bg-success-soft text-success border-success/20', icon: CircleCheck },
  missing: { className: 'bg-[#eceae6] text-[#57534e] border-[#d9d4cb]', icon: CircleDashed },
}

/** „ITP până la 12.03.2027”, iar la cele expirate sau aproape: „ · a expirat de 3 zile”. */
export const chipText = (chip: Pick<PaperChipData, 'state' | 'text' | 'when'>): string =>
  chip.state === 'expired' || chip.state === 'soon' ? `${chip.text} · ${chip.when}` : chip.text

export const PaperChip = ({ state, children, className }: { state: ChipState; children: ReactNode; className?: string }) => {
  const style = CHIP_STYLES[state]
  const Icon = style.icon
  return (
    <span
      className={cn(
        'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[14px] leading-tight font-semibold',
        style.className,
        className,
      )}
    >
      <Icon aria-hidden className="size-4 shrink-0" />
      <span>{children}</span>
    </span>
  )
}
