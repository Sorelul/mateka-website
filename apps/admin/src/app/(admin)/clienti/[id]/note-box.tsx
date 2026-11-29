'use client'

import { formatWhen } from '@mateka/core/format'
import { CUSTOMER_LIMITS } from '@mateka/core/forms/customers'
import type { CustomerNote } from '@mateka/core/services/customers'
import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'

import { addCustomerNoteAction } from '../actions'

/**
 * Notițele despre client, sus pe pagină: o căsuță pentru nota nouă și ultima notă, cu autor și moment.
 * Toate notele sunt și în istoric.
 */
export const NoteBox = ({
  customerId,
  latest,
  noteCount,
  canWrite,
  now,
}: {
  customerId: number
  latest: CustomerNote | null
  noteCount: number
  canWrite: boolean
  now: string
}) => {
  const router = useRouter()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim()) {
      setError('Scrie nota.')
      return
    }
    setPending(true)
    setError(null)
    const result = await addCustomerNoteAction({ customerId, text })
    setPending(false)
    if (!result.ok) {
      setError(result.error.fields?.text ?? result.error.message)
      if (result.error.code === 'not_found') router.refresh()
      return
    }
    setText('')
    toast.success('Am salvat nota.')
    router.refresh()
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">Notițe</h2>
        <form onSubmit={save} className="flex flex-col gap-3" noValidate>
          <label htmlFor="customer-note" className="text-[15px] text-muted-foreground">
            Le văd doar colegii, nu și clientul
          </label>
          <Textarea
            id="customer-note"
            rows={2}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={canWrite ? 'Ce ați vorbit, ce preferă, ce i-ați promis…' : undefined}
            readOnly={!canWrite}
            maxLength={CUSTOMER_LIMITS.note}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'customer-note-error' : canWrite ? undefined : 'customer-note-disabled'}
            className="min-h-20"
          />
          {error ? (
            <p id="customer-note-error" className="text-[15px] font-medium text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" disabled={!canWrite || pending}>
              {pending ? 'Salvez…' : 'Salvează nota'}
            </Button>
            {canWrite ? null : (
              <p id="customer-note-disabled" className="text-[15px] text-muted-foreground">
                Nu poți scrie note: îți lipsește dreptul „Modifică” la Clienți.
              </p>
            )}
          </div>
        </form>
        {latest ? (
          <div className="flex flex-col gap-1 border-t border-line pt-3">
            <span className="text-sm text-muted-foreground">
              {latest.authorName ?? 'Fără autor'} · {formatWhen(new Date(latest.createdAt), new Date(now))}
            </span>
            <p className="text-base whitespace-pre-line">{latest.text}</p>
            {noteCount > 1 ? <span className="text-sm text-muted-foreground">Celelalte note sunt în istoric.</span> : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
