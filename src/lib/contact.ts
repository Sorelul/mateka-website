/** „0722 523 308” → „+40722523308”. Acceptă și numere deja în format internațional. */
export const toE164 = (phone: string): string => {
  const digits = phone.replace(/\D/g, '')
  if (digits.startsWith('40')) return `+${digits}`
  if (digits.startsWith('0')) return `+40${digits.slice(1)}`
  return `+${digits}`
}

export const telHref = (phone: string): string => `tel:${toE164(phone)}`

export const whatsappHref = (phone: string): string => `https://wa.me/${toE164(phone).slice(1)}`
