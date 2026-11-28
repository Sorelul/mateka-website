/**
 * Cherestea: tipuri, formatare și calcul de volum.
 * Folosit atât în admin/server (validare, recalculare) cât și în client (lista de cherestea).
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

/** Volumul unei bucăți, în m³. Dimensiunile vin în cm (secțiune) și m (lungime). */
export const pieceVolumeM3 = (thicknessCm: number, widthCm: number, lengthM: number): number =>
  (thicknessCm / 100) * (widthCm / 100) * lengthM

/** Rotunjire la 4 zecimale, ca să nu salvăm erori de virgulă mobilă (0,30000000000000004). */
export const roundVolume = (volumeM3: number): number => Math.round(volumeM3 * 10_000) / 10_000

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
