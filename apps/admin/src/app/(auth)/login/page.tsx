import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { safeReturn } from '@/lib/safe-return'
import { getActor } from '@/lib/session'

import { LoginForm } from './login-form'

export const metadata: Metadata = { title: 'Intră în cont' }

type Props = { searchParams: Promise<{ inapoi?: string | string[]; parola?: string }> }

export default async function LoginPage({ searchParams }: Props) {
  const { inapoi, parola } = await searchParams
  const next = safeReturn(Array.isArray(inapoi) ? inapoi[0] : inapoi)
  if (await getActor()) redirect(next)
  return <LoginForm next={next} passwordSet={parola === 'pusa'} />
}
