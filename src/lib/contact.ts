/**
 * Un număr românesc sau internațional în formatul +40722523308. Acceptă: „0722 523 308”,
 * „+40 722 523 308”, „0040722523308”, „722 523 308” (fără 0) și numere străine cu + sau 00.
 */
export const toE164 = (phone: string): string => {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('00')) return `+${digits.slice(2)}`
  if (digits.startsWith('40') && digits.length === 11) return `+${digits}`
  if (digits.startsWith('0')) return `+40${digits.slice(1)}`
  if (digits.length === 9) return `+40${digits}`
  return `+${digits}`
}

export const telHref = (phone: string): string => `tel:${toE164(phone)}`

export const whatsappHref = (phone: string): string => `https://wa.me/${toE164(phone).slice(1)}`
