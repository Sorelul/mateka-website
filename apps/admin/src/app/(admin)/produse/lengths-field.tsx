'use client'

/**
 * „Lungimi pe care le aveți” la cherestea: bule care se scot cu ×, plus o căsuță pentru o lungime nouă.
 * Lista rămâne crescătoare și fără dubluri; serviciul păstrează rândurile lungimilor care rămân.
 */
import { formatLength, parseLength, PRODUCT_LIMITS } from '@mateka/core/forms/products'
import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

type Props = {
  value: number[]
  onChange: (lengths: number[]) => void
  disabled?: boolean
  /** Eroarea venită din formular (de exemplu „Adaugă cel puțin o lungime”). */
  error?: string
  labelId: string
}

export const LengthsField = ({ value, onChange, disabled, error, labelId }: Props) => {
  const inputId = useId()
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const message = problem ?? error

  const add = () => {
    const length = parseLength(text)
    if (length === null) {
      setProblem(
        `Scrie lungimea în metri, de exemplu 4 sau 4,5 (de la ${formatLength(PRODUCT_LIMITS.minLengthM)} la ${formatLength(PRODUCT_LIMITS.maxLengthM)}).`,
      )
      return
    }
    if (value.some((existing) => Math.round(existing * 100) === Math.round(length * 100))) {
      setProblem(`Lungimea de ${formatLength(length)} e deja în listă.`)
      return
    }
    onChange([...value, length].sort((a, b) => a - b))
    setText('')
    setProblem(null)
  }

  return (
    <div className="flex flex-col gap-3">
      {value.length > 0 ? (
        <ul aria-labelledby={labelId} className="flex flex-wrap gap-2">
          {value.map((length) => (
            <li
              key={length}
              className="inline-flex min-h-11 items-center gap-1 rounded-full border border-line-strong bg-paper py-0 pr-1 pl-4 text-base font-semibold"
            >
              {formatLength(length)}
              {disabled ? null : (
                <button
                  type="button"
                  aria-label={`Scoate ${formatLength(length)}`}
                  onClick={() => onChange(value.filter((existing) => existing !== length))}
                  className="inline-flex size-9 items-center justify-center rounded-full text-text-2 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
                >
                  <X aria-hidden className="size-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[15px] text-muted-foreground">Nicio lungime încă.</p>
      )}

      {disabled ? null : (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-[15px] font-semibold text-text-2">
              Lungime nouă (m)
            </label>
            <Input
              id={inputId}
              value={text}
              inputMode="decimal"
              autoComplete="off"
              placeholder="de exemplu 4"
              aria-invalid={Boolean(message)}
              aria-describedby={message ? `${inputId}-error` : undefined}
              className="w-36"
              onChange={(event) => {
                setText(event.target.value)
                setProblem(null)
              }}
              onKeyDown={(event) => {
                // Enter adaugă lungimea, nu trimite formularul.
                if (event.key === 'Enter') {
                  event.preventDefault()
                  add()
                }
              }}
            />
          </div>
          <Button type="button" variant="outline" onClick={add}>
            <Plus aria-hidden />
            Adaugă lungimea
          </Button>
        </div>
      )}
      {message ? (
        <p id={`${inputId}-error`} className="text-[15px] font-medium text-destructive">
          {message}
        </p>
      ) : null}
    </div>
  )
}
