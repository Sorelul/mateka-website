'use client'

import { useSearchParams } from 'next/navigation'
import { Suspense, type ComponentProps } from 'react'

import { CatalogBrowser } from './CatalogBrowser'

type Props = Omit<ComponentProps<typeof CatalogBrowser>, 'params'>

function WithParams(props: Props) {
  const params = useSearchParams()
  return <CatalogBrowser {...props} params={new URLSearchParams(params.toString())} />
}

/**
 * Catalogul cu căutarea și filtrele din adresă (?q=…). Paginile rămân statice (ISR): pe server se
 * randează lista completă, fără parametri (bună și pentru Google), iar în browser se aplică adresa.
 */
export function CatalogBrowserFromUrl(props: Props) {
  return (
    <Suspense fallback={<CatalogBrowser {...props} />}>
      <WithParams {...props} />
    </Suspense>
  )
}
