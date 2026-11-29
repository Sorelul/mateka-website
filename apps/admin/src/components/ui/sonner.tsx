'use client'

import { Toaster as Sonner, type ToasterProps } from 'sonner'

/** Mesajele scurte de după o acțiune („Am salvat furnizorul.”), jos pe ecran. */
const Toaster = (props: ToasterProps) => (
  <Sonner
    position="bottom-center"
    closeButton
    toastOptions={{
      classNames: {
        toast: '!rounded-xl !border-line !bg-white !text-ink !text-base !font-sans',
        description: '!text-muted-foreground',
        error: '!border-destructive/40',
        success: '!border-success/40',
      },
    }}
    style={{ fontFamily: 'var(--font-barlow)' }}
    {...props}
  />
)

export { Toaster }
