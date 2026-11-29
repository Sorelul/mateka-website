'use client'

import { Button, toast, useAuth, useConfig, useDocumentInfo, useFormModified } from '@payloadcms/ui'
import { useEffect, useState, type CSSProperties } from 'react'

import { can, type StaffUser } from '@/access/permissions'
import { formatPrice } from '@/lib/product-labels'
import type { OfferPreview } from '@/lib/quote-offer'

/**
 * Panoul „Trimite oferta” de pe pagina unei cereri în admin. Citește oferta salvată de la
 * /api/quote-requests/:id/offer și o trimite pe email sau deschide WhatsApp cu textul gata scris.
 * Lucrează doar cu ce e salvat: cu modificări nesalvate, butoanele sunt oprite.
 */

/** Mesajul de după trimitere, arătat după reîncărcarea paginii. */
const FLASH_KEY = 'mateka-offer-flash'

const dateTime = new Intl.DateTimeFormat('ro-RO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Bucharest' })

const styles = {
  box: {
    margin: '8px 0 24px',
    padding: '20px',
    border: '1px solid var(--theme-elevation-150)',
    borderRadius: '6px',
    background: 'var(--theme-elevation-50)',
  },
  heading: { margin: '0 0 12px', fontSize: '18px' },
  total: { margin: '0 0 6px', fontSize: '15px' },
  amount: { fontSize: '24px', marginRight: '6px' },
  muted: { margin: '0 0 12px', color: 'var(--theme-elevation-600)', fontSize: '13px' },
  warning: {
    margin: '0 0 12px',
    padding: '10px 14px',
    borderRadius: '4px',
    background: 'var(--theme-warning-100, #fef3c7)',
    color: 'var(--theme-warning-800, #78350f)',
  },
  list: { margin: '0', paddingLeft: '18px' },
  actions: { display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', margin: '4px 0 0' },
  frame: { width: '100%', height: '640px', marginTop: '12px', border: '1px solid var(--theme-elevation-150)', borderRadius: '4px', background: '#fff' },
  pre: { whiteSpace: 'pre-wrap', margin: '8px 0 0', padding: '12px', background: 'var(--theme-elevation-0)', borderRadius: '4px', fontSize: '13px' },
} satisfies Record<string, CSSProperties>

const VIA_LABEL = { email: 'email', whatsapp: 'WhatsApp' } as const

const rememberFlash = (message: string) => {
  try {
    sessionStorage.setItem(FLASH_KEY, message)
  } catch {
    // Fără sessionStorage (mod privat strict): mesajul pur și simplu nu mai apare după reîncărcare.
  }
}

const fetchPreview = async (endpoint: string): Promise<OfferPreview> => {
  const response = await fetch(endpoint, { credentials: 'include' })
  const body = await response.json()
  if (!response.ok) throw new Error(body.message || 'Nu am putut încărca oferta.')
  return body as OfferPreview
}

const takeFlash = (): string | null => {
  try {
    const message = sessionStorage.getItem(FLASH_KEY)
    sessionStorage.removeItem(FLASH_KEY)
    return message
  } catch {
    return null
  }
}

export const QuoteOfferPanel = () => {
  const { id, lastUpdateTime } = useDocumentInfo()
  const { user } = useAuth()
  // Trimiterea schimbă cererea, deci cere „Modifică”; previzualizarea o vede oricine vede cererea.
  const canSend = can(user as StaffUser | null, 'cereri', 'update')
  const isModified = useFormModified()
  const { config } = useConfig()
  const endpoint = id ? `${config.serverURL}${config.routes.api}/quote-requests/${id}/offer` : null

  const [preview, setPreview] = useState<OfferPreview | null>(null)
  const [loadError, setLoadError] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [showPreview, setShowPreview] = useState(false)

  useEffect(() => {
    const message = takeFlash()
    if (message) toast.success(message)
  }, [])

  // Oferta se recitește după fiecare salvare (lastUpdateTime) și când dispar modificările nesalvate.
  useEffect(() => {
    if (!endpoint || isModified) return
    let isCurrent = true
    fetchPreview(endpoint).then(
      (body) => {
        if (!isCurrent) return
        setPreview(body)
        setLoadError('')
      },
      (caught: unknown) => {
        if (isCurrent) setLoadError(caught instanceof Error ? caught.message : 'Nu am putut încărca oferta.')
      },
    )
    return () => {
      isCurrent = false
    }
  }, [endpoint, lastUpdateTime, isModified])

  const send = async (channel: 'email' | 'whatsapp', confirmResend = false): Promise<void> => {
    if (!endpoint || !preview) return
    setIsBusy(true)
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel, updatedAt: preview.updatedAt, confirmResend }),
      })
      const body = (await response.json()) as { message?: string; needsConfirm?: boolean }
      if (response.status === 409 && body.needsConfirm) {
        if (window.confirm(body.message)) await send(channel, true)
        return
      }
      if (!response.ok) {
        toast.error(body.message || 'Oferta nu a putut fi trimisă.')
        return
      }
      // Formularul deschis are încă statusul vechi; o salvare ulterioară l-ar scrie peste „Ofertă trimisă”.
      // Reîncărcăm pagina ca să plecăm de la ce e acum în baza de date.
      rememberFlash(body.message || 'Oferta e trimisă.')
      window.location.reload()
    } catch {
      toast.error('Nu am putut contacta serverul. Verifică internetul și încearcă din nou.')
    } finally {
      setIsBusy(false)
    }
  }

  const copyText = async (): Promise<boolean> => {
    if (!preview) return false
    try {
      await navigator.clipboard.writeText(preview.whatsappText)
      return true
    } catch {
      return false
    }
  }

  const openWhatsapp = () => {
    if (!preview) return
    // Ambele pornesc direct din clic: altfel browserul blochează fereastra nouă și copierea.
    const copying = preview.whatsappUrl ? null : copyText()
    window.open(preview.whatsappUrl ?? preview.whatsappChatUrl, '_blank', 'noopener')
    void (async () => {
      if (copying && !(await copying)) toast.error('Nu am putut copia textul; folosește „Copiază textul”.')
      else if (copying) toast.info('Oferta e lungă: textul e copiat, lipește-l în chat.')
      await send('whatsapp')
    })()
  }

  if (!id) {
    return (
      <div style={styles.box}>
        <h3 style={styles.heading}>Trimite oferta</h3>
        <p style={styles.muted}>Salvează cererea, apoi poți trimite oferta de aici.</p>
      </div>
    )
  }

  const problems = preview?.problems ?? []
  const isReady = canSend && Boolean(preview) && !isModified && !isBusy && problems.length === 0

  return (
    <div style={styles.box}>
      <h3 style={styles.heading}>Trimite oferta</h3>
      {loadError && <p style={styles.warning}>{loadError}</p>}

      {preview && (
        <>
          <p style={styles.total}>
            {preview.total !== null ? (
              <>
                <strong style={styles.amount}>{formatPrice(preview.total)}</strong> total, cu TVA
              </>
            ) : (
              'Totalul apare după ce pui prețul pe toate rândurile și salvezi.'
            )}
          </p>
          <p style={styles.muted}>
            {preview.sentAt
              ? `Trimisă pe ${preview.sentVia ? VIA_LABEL[preview.sentVia] : '—'} la ${dateTime.format(new Date(preview.sentAt))}.`
              : 'Încă netrimisă.'}
          </p>

          {isModified && (
            <p style={styles.warning}>Ai modificări nesalvate. Salvează întâi, ca oferta să conțină ce vezi pe ecran.</p>
          )}
          {problems.length > 0 && (
            <div style={styles.warning}>
              <strong>Înainte de trimitere:</strong>
              <ul style={styles.list}>
                {problems.map((problem) => (
                  <li key={problem}>{problem}</li>
                ))}
              </ul>
            </div>
          )}
          {!canSend && <p style={styles.muted}>Poți vedea oferta, dar n-o poți trimite: îți trebuie „Modifică” la cereri.</p>}
          {preview.emailMode === 'simulated' && (
            <p style={styles.muted}>Local, fără cheie Resend: emailul nu pleacă, doar se scrie în consolă.</p>
          )}
          {preview.emailMode === 'missing' && (
            <p style={styles.warning}>Emailurile nu sunt configurate pe server (lipsește RESEND_API_KEY). Trimite oferta pe WhatsApp.</p>
          )}

          <div style={styles.actions}>
            <Button
              type="button"
              buttonStyle="primary"
              margin={false}
              disabled={!isReady || !preview.email || preview.emailMode === 'missing'}
              onClick={() => void send('email')}
            >
              {preview.email ? `Trimite pe email la ${preview.email}` : 'Clientul nu are email'}
            </Button>
            <Button type="button" buttonStyle="secondary" margin={false} disabled={!isReady} onClick={openWhatsapp}>
              Deschide în WhatsApp
            </Button>
            <Button
              type="button"
              buttonStyle="secondary"
              margin={false}
              disabled={!preview || isModified || problems.length > 0}
              onClick={() =>
                void copyText().then((copied) =>
                  copied ? toast.success('Textul ofertei e copiat.') : toast.error('Nu am putut copia textul.'),
                )
              }
            >
              Copiază textul
            </Button>
            <Button type="button" buttonStyle="subtle" margin={false} onClick={() => setShowPreview((shown) => !shown)}>
              {showPreview ? 'Ascunde oferta' : 'Vezi oferta'}
            </Button>
          </div>

          {showPreview && (
            <div>
              <p style={{ ...styles.muted, margin: '14px 0 0' }}>Subiect: {preview.subject}</p>
              <iframe title="Oferta, cum o vede clientul" srcDoc={preview.html} sandbox="" style={styles.frame} />
              <details style={{ marginTop: '12px' }}>
                <summary>Textul pentru WhatsApp</summary>
                <pre style={styles.pre}>{preview.whatsappText}</pre>
              </details>
            </div>
          )}
        </>
      )}
    </div>
  )
}
