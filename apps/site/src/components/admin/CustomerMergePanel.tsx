'use client'

import { Button, toast, useAuth, useConfig, useDocumentInfo, useFormFields, useFormModified } from '@payloadcms/ui'
import { useEffect, useState } from 'react'

import { can, type StaffUser } from '@/access/permissions'

/**
 * „Client dublat?” în dreapta paginii unui client: arată clienții cu același nume și permite căutarea
 * altuia (nume, telefon, email), apoi îl unește în clientul deschis. După unire, pagina se reîncarcă.
 */

type Candidate = { id: number; name: string; company?: string | null; primaryPhone?: string | null; requestCount?: number }

const FLASH_KEY = 'mateka-merge-flash'
const SEARCH_DELAY_MS = 300

const fetchCandidates = async (api: string, selfId: string | number, where: string): Promise<Candidate[]> => {
  const url = `${api}?depth=0&limit=6&select[name]=true&select[company]=true&select[primaryPhone]=true&where[and][0][id][not_equals]=${encodeURIComponent(String(selfId))}&${where}`
  const response = await fetch(url, { credentials: 'include' })
  if (!response.ok) return []
  const body = (await response.json()) as { docs?: Candidate[] }
  return body.docs ?? []
}

const describe = (candidate: Candidate) =>
  [
    candidate.company,
    candidate.primaryPhone,
    candidate.requestCount !== undefined ? `${candidate.requestCount} ${candidate.requestCount === 1 ? 'cerere' : 'cereri'}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

export function CustomerMergePanel() {
  const { id } = useDocumentInfo()
  const { user } = useAuth()
  // Unirea mută cererile și șterge clientul dublat (vezi endpoint-ul).
  const canMerge = can(user as StaffUser | null, 'clienti', 'update') && can(user as StaffUser | null, 'clienti', 'delete')
  const name = useFormFields(([fields]) => fields.name?.value as string | undefined)
  const isModified = useFormModified()
  const { config } = useConfig()
  const api = `${config.serverURL}${config.routes.api}/customers`

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Candidate[]>([])
  const [sameName, setSameName] = useState<Candidate[]>([])
  const [isBusy, setIsBusy] = useState(false)

  useEffect(() => {
    try {
      const message = sessionStorage.getItem(FLASH_KEY)
      sessionStorage.removeItem(FLASH_KEY)
      if (message) toast.success(message)
    } catch {
      // Fără sessionStorage: mesajul nu mai apare, unirea s-a făcut oricum.
    }
  }, [])

  // Posibile dubluri: clienți cu același nume.
  useEffect(() => {
    const trimmed = name?.trim()
    if (!id || !trimmed) return
    let isCurrent = true
    fetchCandidates(api, id, `where[and][1][name][like]=${encodeURIComponent(trimmed)}`).then((docs) => {
      if (isCurrent) setSameName(docs)
    })
    return () => {
      isCurrent = false
    }
  }, [api, id, name])

  useEffect(() => {
    const trimmed = query.trim()
    if (!id || trimmed.length < 2) return
    let isCurrent = true
    const timer = window.setTimeout(() => {
      fetchCandidates(api, id, `where[and][1][searchText][like]=${encodeURIComponent(trimmed)}`).then((docs) => {
        if (isCurrent) setResults(docs)
      })
    }, SEARCH_DELAY_MS)
    return () => {
      isCurrent = false
      window.clearTimeout(timer)
    }
  }, [api, id, query])

  if (!id || !canMerge) return null

  const merge = async (candidate: Candidate) => {
    const confirmed = window.confirm(
      `Unești „${candidate.name}” în „${name ?? 'acest client'}”?\n\nCererile, telefoanele, emailurile, notele și fișierele lui trec aici, iar „${candidate.name}” se șterge. Nu se poate anula.`,
    )
    if (!confirmed) return
    setIsBusy(true)
    try {
      const response = await fetch(`${api}/${id}/merge`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceId: candidate.id }),
      })
      const body = (await response.json()) as { message?: string }
      if (!response.ok) {
        toast.error(body.message || 'Unirea nu a reușit.')
        return
      }
      try {
        sessionStorage.setItem(FLASH_KEY, body.message || 'Clienții sunt uniți.')
      } catch {
        // ignorăm: doar mesajul de după reîncărcare lipsește
      }
      window.location.reload()
    } catch {
      toast.error('Nu am putut contacta serverul. Încearcă din nou.')
    } finally {
      setIsBusy(false)
    }
  }

  const list = (candidates: Candidate[]) => (
    <ul className="mateka-merge__list">
      {candidates.map((candidate) => (
        <li key={candidate.id}>
          <span className="mateka-merge__who">
            <a href={`${config.routes.admin}/collections/customers/${candidate.id}`} target="_blank" rel="noopener">
              {candidate.name}
            </a>
            <span className="mateka-summary__muted">{describe(candidate)}</span>
          </span>
          <Button
            type="button"
            size="small"
            buttonStyle="secondary"
            margin={false}
            disabled={isBusy || isModified}
            onClick={() => void merge(candidate)}
          >
            Unește aici
          </Button>
        </li>
      ))}
    </ul>
  )

  return (
    <section className="mateka-summary mateka-merge" aria-label="Unește un client dublat">
      <p>
        <strong>Client dublat?</strong>
      </p>
      <p className="mateka-summary__muted">
        Unește aici celălalt client: cererile, telefoanele, emailurile, notele și fișierele lui trec la acesta, iar el se
        șterge.
      </p>
      {isModified && <p className="mateka-summary__warning">Salvează întâi modificările de pe pagină.</p>}
      {sameName.length > 0 && (
        <>
          <p className="mateka-summary__muted">Cu același nume:</p>
          {list(sameName)}
        </>
      )}
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="Caută: nume, telefon, email"
        aria-label="Caută clientul de unit"
        className="mateka-merge__input"
      />
      {query.trim().length >= 2 &&
        (results.length > 0 ? list(results) : <p className="mateka-summary__muted">Niciun alt client găsit.</p>)}
    </section>
  )
}
