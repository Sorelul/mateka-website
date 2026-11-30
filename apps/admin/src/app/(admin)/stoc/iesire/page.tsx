import type { Metadata } from 'next'

import { MovementPage } from '../movement-page'
import type { SearchParams } from '../read-filters'

export const metadata: Metadata = { title: 'Ieșire' }

export default async function StockIssuePage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return MovementPage({ mode: 'iesire', params: await searchParams })
}
