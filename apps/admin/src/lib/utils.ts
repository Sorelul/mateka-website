import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

/** Clasele Tailwind, cu cele de la urmă câștigând (ca în shadcn/ui). */
export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs))
