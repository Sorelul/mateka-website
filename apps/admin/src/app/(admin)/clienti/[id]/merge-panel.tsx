'use client'

/**
 * „Client dublat?”: întâi clienții cu un telefon sau email comun, apoi cei cu același nume, plus căutarea
 * altuia; „Unește aici” mută totul la clientul deschis și șterge dublura, după o confirmare care spune asta
 * și arată telefonul (și cererile, pentru cine le vede) fiecăruia, ca doi „Ion Popescu” să nu se încurce.
 */
import { countRo } from '@mateka/core/format'
import type { MergeCandidate } from '@mateka/core/services/customers'
import { Search } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'

import { mergeCandidatesAction, mergeCustomersAction } from '../actions'

const SEARCH_DELAY_MS = 300

/** Clientul deschis, așa cum îl arată confirmarea. */
export type KeptCustomer = { id: number; name: string; version: number; primaryPhone: string | null; requestCount: number | null }

const requestsText = (count: number | null) =>
  count === null ? null : count === 0 ? 'nicio cerere' : countRo(count, 'o cerere', 'cereri')

/** „0722 000 101 · 2 cereri”: ce deosebește doi clienți cu același nume. */
const whoIs = (customer: { primaryPhone: string | null; requestCount: number | null; company?: string | null }) =>
  [customer.company, customer.primaryPhone ?? 'fără telefon', requestsText(customer.requestCount)].filter(Boolean).join(' · ')

const movedText = (moved: number) =>
  moved === 0 ? 'nicio cerere mutată' : moved === 1 ? 'o cerere mutată' : `${countRo(moved, '', 'cereri')} mutate`

const MergeButton = ({ keep, candidate }: { keep: KeptCustomer; candidate: MergeCandidate }) => {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)

  const merge = async () => {
    setPending(true)
    const result = await mergeCustomersAction({
      keepId: keep.id,
      keepVersion: keep.version,
      duplicateId: candidate.id,
      duplicateVersion: candidate.version,
    })
    setPending(false)
    setOpen(false)
    if (!result.ok) {
      toast.error(result.error.message)
      // Unul dintre ei s-a schimbat sau nu mai există: pagina arată din nou ce e acum.
      if (result.error.code === 'conflict' || result.error.code === 'not_found') router.refresh()
      return
    }
    toast.success(`„${result.data.duplicateName}” e unit aici: ${movedText(result.data.movedRequests)}.`)
    router.refresh()
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          Unește aici
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Unești „{candidate.name}” în „{keep.name}”?
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="flex flex-col gap-3">
              <dl className="grid gap-2 rounded-lg bg-paper p-3 text-[15px] text-ink">
                <div>
                  <dt className="font-semibold">Se șterge: {candidate.name}</dt>
                  <dd className="text-text-2">{whoIs(candidate)}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Rămâne: {keep.name}</dt>
                  <dd className="text-text-2">{whoIs(keep)}</dd>
                </div>
              </dl>
              <p>
                {candidate.requestCount === null || candidate.requestCount > 0 ? 'Cererile, telefoanele' : 'Telefoanele'}, emailurile,
                notele și fișierele lui „{candidate.name}” trec la „{keep.name}”. Firma, CUI-ul și adresa se completează unde lipsesc.
                Nu se poate anula.
              </p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Renunță</AlertDialogCancel>
          <AlertDialogAction
            disabled={pending}
            onClick={(event) => {
              event.preventDefault()
              void merge()
            }}
          >
            {pending ? 'Unesc…' : 'Da, unește-i'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

const CandidateList = ({ keep, candidates }: { keep: KeptCustomer; candidates: MergeCandidate[] }) => (
  <ul className="flex flex-col divide-y divide-line">
    {candidates.map((candidate) => (
      <li key={candidate.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span className="flex min-w-0 flex-col">
          <Link
            href={`/clienti/${candidate.id}`}
            target="_blank"
            className="inline-flex min-h-11 items-center font-semibold text-ink underline-offset-4 hover:underline"
          >
            {candidate.name}
          </Link>
          <span className="text-sm text-muted-foreground">{whoIs(candidate)}</span>
        </span>
        <MergeButton keep={keep} candidate={candidate} />
      </li>
    ))}
  </ul>
)

type SearchState = { query: string; items: MergeCandidate[]; error: string | null }

export const MergePanel = ({
  keep,
  suggestions,
  canMerge,
}: {
  keep: KeptCustomer
  suggestions: MergeCandidate[]
  canMerge: boolean
}) => {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<SearchState | null>(null)

  useEffect(() => {
    const trimmed = query.trim()
    if (!canMerge || trimmed.length < 2) return
    let current = true
    const timer = window.setTimeout(async () => {
      let state: SearchState
      try {
        const result = await mergeCandidatesAction({ customerId: keep.id, search: trimmed })
        state = result.ok
          ? { query: trimmed, items: result.data.items, error: null }
          : { query: trimmed, items: [], error: result.error.message }
      } catch {
        state = { query: trimmed, items: [], error: 'Nu am putut căuta. Verifică internetul și încearcă din nou.' }
      }
      if (current) setResults(state)
    }, SEARCH_DELAY_MS)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [canMerge, keep.id, query])

  const trimmed = query.trim()
  const shown = trimmed.length >= 2 && results?.query === trimmed ? results : null

  return (
    <Card>
      <CardContent className="flex flex-col gap-3">
        <h2 className="text-xl font-bold">Client dublat?</h2>
        <p className="text-[15px] text-text-2">
          Unește aici celălalt client: cererile, telefoanele, emailurile, notele și fișierele lui trec la acesta, iar el se șterge.
        </p>
        {canMerge ? (
          <>
            {suggestions.length > 0 ? (
              <div className="flex flex-col gap-1">
                <p className="text-sm font-semibold text-muted-foreground">Cu același telefon, email sau nume</p>
                <CandidateList keep={keep} candidates={suggestions} />
              </div>
            ) : null}
            <label className="flex min-h-12 items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
              <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
              <span className="sr-only">Caută clientul de unit</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Caută: nume, telefon, email"
                className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
              />
            </label>
            {shown ? (
              shown.error ? (
                <p role="alert" className="text-[15px] font-medium text-destructive">
                  {shown.error}
                </p>
              ) : shown.items.length > 0 ? (
                <CandidateList keep={keep} candidates={shown.items} />
              ) : (
                <p className="text-[15px] text-muted-foreground" aria-live="polite">
                  Niciun alt client găsit.
                </p>
              )
            ) : null}
          </>
        ) : (
          <p className="text-[15px] text-muted-foreground">
            Unirea cere dreptul „Modifică” și „Șterge” la Clienți. Cere-i unui administrator dreptul.
          </p>
        )}
      </CardContent>
    </Card>
  )
}
