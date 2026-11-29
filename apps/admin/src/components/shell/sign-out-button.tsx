'use client'

import { LogOut } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { authClient } from '@/lib/auth-client'

export const SignOutButton = ({
  className,
  variant = 'ghost',
}: {
  className?: string
  variant?: 'ghost' | 'outline'
}) => {
  const router = useRouter()
  const [pending, setPending] = useState(false)

  const signOut = async () => {
    setPending(true)
    const { error } = await authClient.signOut()
    if (error) {
      setPending(false)
      toast.error('N-am putut ieși din cont. Încearcă din nou.')
      return
    }
    router.replace('/login')
    router.refresh()
  }

  return (
    <Button type="button" variant={variant} size="sm" className={className} onClick={signOut} disabled={pending}>
      <LogOut aria-hidden />
      {pending ? 'Ies din cont…' : 'Ieși din cont'}
    </Button>
  )
}
