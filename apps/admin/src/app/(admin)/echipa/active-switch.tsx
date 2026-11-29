'use client'

/**
 * „Poate intra”: comutatorul de sus din cardul colegului. Oprirea cere confirmare (iese imediat de
 * peste tot); pornirea se face direct. Dezactivat, cu motivul scris, pentru propriul cont și pentru
 * ultimul administrator.
 */
import { useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { cn } from '@/lib/utils'

type ActiveSwitchProps = {
  name: string
  active: boolean
  /** De ce nu se poate opri (null = se poate). */
  lockedReason: string | null
  onChange: (active: boolean) => Promise<boolean>
}

export const ActiveSwitch = ({ name, active, lockedReason, onChange }: ActiveSwitchProps) => {
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState(false)
  const locked = active && lockedReason !== null

  const apply = async (next: boolean) => {
    setPending(true)
    const done = await onChange(next)
    setPending(false)
    if (done || !next) setConfirming(false)
  }

  return (
    <div className="flex flex-col items-start gap-1">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          role="switch"
          aria-checked={active}
          aria-labelledby="active-label"
          aria-describedby={locked ? 'active-locked' : undefined}
          disabled={locked || pending}
          onClick={() => (active ? setConfirming(true) : void apply(true))}
          // 44 px de apăsat, cu „pastila” de 30 px înăuntru.
          className="group inline-flex h-11 shrink-0 items-center rounded-full px-1 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span
            aria-hidden
            className={cn(
              'relative h-[30px] w-[52px] rounded-full transition-colors group-focus-visible:ring-3 group-focus-visible:ring-ring/40',
              active ? 'bg-success' : 'bg-line-strong',
            )}
          >
            <span
              className={cn('absolute top-[3px] size-6 rounded-full bg-white shadow transition-[left]', active ? 'left-[25px]' : 'left-[3px]')}
            />
          </span>
        </button>
        <span id="active-label" className="text-base font-semibold">
          {active ? 'Poate intra' : 'Nu poate intra'}
        </span>
      </div>
      {locked ? (
        <p id="active-locked" className="max-w-[260px] text-sm text-muted-foreground">
          {lockedReason}
        </p>
      ) : null}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Oprești contul „{name}”?</AlertDialogTitle>
            <AlertDialogDescription>
              Iese imediat din admin, de pe toate calculatoarele și telefoanele, iar linkurile de parolă trimise nu mai
              merg. Ce a lucrat (note, cereri, istoric) rămâne. Îl poți porni la loc oricând.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={pending}>Renunță</AlertDialogCancel>
            <AlertDialogAction
              disabled={pending}
              onClick={(event) => {
                event.preventDefault()
                void apply(false)
              }}
            >
              {pending ? 'Opresc…' : 'Da, oprește-l'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
