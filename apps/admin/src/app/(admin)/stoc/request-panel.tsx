'use client'

/**
 * „Scade marfa unei cereri” (la ieșire): alegi cererea, iar rândurile ei care se potrivesc cu produse din
 * stoc vin în formular, completate. Ce nu se potrivește (rânduri scrise de mână, altă unitate) se arată
 * aici, cu motivul. Dacă pentru cerere s-a scos deja marfă, se spune, ca să nu se scadă de două ori.
 */
import { formatWhen } from '@mateka/core/format'
import { QUOTE_STAGE_LABELS } from '@mateka/core/forms/requests'
import type { StockRequestLines, StockRequestOption } from '@mateka/core/services/stock-requests'
import { ClipboardList, Search, TriangleAlert, X } from 'lucide-react'
import { useEffect, useId, useState } from 'react'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { requestLinesAction, searchRequestsAction } from './actions'
import { Chip } from './stock-ui'

const FAILED = 'Nu am putut citi cererile. Încearcă din nou.'

export const RequestPanel = ({
  request,
  onLoad,
  onClear,
}: {
  request: StockRequestLines | null
  onLoad: (loaded: StockRequestLines) => void
  onClear: () => void
}) => {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<StockRequestOption[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [loading, setLoading] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    let stale = false
    const timer = setTimeout(
      async () => {
        setSearching(true)
        try {
          const result = await searchRequestsAction(query.trim())
          if (stale) return
          if (result.ok) {
            setResults(result.data)
            setError(null)
          } else setError(result.error.message)
        } catch {
          if (!stale) setError(FAILED)
        } finally {
          if (!stale) setSearching(false)
        }
      },
      query.trim() ? 250 : 0,
    )
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [open, query])

  const choose = async (option: StockRequestOption) => {
    setLoading(option.id)
    try {
      const result = await requestLinesAction(option.id)
      if (!result.ok) return setError(result.error.message)
      onLoad(result.data)
      setOpen(false)
      setQuery('')
      setError(null)
    } catch {
      setError(FAILED)
    } finally {
      setLoading(null)
    }
  }

  if (request) {
    // Rândurile care nu intră în formular: fără produs din catalog sau scoase deja de tot.
    const skipped = request.lines.filter((line) => line.product === null || line.fullyIssued)
    return (
      <Card>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <span className="text-[15px] text-muted-foreground">Marfa pleacă pentru</span>
              <span className="flex flex-wrap items-center gap-2 text-lg font-semibold">
                Cererea #{request.request.id} · {request.request.name}
                <Chip tone="muted">{QUOTE_STAGE_LABELS[request.request.stage]}</Chip>
              </span>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={onClear}>
              <X aria-hidden />
              Fără cerere
            </Button>
          </div>
          {request.alreadyIssued.length > 0 ? (
            <Alert variant="warning">
              <TriangleAlert aria-hidden />
              <span className="flex flex-col gap-1">
                <span className="font-semibold">Pentru cererea asta s-a scos deja marfă:</span>
                {request.alreadyIssued.map((row) => (
                  <span key={row.label}>
                    {row.label}: {row.text}
                  </span>
                ))}
                <span>Am scăzut-o din rândurile de mai jos. Verifică să nu scazi a doua oară.</span>
              </span>
            </Alert>
          ) : null}
          {skipped.length > 0 ? (
            <div className="flex flex-col gap-1 text-[15px] text-text-2">
              <span className="font-semibold">Nu intră în ieșire:</span>
              {skipped.map((line) => (
                <span key={line.itemId}>
                  {line.label} ({line.requested}). {line.problem}
                </span>
              ))}
            </div>
          ) : null}
          <p className="text-[15px] text-muted-foreground">Verifică rândurile de mai jos și cantitățile, apoi scrie ieșirea.</p>
        </CardContent>
      </Card>
    )
  }

  if (!open) {
    return (
      <div>
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          <ClipboardList aria-hidden />
          Scade marfa unei cereri
        </Button>
      </div>
    )
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold">Scade marfa unei cereri</h2>
          <Button type="button" variant="ghost" size="icon" aria-label="Închide" onClick={() => setOpen(false)}>
            <X aria-hidden />
          </Button>
        </div>
        <label htmlFor={id} className="sr-only">
          Caută cererea
        </label>
        <span className="flex min-h-12 items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
          <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
          <input
            id={id}
            type="search"
            value={query}
            autoFocus
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault()
            }}
            placeholder="Numărul cererii, numele sau telefonul clientului"
            aria-busy={searching}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
          />
        </span>
        {!query.trim() ? <p className="text-[15px] text-muted-foreground">Întâi cele „A cumpărat”, cele mai noi primele.</p> : null}
        {error ? <p className="text-[15px] font-medium text-destructive">{error}</p> : null}
        {results && results.length === 0 && !searching ? (
          <p className="text-[15px] text-muted-foreground">Nicio cerere nu se potrivește.</p>
        ) : null}
        {results && results.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
            {results.map((option) => (
              <li key={option.id}>
                <button
                  type="button"
                  disabled={loading !== null}
                  onClick={() => void choose(option)}
                  className="flex min-h-12 w-full flex-col items-start gap-1 px-4 py-2.5 text-left hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none disabled:opacity-60"
                >
                  <span className="flex flex-wrap items-center gap-2 font-semibold">
                    #{option.id} · {option.name}
                    <Chip tone="muted">{QUOTE_STAGE_LABELS[option.stage]}</Chip>
                    {option.issued ? <Chip tone="warning">S-a scos deja marfă</Chip> : null}
                  </span>
                  <span className="text-[15px] text-text-2">
                    {option.lineCount === 1 ? 'un rând' : `${option.lineCount} rânduri`} · {formatWhen(option.createdAt, new Date())}
                    {loading === option.id ? ' · se încarcă…' : ''}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  )
}
