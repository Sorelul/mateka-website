import { QUOTE_STAGE_LABELS, type QuoteStage } from '@mateka/core/forms/requests'

import { cn } from '@/lib/utils'

/** Culorile pașilor, ca în ecranele aprobate. */
export const STAGE_CHIP_CLASSES: Record<QuoteStage, string> = {
  sunat: 'bg-primary-soft text-primary-hover',
  oferta: 'bg-[#e3edfb] text-[#1e40af]',
  asteapta: 'bg-[#eee9f8] text-[#5b21b6]',
  castigata: 'bg-success-soft text-success',
  pierduta: 'bg-[#eceae6] text-[#57534e]',
}

/** „De trimis oferta” e mai scurt în listă decât „Am vorbit, trimit oferta”. */
const SHORT_LABELS: Partial<Record<QuoteStage, string>> = { oferta: 'De trimis oferta' }

export const StageChip = ({ stage, className }: { stage: QuoteStage; className?: string }) => (
  <span
    className={cn(
      'inline-flex min-h-[26px] items-center rounded-full px-2.5 text-[13px] font-semibold whitespace-nowrap',
      STAGE_CHIP_CLASSES[stage],
      className,
    )}
  >
    {SHORT_LABELS[stage] ?? QUOTE_STAGE_LABELS[stage]}
  </span>
)
