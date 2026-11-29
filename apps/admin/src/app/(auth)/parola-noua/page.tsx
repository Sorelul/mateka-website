/**
 * Parola nouă: aici ajunge linkul din email (cont nou sau parolă uitată). Better Auth verifică
 * întâi codul (/api/auth/reset-password/<cod>) și trimite aici cu `?token=` sau, dacă linkul
 * a expirat ori a fost folosit, cu `?error=INVALID_TOKEN`.
 */
import { CircleAlert } from 'lucide-react'
import type { Metadata } from 'next'
import Link from 'next/link'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'

import { SetPasswordForm } from './set-password-form'

export const metadata: Metadata = { title: 'Parolă nouă' }

type Props = { searchParams: Promise<{ token?: string; error?: string }> }

export default async function SetPasswordPage({ searchParams }: Props) {
  const { token, error } = await searchParams

  if (!token || error) {
    return (
      <Card>
        <CardHeader>
          <h1 className="font-display text-[34px] leading-tight font-bold">Linkul nu mai e bun</h1>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Alert variant="warning">
            <CircleAlert aria-hidden />
            <p>
              Linkul a expirat (e bun 24 de ore) sau a fost deja folosit. Cere unul nou: din pagina de intrare, la „Am
              uitat parola”, sau de la administrator, dacă ești coleg nou.
            </p>
          </Alert>
          <Button asChild variant="ink">
            <Link href="/login">La pagina de intrare</Link>
          </Button>
        </CardContent>
      </Card>
    )
  }

  return <SetPasswordForm token={token} />
}
