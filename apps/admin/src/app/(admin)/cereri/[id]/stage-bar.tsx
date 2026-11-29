'use client'

/**
 * „Unde am rămas”: pașii cererii, ca butoane (pe telefon, o listă de alegere). „N-a mai vrut” întreabă
 * motivul (opțional) și o notă; la orice alt pas, motivul se golește.
 */
import { LOST_REASON_LABELS, LOST_REASONS, QUOTE_STAGE_LABELS, QUOTE_STAGES, REQUEST_LIMITS, type LostReason, type QuoteStage } from '@mateka/core/forms/requests'
import { useState } from 'react'

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'

import { changeStageAction } from '../actions'
import { STAGE_CHIP_CLASSES } from '../stage-chip'
import { useEditor } from './editor'

export const StageBar = ({
  stage,
  lostReason,
  lostNote,
  canUpdate,
}: {
  stage: QuoteStage
  lostReason: LostReason | null
  lostNote: string | null
  canUpdate: boolean
}) => {
  const editor = useEditor()
  const [asking, setAsking] = useState(false)
  const [reason, setReason] = useState<LostReason | ''>(lostReason ?? '')
  const [note, setNote] = useState(lostNote ?? '')
  const [shown, setShown] = useState<QuoteStage | null>(null)
  const current = shown ?? stage

  const move = async (next: QuoteStage, extra: { lostReason?: LostReason | null; lostNote?: string } = {}) => {
    setShown(next)
    await editor.save((version) => changeStageAction({ id: editor.requestId, version, stage: next, ...extra }), {
      success: next === stage ? 'Am salvat motivul.' : `Am mutat cererea la „${QUOTE_STAGE_LABELS[next]}”.`,
    })
    setShown(null)
  }

  const pick = (next: QuoteStage) => {
    if (next === 'pierduta') {
      setReason(lostReason ?? '')
      setNote(lostNote ?? '')
      setAsking(true)
      return
    }
    if (next !== stage) void move(next)
  }

  return (
    <section aria-label="Unde am rămas cu cererea" className="flex flex-col gap-2">
      <span id="unde-am-ramas" className="text-[15px] font-semibold text-muted-foreground">
        Unde am rămas
      </span>
      <select
        aria-labelledby="unde-am-ramas"
        value={current}
        disabled={!canUpdate || editor.saving}
        onChange={(event) => pick(event.target.value as QuoteStage)}
        className="h-12 w-full rounded-lg border border-input bg-white px-3 text-base font-semibold outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25 disabled:opacity-80 sm:hidden"
      >
        {QUOTE_STAGES.map((option) => (
          <option key={option} value={option}>
            {QUOTE_STAGE_LABELS[option]}
          </option>
        ))}
      </select>
      <div className="hidden flex-wrap gap-2 sm:flex">
        {QUOTE_STAGES.map((option) => {
          const active = option === current
          return (
            <button
              key={option}
              type="button"
              aria-pressed={active}
              disabled={!canUpdate || editor.saving}
              onClick={() => pick(option)}
              className={cn(
                'inline-flex min-h-11 items-center rounded-full border px-4 text-[15px] font-semibold focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none disabled:cursor-not-allowed',
                active ? cn('border-transparent', STAGE_CHIP_CLASSES[option]) : 'border-input bg-white text-foreground hover:bg-accent disabled:opacity-60',
              )}
            >
              {QUOTE_STAGE_LABELS[option]}
            </button>
          )
        })}
      </div>
      {stage === 'pierduta' ? (
        <p className="text-[15px] text-text-2">
          {lostReason ? `Motiv: ${LOST_REASON_LABELS[lostReason]}` : 'Fără motiv'}
          {lostNote ? ` · ${lostNote}` : ''}
          {canUpdate ? (
            <>
              {' · '}
              <button type="button" className="inline-flex min-h-11 items-center font-semibold text-primary-hover underline-offset-4 hover:underline" onClick={() => pick('pierduta')}>
                Schimbă motivul
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      {canUpdate ? null : <p className="text-sm text-muted-foreground">Nu poți muta cererea: îți lipsește dreptul „Modifică” la Cereri.</p>}

      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>N-a mai vrut</AlertDialogTitle>
            <AlertDialogDescription>De ce? Nu e obligatoriu, dar ne ajută să vedem ce pierdem.</AlertDialogDescription>
          </AlertDialogHeader>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">Motivul</legend>
            {LOST_REASONS.map((option) => (
              <label
                key={option}
                className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-lg border border-input px-3 has-checked:border-2 has-checked:border-ink has-checked:font-semibold"
              >
                <input type="radio" name="motiv" checked={reason === option} onChange={() => setReason(option)} className="size-5 accent-ink" />
                {LOST_REASON_LABELS[option]}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="motiv-nota">O notă (dacă vrei)</Label>
            <Textarea id="motiv-nota" rows={2} className="min-h-20" value={note} maxLength={REQUEST_LIMITS.lostNote} onChange={(event) => setNote(event.target.value)} />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Renunță</AlertDialogCancel>
            <Button
              type="button"
              onClick={() => {
                setAsking(false)
                void move('pierduta', { lostReason: reason || null, lostNote: note })
              }}
            >
              {stage === 'pierduta' ? 'Salvează motivul' : 'Mută la „N-a mai vrut”'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
