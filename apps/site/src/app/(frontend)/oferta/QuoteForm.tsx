'use client'

import { Camera, Check, ImageOff, Minus, Plus, Trash2 } from 'lucide-react'
import Image from 'next/image'
import Link from 'next/link'
import {
  startTransition,
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from 'react'

import {
  lineVolumeM3,
  QUOTE_ATTACHMENT_ACCEPT,
  QUOTE_ATTACHMENT_MAX_BYTES,
  roundVolume,
} from '@mateka/core/forms/requests-math'

import { Button } from '@/components/ui/button'
import { track } from '@/lib/analytics'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { telHref } from '@/lib/contact'
import type { LumberCatalogType, LumberSection } from '@/lib/lumber-catalog'
import { clearLumberList, replaceLumberList, useLumberList, type LumberListLine } from '@/lib/lumber-list'
import { clearQuoteList, removeFromQuoteList, setQuoteListQuantity, useQuoteList } from '@/lib/quote-list'
import { countLabel, formatDecimal, formatVolume, type LumberType } from '@/lib/lumber'

import { submitQuoteRequest, type SubmitQuoteState } from './actions'

type Props = {
  catalog: LumberCatalogType[]
  phones: string[]
  responseTime: string | null
  /** Produsul de cherestea de pe care s-a venit (din pagina de produs), ca primul rând să fie deja ales. */
  initialProductId?: number | null
}

type Row = {
  key: number
  type: LumberType
  productId: number
  lengthM: number
  /** text, ca utilizatorul să poată șterge câmpul fără să sară la 0 */
  quantity: string
}

const PREFERRED_LENGTH_M = 4
const SHRINK_ABOVE_BYTES = 1_500_000
/**
 * Cu atât de puține bucăți de cherestea și nimic altceva în cerere, întrebăm o dată dacă e tot:
 * de obicei e o greșeală (o singură riglă) sau clientul nu știe cât îi trebuie.
 */
const SMALL_LUMBER_PIECES = 3

const fieldLabel = 'text-[13px] font-semibold tracking-[0.06em] text-muted-foreground uppercase'
const selectClass =
  'h-12 w-full min-w-0 rounded-lg border-[1.5px] border-input bg-white px-3 text-base text-foreground focus-visible:border-ring'

const pickLength = (section: LumberSection, wanted?: number): number => {
  if (wanted !== undefined && section.lengthsM.includes(wanted)) return wanted
  if (section.lengthsM.includes(PREFERRED_LENGTH_M)) return PREFERRED_LENGTH_M
  return section.lengthsM[0]
}

const parseQuantity = (value: string): number => {
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

/** Pozele de pe telefon au 3–8 MB; le micșorăm la ~2000 px înainte de trimitere. */
async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size < SHRINK_ABOVE_BYTES) return file
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 2000 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * scale)
    canvas.height = Math.round(bitmap.height * scale)
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82))
    if (!blob) return file
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' })
  } catch {
    return file // ex.: HEIC în browsere care nu îl pot decoda; trimitem originalul
  }
}

export function QuoteForm({ catalog, phones, responseTime, initialProductId }: Props) {
  const { sectionsById, typeById } = useMemo(() => {
    const sections = new Map<number, LumberSection>()
    const types = new Map<number, LumberType>()
    for (const group of catalog) {
      for (const section of group.sections) {
        sections.set(section.productId, section)
        types.set(section.productId, group.type)
      }
    }
    return { sectionsById: sections, typeById: types }
  }, [catalog])

  const firstRow = (key: number, preferredProductId?: number | null): Row | null => {
    const preferredGroup = preferredProductId
      ? catalog.find((group) => group.sections.some((section) => section.productId === preferredProductId))
      : undefined
    const group = preferredGroup ?? catalog[0]
    const section = group?.sections.find((item) => item.productId === preferredProductId) ?? group?.sections[0]
    if (!group || !section) return null
    return { key, type: group.type, productId: section.productId, lengthM: pickLength(section), quantity: '' }
  }

  /**
   * Rândurile din lista salvată în browser (făcută pe pagina Cherestea), fără dimensiunile sau lungimile
   * care între timp nu mai sunt pe site. Produsul de pe care s-a venit se adaugă la sfârșit, gol, dacă nu
   * e deja în listă; fără nimic din toate astea, un rând gol, ca până acum.
   */
  const rowsFromList = (lines: LumberListLine[]): Row[] => {
    const listed: Row[] = []
    for (const line of lines) {
      const section = sectionsById.get(line.productId)
      const type = typeById.get(line.productId)
      if (!section || !type || !section.lengthsM.includes(line.lengthM)) continue
      listed.push({
        key: listed.length + 1,
        type,
        productId: line.productId,
        lengthM: line.lengthM,
        quantity: String(line.quantity),
      })
    }
    const needsPreferred = initialProductId ? !listed.some((row) => row.productId === initialProductId) : listed.length === 0
    if (!needsPreferred) return listed
    const extra = firstRow(listed.length + 1, initialProductId)
    return extra ? [...listed, extra] : listed
  }

  // Până la prima modificare, formularul arată lista salvată (pe server și la hidratare e goală, apoi
  // apare). De la prima modificare rândurile sunt ale formularului, care le scrie înapoi în listă.
  const storedLumber = useLumberList()
  const [editedRows, setEditedRows] = useState<Row[] | null>(null)
  const rows = editedRows ?? rowsFromList(storedLumber)
  const listedProducts = useQuoteList()
  const [delivery, setDelivery] = useState<'pickup' | 'city' | 'county'>('pickup')
  const [fileName, setFileName] = useState('')
  const [clientError, setClientError] = useState('')
  const [state, dispatch, isPending] = useActionState<SubmitQuoteState, FormData>(submitQuoteRequest, {
    status: 'idle',
  })
  const [isPreparing, setIsPreparing] = useState(false)
  // „Nu știu exact ce-mi trebuie”: clientul spune ce construiește, iar lista o facem noi la telefon.
  const [project, setProject] = useState('')
  const [helpOpen, setHelpOpen] = useState(false)
  const [helpFocusRequest, setHelpFocusRequest] = useState(0)
  const [smallCheckOpen, setSmallCheckOpen] = useState(false)
  const smallConfirmedRef = useRef(false)
  const smallCheckRef = useRef<HTMLHeadingElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  // Formularul se trimite doar prin JavaScript. Până se încarcă React, browserul l-ar trimite singur,
  // ca GET: datele clientului ar ajunge în adresa paginii, iar cererea nu s-ar salva.
  const isHydrated = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const topRef = useRef<HTMLDivElement>(null)
  const errorRef = useRef<HTMLParagraphElement>(null)

  useEffect(() => {
    if (state.status === 'success') {
      topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      // „generate_lead” e evenimentul recomandat de GA4 pentru un client nou; se marchează ca „key event”.
      track('generate_lead', { form: 'cerere_oferta', summary: state.summary })
      clearQuoteList()
      clearLumberList()
    }
    if (state.status === 'error') {
      errorRef.current?.focus()
      track('quote_error', { message: state.message })
    }
  }, [state])

  useEffect(() => {
    if (smallCheckOpen) smallCheckRef.current?.focus()
  }, [smallCheckOpen])

  useEffect(() => {
    if (helpFocusRequest === 0) return
    // Întâi focus (sare imediat la câmp), apoi centrare lină: derularea lină singură se poate opri
    // când panoul de întrebare dispare și pagina se scurtează.
    const field = document.getElementById('proiect')
    field?.focus()
    field?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [helpFocusRequest])

  /** Fiecare schimbare ajunge și în lista salvată, ca s-o vadă pagina Cherestea și antetul. */
  const commitRows = (next: Row[]) => {
    setEditedRows(next)
    replaceLumberList(
      next.map((row) => ({ productId: row.productId, lengthM: row.lengthM, quantity: parseQuantity(row.quantity) })),
    )
  }

  const updateRow = (key: number, change: (row: Row) => Row) =>
    commitRows(rows.map((row) => (row.key === key ? change(row) : row)))

  const changeType = (key: number, type: LumberType) =>
    updateRow(key, (row) => {
      const section = catalog.find((group) => group.type === type)?.sections[0]
      if (!section) return row
      return { ...row, type, productId: section.productId, lengthM: pickLength(section, row.lengthM) }
    })

  const changeSection = (key: number, productId: number) =>
    updateRow(key, (row) => {
      const section = sectionsById.get(productId)
      if (!section) return row
      return { ...row, productId, lengthM: pickLength(section, row.lengthM) }
    })

  const stepQuantity = (key: number, delta: number) =>
    updateRow(key, (row) => ({ ...row, quantity: String(Math.max(1, parseQuantity(row.quantity) + delta)) }))

  const addRow = () => {
    const key = rows.reduce((max, row) => Math.max(max, row.key), 0) + 1
    const last = rows[rows.length - 1]
    if (!last) {
      const first = firstRow(key)
      commitRows(first ? [first] : [])
      return
    }
    // Rândul nou pornește de la ultimul (de obicei se cer mai multe lungimi din același tip).
    commitRows([...rows, { ...last, key, quantity: '' }])
  }

  const removeRow = (key: number) => commitRows(rows.filter((row) => row.key !== key))

  const computed = rows.map((row) => {
    const section = sectionsById.get(row.productId)
    const quantity = parseQuantity(row.quantity)
    // Același calcul ca serverul (volumul rândului, rotunjit), ca estimarea să fie cifra din cerere.
    const volume = section
      ? (lineVolumeM3({ kind: 'lumber', thicknessCm: section.thicknessCm, widthCm: section.widthCm, lengthM: row.lengthM, quantity }) ?? 0)
      : 0
    return { row, section, quantity, volume }
  })
  const totalPieces = computed.reduce((sum, item) => sum + item.quantity, 0)
  const totalVolume = roundVolume(computed.reduce((sum, item) => sum + item.volume, 0))
  const projectText = project.trim()

  // Doar câteva bucăți de cherestea, fără alte produse, poză sau descriere: cererea pare incompletă.
  const looksIncomplete = (hasFile: boolean) =>
    totalPieces > 0 &&
    totalPieces <= SMALL_LUMBER_PIECES &&
    listedProducts.length === 0 &&
    !hasFile &&
    !projectText
  const typeLabels = new Map(catalog.map((group) => [group.type, group.label]))
  const pickedLumber = computed
    .filter((item) => item.quantity > 0)
    .map(({ row, section, quantity }) =>
      `${quantity} × ${typeLabels.get(row.type) ?? ''} ${section?.label ?? ''}, ${formatDecimal(row.lengthM)} m`.replace(/\s+/g, ' '),
    )
  // Panoul se închide singur dacă între timp clientul a adăugat ceva.
  const showSmallCheck = smallCheckOpen && looksIncomplete(fileName !== '')

  const openHelp = (from: 'link' | 'intrebare') => {
    if (from === 'intrebare') {
      setSmallCheckOpen(false)
      track('quote_check', { choice: 'ajutor' })
    }
    setHelpOpen(true)
    setHelpFocusRequest((count) => count + 1)
  }

  const confirmSmallOrder = () => {
    smallConfirmedRef.current = true
    setSmallCheckOpen(false)
    track('quote_check', { choice: 'doar_atat' })
    formRef.current?.requestSubmit()
  }

  const addMoreLumber = () => {
    setSmallCheckOpen(false)
    track('quote_check', { choice: 'mai_adaug' })
    const last = rows[rows.length - 1]
    const field = last ? document.getElementById(`buc-${last.key}`) : null
    field?.focus()
    field?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formData = new FormData(event.currentTarget)
    const attachment = formData.get('attachment')
    const hasFile = attachment instanceof File && attachment.size > 0

    // Cheresteaua e opțională: dacă niciun rând nu are bucăți, secțiunea se ignoră. Dacă unele au și
    // altele nu, cerem completarea, altfel s-ar pierde un rând fără ca clientul să știe.
    const usesLumber = computed.some((item) => item.quantity > 0)
    const emptyIndex = usesLumber ? computed.findIndex((item) => item.quantity === 0) : -1
    if (emptyIndex !== -1) {
      setClientError(`Scrie câte bucăți vrei pe rândul ${emptyIndex + 1} de cherestea (sau șterge rândul).`)
      document.getElementById(`buc-${rows[emptyIndex].key}`)?.focus()
      return
    }
    if (!usesLumber && listedProducts.length === 0 && !hasFile && !projectText) {
      setClientError(
        'Adaugă cel puțin o dimensiune de cherestea (cu numărul de bucăți), un produs din catalog, o poză cu lista sau spune-ne ce construiești.',
      )
      if (rows[0]) document.getElementById(`buc-${rows[0].key}`)?.focus()
      return
    }
    const smallOrder = looksIncomplete(hasFile)
    if (smallOrder && !smallConfirmedRef.current) {
      setClientError('')
      setSmallCheckOpen(true)
      return
    }
    setSmallCheckOpen(false)
    setClientError('')
    formData.set('project', projectText)
    if (smallOrder) formData.set('smallConfirmed', '1')
    formData.set(
      'rows',
      JSON.stringify(
        computed
          .filter((item) => item.quantity > 0)
          .map(({ row, quantity }) => ({ productId: row.productId, lengthM: row.lengthM, quantity })),
      ),
    )
    formData.set('products', JSON.stringify(listedProducts.map(({ productId, quantity }) => ({ productId, quantity }))))
    // De unde a venit clientul (pagină, referrer, campanie), citit abia la trimitere.
    const params = new URLSearchParams(window.location.search)
    formData.set('page', window.location.pathname)
    formData.set('referrer', document.referrer)
    for (const key of ['utm_source', 'utm_medium', 'utm_campaign']) formData.set(key, params.get(key) ?? '')

    if (hasFile) {
      setIsPreparing(true)
      const prepared = await shrinkImage(attachment)
      setIsPreparing(false)
      // Limita serverului e 11 MB; verificăm aici ca să dăm un mesaj clar, nu o eroare de rețea.
      if (prepared.size > QUOTE_ATTACHMENT_MAX_BYTES) {
        setClientError('Fișierul atașat e prea mare (maxim 10 MB). Fă o poză mai mică sau trimite-l pe WhatsApp.')
        return
      }
      formData.set('attachment', prepared)
    } else {
      formData.delete('attachment')
    }
    startTransition(() => dispatch(formData))
  }

  if (state.status === 'success') {
    return (
      <div ref={topRef} className="scroll-mt-6">
        <section
          role="status"
          data-clarity-mask="true"
          className="flex flex-col items-start gap-4 rounded-lg border border-line bg-white p-6 sm:p-12"
        >
          <span className="flex size-14 items-center justify-center rounded-full bg-success text-white">
            <Check className="size-7" strokeWidth={2.4} aria-hidden="true" />
          </span>
          <h2 className="display text-[44px]">Am primit cererea ta</h2>
          <p className="max-w-[34em] text-lg">
            Am primit {state.summary}.{' '}
            {state.phone ? `Te sunăm la ${state.phone}` : 'Te sunăm'}
            {responseTime ? ` ${responseTime}` : ''} cu prețul.
          </p>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3 pt-2">
            <Button type="button" variant="outlineInk" size="lg" onClick={() => window.location.reload()}>
              Fă o listă nouă
            </Button>
            <Link href="/" className="font-semibold underline underline-offset-4">
              Înapoi la prima pagină
            </Link>
          </div>
        </section>
      </div>
    )
  }

  const busy = isPending || isPreparing
  const errorMessage = clientError || (state.status === 'error' ? state.message : '')

  return (
    <div ref={topRef} className="scroll-mt-6">
      {/* data-clarity-mask: înregistrările Clarity nu arată ce scrie clientul (nume, telefon, adresă). */}
      <form ref={formRef} onSubmit={handleSubmit} noValidate data-clarity-mask="true" className="flex flex-col gap-5">
        {/* 1. Cherestea */}
        <section
          id="cherestea"
          aria-labelledby="pas-lista"
          className="flex scroll-mt-6 flex-col gap-1 rounded-lg border border-line bg-white p-4 sm:p-7"
        >
          <StepTitle id="pas-lista" number={1}>
            Cherestea pe dimensiuni
          </StepTitle>
          <p className="mt-1.5 mb-2.5 text-base text-muted-foreground">
            Exemplu: 20 de scânduri de 2,5 × 15 cm, lungi de 4 m. Dacă nu ai nevoie de cherestea, lasă rândul gol.
          </p>

          {computed.map(({ row, section, volume }, index) => {
            const sections = catalog.find((group) => group.type === row.type)?.sections ?? []
            return (
              <div key={row.key} className="flex flex-col gap-2 border-t border-[#ece8e0] pt-3.5 pb-4.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[13px] font-bold tracking-[0.08em] text-muted-foreground uppercase">
                    Rândul {index + 1}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => removeRow(row.key)}
                    disabled={rows.length <= 1}
                    aria-label={`Șterge rândul ${index + 1}`}
                    className="text-[15px] text-muted-foreground"
                  >
                    <Trash2 aria-hidden="true" />
                    Șterge
                  </Button>
                </div>
                <div className="flex flex-wrap items-end gap-3">
                  <div className="flex min-w-0 flex-[1.3_1_140px] flex-col gap-1">
                    <label htmlFor={`tip-${row.key}`} className={fieldLabel}>
                      Tip
                    </label>
                    <select
                      id={`tip-${row.key}`}
                      value={row.type}
                      onChange={(event) => changeType(row.key, event.target.value as LumberType)}
                      className={`${selectClass} font-semibold`}
                    >
                      {catalog.map((group) => (
                        <option key={group.type} value={group.type}>
                          {group.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex min-w-0 flex-[1.4_1_150px] flex-col gap-1">
                    <label htmlFor={`sectiune-${row.key}`} className={fieldLabel}>
                      Dimensiune
                    </label>
                    <select
                      id={`sectiune-${row.key}`}
                      value={row.productId}
                      onChange={(event) => changeSection(row.key, Number(event.target.value))}
                      className={`${selectClass} tabular-nums`}
                    >
                      {sections.map((option) => (
                        <option key={option.productId} value={option.productId}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex min-w-0 flex-[1_1_100px] flex-col gap-1">
                    <label htmlFor={`lungime-${row.key}`} className={fieldLabel}>
                      Lungime
                    </label>
                    <select
                      id={`lungime-${row.key}`}
                      value={row.lengthM}
                      onChange={(event) => updateRow(row.key, (current) => ({ ...current, lengthM: Number(event.target.value) }))}
                      className={`${selectClass} tabular-nums`}
                    >
                      {(section?.lengthsM ?? []).map((length) => (
                        <option key={length} value={length}>
                          {formatDecimal(length)} m
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex min-w-0 flex-[1.3_1_140px] flex-col gap-1">
                    <label htmlFor={`buc-${row.key}`} className={fieldLabel}>
                      Bucăți
                    </label>
                    <div className="flex h-12">
                      <button
                        type="button"
                        onClick={() => stepQuantity(row.key, -1)}
                        aria-label={`O bucată mai puțin, rândul ${index + 1}`}
                        className="flex w-11 shrink-0 items-center justify-center rounded-l-lg border-[1.5px] border-r-0 border-input bg-paper hover:bg-muted"
                      >
                        <Minus className="size-5" aria-hidden="true" />
                      </button>
                      {/* Text, nu „number”: o literă scăpată („e”, „-”) nu mai golește câmpul (și rândul din listă). */}
                      <input
                        id={`buc-${row.key}`}
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        placeholder="ex. 20"
                        value={row.quantity}
                        onChange={(event) =>
                          updateRow(row.key, (current) => ({ ...current, quantity: event.target.value.replace(/\D/g, '').slice(0, 5) }))
                        }
                        className="h-12 w-full min-w-0 border-[1.5px] border-input bg-white px-1.5 text-center text-lg font-bold tabular-nums placeholder:text-base placeholder:font-normal focus-visible:border-ring"
                      />
                      <button
                        type="button"
                        onClick={() => stepQuantity(row.key, 1)}
                        aria-label={`O bucată în plus, rândul ${index + 1}`}
                        className="flex w-11 shrink-0 items-center justify-center rounded-r-lg border-[1.5px] border-l-0 border-input bg-paper hover:bg-muted"
                      >
                        <Plus className="size-5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                  <div className="flex min-w-0 flex-[1_1_96px] flex-col gap-1">
                    <span className={fieldLabel}>Volum</span>
                    <output
                      htmlFor={`buc-${row.key} sectiune-${row.key} lungime-${row.key}`}
                      className="flex h-12 items-center font-heading text-2xl font-bold whitespace-nowrap tabular-nums"
                    >
                      {volume > 0 ? formatVolume(volume) : '—'}
                    </output>
                  </div>
                </div>
              </div>
            )
          })}

          <Button type="button" variant="outline" size="lg" onClick={addRow} className="border-[1.5px] border-dashed border-ink font-bold">
            <Plus aria-hidden="true" />
            Adaugă încă o dimensiune
          </Button>

          <div
            className="mt-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 rounded-md bg-ink px-5 py-4.5 text-paper"
            aria-live="polite"
          >
            <span className="font-semibold">
              {countLabel(rows.length, 'dimensiune', 'dimensiuni')} · {countLabel(totalPieces, 'bucată', 'bucăți')}
            </span>
            <span className="flex items-baseline gap-3">
              <span className="text-sm tracking-[0.08em] text-ink-muted uppercase">Volum total</span>
              <span className="font-heading text-4xl leading-none font-bold tabular-nums">{formatVolume(totalVolume)}</span>
            </span>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3 rounded-md border-[1.5px] border-dashed border-input p-4.5">
            <Camera className="size-7 shrink-0" strokeWidth={1.6} aria-hidden="true" />
            <div className="flex min-w-55 flex-1 flex-col gap-0.5">
              <label htmlFor="poza" className="font-bold">
                Ai lista scrisă pe hârtie?
              </label>
              <span className="text-[15px] text-muted-foreground">
                Fă-i o poză și o trecem noi în ofertă. Merge și o schiță.
              </span>
            </div>
            <input
              id="poza"
              name="attachment"
              type="file"
              accept={QUOTE_ATTACHMENT_ACCEPT}
              onChange={(event) => setFileName(event.target.files?.[0]?.name ?? '')}
              className="min-w-0 flex-1 basis-55 text-[15px] file:mr-3 file:h-11 file:rounded-md file:border-[1.5px] file:border-ink file:bg-white file:px-4 file:font-semibold"
            />
            {fileName && <span className="basis-full text-[15px] font-semibold text-success">Atașat: {fileName}</span>}
          </div>

          <div className="mt-4 flex flex-col gap-1.5 rounded-md bg-paper p-4.5">
            {helpOpen ? (
              <>
                <label htmlFor="proiect" className="font-bold">
                  Spune-ne ce construiești
                </label>
                <span id="proiect-ajutor" className="text-[15px] text-muted-foreground">
                  Te sunăm și facem lista împreună. Dacă ai o schiță, atașeaz-o mai sus.
                </span>
                <Textarea
                  id="proiect"
                  aria-describedby="proiect-ajutor"
                  rows={3}
                  maxLength={1500}
                  value={project}
                  onChange={(event) => setProject(event.target.value)}
                  placeholder="Ex.: un foișor de 3 × 4 m, acoperiș pentru o magazie de 20 m², un gard de 15 m"
                  className="bg-white"
                />
              </>
            ) : (
              <button type="button" onClick={() => openHelp('link')} className="flex flex-col items-start gap-0.5 text-left">
                <span className="font-bold underline underline-offset-4">
                  Nu știi exact ce dimensiuni sau câte bucăți îți trebuie?
                </span>
                <span className="text-[15px] text-muted-foreground">Spune-ne ce construiești și facem noi lista.</span>
              </button>
            )}
          </div>
        </section>

        {/* 2. Alte produse (adăugate din catalog) */}
        <section aria-labelledby="pas-produse" className="flex flex-col gap-3 rounded-lg border border-line bg-white p-4 sm:p-7">
          <StepTitle id="pas-produse" number={2}>
            Alte produse
          </StepTitle>
          {listedProducts.length === 0 ? (
            <p className="text-base text-muted-foreground">
              Poți adăuga în cerere și produse din{' '}
              <Link href="/catalog" className="font-semibold text-foreground underline underline-offset-2">
                catalog
              </Link>
              : pavaje, prefabricate, BCA, vopsele, spume și altele. Apasă „Adaugă în cererea de ofertă” pe pagina
              produsului.
            </p>
          ) : (
            <ul className="flex flex-col">
              {listedProducts.map((item) => (
                <li
                  key={item.productId}
                  className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-[#ece8e0] py-3.5 first:border-t-0"
                >
                  <span className="relative size-16 shrink-0 overflow-hidden rounded-md border border-line bg-paper">
                    {item.imageUrl ? (
                      <Image
                        src={item.imageUrl}
                        alt=""
                        fill
                        sizes="64px"
                        className="object-cover"
                        // Liste salvate în browser înainte de mutare: adresa veche trimite (301) la /poze/<id>,
                        // iar optimizarea din next/image nu urmează redirecturi; browserul da.
                        unoptimized={item.imageUrl.startsWith('/api/media/file/')}
                      />
                    ) : (
                      <ImageOff className="m-auto mt-5 size-5 text-muted-foreground" aria-hidden="true" />
                    )}
                  </span>
                  <Link
                    href={`/produs/${item.slug}`}
                    className="min-w-40 flex-1 font-semibold underline-offset-2 hover:underline"
                  >
                    {item.title}
                  </Link>
                  <div className="flex h-12">
                    <button
                      type="button"
                      onClick={() => setQuoteListQuantity(item.productId, item.quantity - 1)}
                      aria-label={`Mai puțin: ${item.title}`}
                      className="flex w-11 items-center justify-center rounded-l-lg border-[1.5px] border-r-0 border-input bg-paper hover:bg-muted"
                    >
                      <Minus className="size-5" aria-hidden="true" />
                    </button>
                    <input
                      type="number"
                      inputMode="numeric"
                      min={1}
                      aria-label={`Cantitate: ${item.title}`}
                      value={item.quantity}
                      onChange={(event) =>
                        setQuoteListQuantity(item.productId, Number.parseInt(event.target.value, 10) || 1)
                      }
                      className="h-12 w-16 border-[1.5px] border-input bg-white text-center text-lg font-bold tabular-nums [appearance:textfield] focus-visible:border-ring [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      onClick={() => setQuoteListQuantity(item.productId, item.quantity + 1)}
                      aria-label={`Mai mult: ${item.title}`}
                      className="flex w-11 items-center justify-center rounded-r-lg border-[1.5px] border-l-0 border-input bg-paper hover:bg-muted"
                    >
                      <Plus className="size-5" aria-hidden="true" />
                    </button>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => removeFromQuoteList(item.productId)}
                    aria-label={`Scoate din cerere: ${item.title}`}
                    className="text-[15px] text-muted-foreground"
                  >
                    <Trash2 aria-hidden="true" />
                    Scoate
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* 3. Date de contact */}
        <section aria-labelledby="pas-date" className="flex flex-col gap-4.5 rounded-lg border border-line bg-white p-4 sm:p-7">
          <StepTitle id="pas-date" number={3}>
            Unde îți trimitem prețul
          </StepTitle>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(240px,100%),1fr))] gap-4">
            <Field id="nume" label="Nume" required>
              <Input id="nume" name="name" autoComplete="name" required />
            </Field>
            <Field id="telefon" label="Telefon" required>
              <Input id="telefon" name="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="07xx xxx xxx" required />
            </Field>
            <Field id="email" label="Email" hint="(opțional)">
              <Input id="email" name="email" type="email" autoComplete="email" />
            </Field>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="pb-2 text-[15px] font-semibold">Cum iei marfa</legend>
            <div className="flex flex-wrap gap-2.5">
              <DeliveryOption value="pickup" current={delivery} onSelect={setDelivery} title="Ridic de la depozit" note="Str. Taberei 47" />
              <DeliveryOption value="city" current={delivery} onSelect={setDelivery} title="Livrare în Tulcea" />
              <DeliveryOption value="county" current={delivery} onSelect={setDelivery} title="Livrare în județ" />
            </div>
          </fieldset>

          {delivery !== 'pickup' && (
            <Field id="adresa" label="Adresa de livrare" required>
              <Input id="adresa" name="address" autoComplete="street-address" placeholder="Localitate, stradă, număr" required />
            </Field>
          )}

          <Field id="mesaj" label="Mesaj" hint="(opțional)">
            <Textarea
              id="mesaj"
              name="message"
              rows={3}
              placeholder="Ex.: am nevoie de marfă până vineri, sau o dimensiune care nu e în listă"
            />
          </Field>

          <div className="flex flex-col gap-1.5">
            <label className="flex cursor-pointer items-start gap-3 text-[15px] text-[#4a453f]">
              <input type="checkbox" name="consent" required className="mt-0.5 size-5.5 shrink-0 accent-ink" />
              <span>
                Sunt de acord ca Mateka să folosească aceste date ca să-mi răspundă la cerere și să păstreze istoricul
                cererilor mele. *
              </span>
            </label>
            {/* În afara etichetei (un link în etichetă încurcă bifa) și într-o filă nouă, ca formularul completat pe jumătate să nu se piardă. */}
            <Link
              href="/politica-de-confidentialitate"
              target="_blank"
              rel="noopener"
              className="ml-8.5 w-fit text-[15px] font-semibold text-foreground underline underline-offset-2"
            >
              Cum folosim datele
              <span className="font-normal text-muted-foreground"> (se deschide în filă nouă)</span>
            </Link>
          </div>

          {/* Capcană pentru boți: ascunsă pentru oameni */}
          <div aria-hidden="true" className="absolute -left-[10000px] size-px overflow-hidden">
            <label>
              Site web
              <input type="text" name="website" tabIndex={-1} autoComplete="off" />
            </label>
          </div>

          {showSmallCheck && (
            <div role="group" aria-labelledby="doar-atat" className="flex flex-col gap-3 rounded-md border-[1.5px] border-ink bg-paper p-4.5">
              <h3 id="doar-atat" ref={smallCheckRef} tabIndex={-1} className="text-xl font-bold outline-none">
                Doar atât îți trebuie?
              </h3>
              <p>
                Ai cerut {countLabel(totalPieces, 'bucată', 'bucăți')} de cherestea: {pickedLumber.join('; ')}. Dacă mai ai
                nevoie de ceva, adaugă acum și primești prețul pe toată lista.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <Button type="button" size="lg" onClick={confirmSmallOrder}>
                  Da, doar atât
                </Button>
                <Button type="button" variant="outlineInk" size="lg" onClick={addMoreLumber}>
                  Nu, mai adaug
                </Button>
                <Button type="button" variant="outlineInk" size="lg" onClick={() => openHelp('intrebare')}>
                  Nu știu cât îmi trebuie
                </Button>
              </div>
            </div>
          )}

          {errorMessage && (
            <p
              ref={errorRef}
              tabIndex={-1}
              role="alert"
              className="rounded-md bg-[#fbeae1] px-3.5 py-3 font-semibold text-[#8a2e0c]"
            >
              {errorMessage}
            </p>
          )}

          <noscript>
            <p className="rounded-md bg-[#fbeae1] px-3.5 py-3 font-semibold text-[#8a2e0c]">
              Formularul are nevoie de JavaScript. Pornește-l în browser sau sună-ne la numerele de mai jos.
            </p>
          </noscript>

          {/* Cât timp întrebăm „Doar atât?”, răspunsul vine din butoanele panoului, nu de aici. */}
          <Button type="submit" size="xl" disabled={busy || !isHydrated} className={showSmallCheck ? 'hidden' : 'w-full'}>
            {!isHydrated
              ? 'Se încarcă formularul…'
              : isPreparing
                ? 'Pregătim poza…'
                : isPending
                  ? 'Se trimite…'
                  : 'Trimite cererea de ofertă'}
          </Button>
          {phones.length > 0 && (
            <p className="text-center text-[15px] text-muted-foreground">
              Preferi la telefon?{' '}
              {phones.map((phone, index) => (
                <span key={phone}>
                  {index > 0 ? ' sau ' : ''}
                  <a href={telHref(phone)} className="font-semibold text-foreground underline underline-offset-2">
                    {phone}
                  </a>
                </span>
              ))}
            </p>
          )}
        </section>
      </form>
    </div>
  )
}

function StepTitle({ id, number, children }: { id: string; number: number; children: ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-ink font-bold text-white">
        {number}
      </span>
      <h2 id={id} className="text-[22px] font-bold">
        {children}
      </h2>
    </div>
  )
}

function Field({
  id,
  label,
  hint,
  required,
  children,
}: {
  id: string
  label: string
  hint?: string
  required?: boolean
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-[15px] font-semibold">
        {label}
        {required ? ' *' : ''}
        {hint ? <span className="font-normal text-muted-foreground"> {hint}</span> : null}
      </label>
      {children}
    </div>
  )
}

function DeliveryOption({
  value,
  current,
  onSelect,
  title,
  note,
}: {
  value: 'pickup' | 'city' | 'county'
  current: string
  onSelect: (value: 'pickup' | 'city' | 'county') => void
  title: string
  note?: string
}) {
  return (
    <label className="flex min-h-13 flex-[1_1_200px] cursor-pointer items-center gap-2.5 rounded-lg border-[1.5px] border-input px-3.5 py-2.5 has-[:checked]:border-ink has-[:checked]:bg-paper">
      <input
        type="radio"
        name="delivery"
        value={value}
        checked={current === value}
        onChange={() => onSelect(value)}
        className="size-5 shrink-0 accent-ink"
      />
      <span>
        <span className="block font-semibold">{title}</span>
        {note && <span className="block text-sm text-muted-foreground">{note}</span>}
      </span>
    </label>
  )
}
