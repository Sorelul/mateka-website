import type { Metadata } from 'next'

import { MovementPage } from '../movement-page'
import type { SearchParams } from '../read-filters'

export const metadata: Metadata = { title: 'Intrare marfă' }

export default async function StockReceiptPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  return MovementPage({ mode: 'intrare', params: await searchParams })
}
