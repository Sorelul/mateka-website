import type { ReactNode } from 'react'

/** Paginile fără cont (intrare, parolă nouă): un singur card pe hârtie. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-sidebar px-5 py-4 text-paper">
        <p className="flex items-baseline gap-2">
          <span className="font-display text-[28px] leading-none font-bold tracking-[0.06em]">MATEKA</span>
          <span className="text-[15px] text-sidebar-muted">admin</span>
        </p>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center sm:py-16">
        <div className="w-full max-w-md">{children}</div>
      </main>
    </div>
  )
}
