'use client'

/**
 * Salvarea automată pe pagina cererii („Salvat automat”): fiecare schimbare pleacă singură, una după
 * alta, cu versiunea cererii de acum (coada e `createSaveQueue` din ../lib, testată fără React). După un
 * „altcineva a schimbat cererea”, pagina spune asta sus și nu mai salvează nimic până la reîncărcare.
 * Tot aici: ce căsuțe au schimbări încă nesalvate (`markDirty`), ca plecarea de pe pagină și trimiterea
 * ofertei să aștepte.
 */
import type { Result } from '@mateka/core/services/context'
import { useRouter } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

import { createSaveQueue, type SaveStatus, type SaveWork } from '../lib'

export type { SaveStatus }

type SaveOptions = {
  /** Mesajul de după reușită (implicit nimic: indicatorul „Salvat automat” ajunge). */
  success?: string
  /** Fără mesaj de eroare în colț (cine cheamă îl arată lângă câmp). */
  quiet?: boolean
  /** Fără versiunea văzută (notițe, fișiere): se adaugă, nu suprascriu nimic. */
  versioned?: boolean
}

export type Saver = <T extends { version: number }>(work: SaveWork<T>, options?: SaveOptions) => Promise<Result<T>>

type Editor = {
  requestId: number
  save: Saver
  status: SaveStatus
  /** Câte salvări sunt în drum. */
  saving: boolean
  conflict: string | null
  /** Versiunea cererii de acum (după ultima salvare reușită). */
  currentVersion: () => number
  /** Versiunea cererii din care e făcută pagina de acum (poate rămâne în urmă cât se reîncarcă). */
  pageVersion: number
  /** O căsuță are (sau nu mai are) schimbări nesalvate. Se cheamă din evenimente (onChange, după salvare). */
  markDirty: (key: string, dirty: boolean) => void
  /** Ce căsuțe au schimbări nesalvate. */
  dirtyKeys: string[]
}

const EditorContext = createContext<Editor | null>(null)

export const useRequestEditor = (requestId: number, serverVersion: number): Editor => {
  const router = useRouter()
  const [status, setStatus] = useState<SaveStatus>('idle')
  const [pending, setPending] = useState(0)
  const [conflict, setConflict] = useState<string | null>(null)
  const [dirty, setDirty] = useState<Record<string, true>>({})
  const [queue] = useState(() =>
    createSaveQueue(serverVersion, {
      status: setStatus,
      pending: (delta) => setPending((count) => count + delta),
      conflict: setConflict,
    }),
  )

  // Pagina s-a refăcut de pe server (după o salvare): versiunea de acolo, dacă e mai nouă.
  useEffect(() => {
    queue.syncServerVersion(serverVersion)
  }, [queue, serverVersion])

  const save: Saver = useCallback(
    async (work, options = {}) => {
      const result = await queue.save(work, { versioned: options.versioned })
      if (result.ok) {
        if (options.success) toast.success(options.success)
        // Acțiunea reface deja pagina (revalidatePath); asta e plasa, dacă răspunsul n-a adus pagina nouă.
        router.refresh()
      } else if (!queue.conflict() && !options.quiet) toast.error(result.error.message)
      return result
    },
    [queue, router],
  )

  const markDirty = useCallback((key: string, isDirty: boolean) => {
    setDirty((current) => {
      if (Boolean(current[key]) === isDirty) return current
      const next = { ...current }
      if (isDirty) next[key] = true
      else delete next[key]
      return next
    })
  }, [])

  return {
    requestId,
    save,
    status,
    saving: pending > 0,
    conflict,
    currentVersion: queue.currentVersion,
    pageVersion: serverVersion,
    markDirty,
    dirtyKeys: Object.keys(dirty),
  }
}

export const EditorProvider = ({ editor, children }: { editor: Editor; children: ReactNode }) => (
  <EditorContext.Provider value={editor}>{children}</EditorContext.Provider>
)

export const useEditor = (): Editor => {
  const editor = useContext(EditorContext)
  if (!editor) throw new Error('useEditor în afara paginii cererii.')
  return editor
}
