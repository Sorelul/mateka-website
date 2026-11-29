'use client'

/**
 * Notițele colegilor („Le văd doar colegii, nu și clientul”): una nouă sus, toate dedesubt, cele mai noi
 * primele. Ștergi notițele tale; pe ale altora doar cu dreptul „Șterge” la Cereri.
 */
import { formatWhen } from '@mateka/core/format'
import { REQUEST_LIMITS } from '@mateka/core/forms/requests'
import type { RequestNote } from '@mateka/core/services/requests'
import { Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'

import { addNoteAction, deleteNoteAction } from '../actions'
import { ConfirmDialog } from '../confirm-dialog'
import { useEditor } from './editor'

export const NotesCard = ({
  notes,
  actorId,
  canWrite,
  canDeleteAny,
  now,
}: {
  notes: RequestNote[]
  actorId: string
  canWrite: boolean
  canDeleteAny: boolean
  now: string
}) => {
  const editor = useEditor()
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const at = new Date(now)

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim()) return setError('Scrie notița.')
    setBusy(true)
    setError(null)
    const result = await editor.save(() => addNoteAction({ requestId: editor.requestId, text }), {
      quiet: true,
      success: 'Am salvat notița.',
      versioned: false,
    })
    setBusy(false)
    if (!result.ok) return setError(result.error.fields?.text ?? result.error.message)
    setText('')
    editor.markDirty('notita', false)
  }

  const [removing, setRemoving] = useState<RequestNote | null>(null)
  const remove = async (note: RequestNote) => {
    await editor.save(() => deleteNoteAction({ requestId: editor.requestId, noteId: note.id }), { success: 'Am șters notița.', versioned: false })
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">Notițe</h2>
        <form onSubmit={save} noValidate className="flex flex-col gap-3">
          <label htmlFor="request-note" className="text-[15px] text-muted-foreground">
            Le văd doar colegii, nu și clientul
          </label>
          <Textarea
            id="request-note"
            rows={2}
            className="min-h-20"
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              editor.markDirty('notita', event.target.value.trim() !== '')
            }}
            placeholder={canWrite ? 'Scrie ce ați vorbit…' : undefined}
            readOnly={!canWrite}
            maxLength={REQUEST_LIMITS.note}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'request-note-error' : canWrite ? undefined : 'request-note-disabled'}
          />
          {error ? (
            <p id="request-note-error" className="text-[15px] font-medium text-destructive">
              {error}
            </p>
          ) : null}
          {canWrite ? (
            <Button type="submit" variant="outline" disabled={busy} className="w-fit">
              {busy ? 'Salvez…' : 'Salvează notița'}
            </Button>
          ) : (
            <p id="request-note-disabled" className="text-[15px] text-muted-foreground">
              Nu poți scrie notițe: îți lipsește dreptul „Modifică” la Cereri.
            </p>
          )}
        </form>
        {notes.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line border-t border-line">
            {notes.map((note) => {
              const removable = canWrite && (note.authorId === actorId || canDeleteAny)
              return (
                <li key={note.id} className="flex items-start gap-2 py-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-sm text-muted-foreground">
                      {note.authorName ?? 'Fără autor'} · {formatWhen(new Date(note.createdAt), at)}
                    </span>
                    <p className="text-base whitespace-pre-line">{note.text}</p>
                  </div>
                  {removable ? (
                    <Button type="button" variant="ghost" size="icon" aria-label="Șterge notița" onClick={() => setRemoving(note)} disabled={editor.saving}>
                      <Trash2 aria-hidden />
                    </Button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
        <ConfirmDialog
          open={removing !== null}
          onOpenChange={(open) => (open ? null : setRemoving(null))}
          title="Ștergi notița?"
          description="Notița dispare pentru toți colegii. Nu se poate anula."
          confirmLabel="Da, șterge-o"
          onConfirm={() => {
            if (removing) void remove(removing)
          }}
        />
      </CardContent>
    </Card>
  )
}
