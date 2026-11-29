/**
 * Cherestea pe site: tipurile, etichetele și formatarea (2,5 × 15 cm, 0,300 m³, „20 de bucăți”).
 * Doar afișare, folosită și în browser. Calculele (volumul rândului, rotunjirea, totalurile) au un singur
 * loc: `@mateka/core/forms/requests-math`.
 */

export const LUMBER_TYPES = [
  { value: 'scandura', label: 'Scândură' },
  { value: 'rigla', label: 'Riglă' },
  { value: 'sipca', label: 'Șipcă' },
  { value: 'dulap', label: 'Dulap' },
  { value: 'grinda', label: 'Grindă' },
] as const

export type LumberType = (typeof LUMBER_TYPES)[number]['value']

export const lumberTypeLabel = (value: string | null | undefined): string =>
  LUMBER_TYPES.find((type) => type.value === value)?.label ?? 'Cherestea'

const decimalFormatter = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 2 })
const volumeFormatter = new Intl.NumberFormat('ro-RO', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
})

export const formatDecimal = (value: number): string => decimalFormatter.format(value)

export const formatSection = (thicknessCm: number, widthCm: number): string =>
  `${formatDecimal(thicknessCm)} × ${formatDecimal(widthCm)} cm`

export const formatVolume = (volumeM3: number): string => `${volumeFormatter.format(volumeM3)} m³`

/**
 * „1 bucată”, „3 bucăți”, „20 de bucăți”: în română, de la 20 în sus (și la multipli de 100)
 * numeralul cere „de”.
 */
export const countLabel = (count: number, singular: string, plural: string): string => {
  if (count === 1) return `1 ${singular}`
  const lastTwoDigits = count % 100
  const needsDe = count >= 20 && (lastTwoDigits === 0 || lastTwoDigits >= 20)
  return `${count}${needsDe ? ' de ' : ' '}${plural}`
}
