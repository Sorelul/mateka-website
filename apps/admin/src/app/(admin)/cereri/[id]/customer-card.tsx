'use client'

/**
 * „Clientul”: contactul din cerere (cu „Sună” și „WhatsApp”), schimbarea lui, și clientul de care e legată
 * cererea: rezumatul („4 cereri · a cumpărat de 2 ori”), semnul „de verificat” cu „E clientul bun”, și
 * „Alege alt client” (căutarea din Clienți).
 */
import { countRo, formatDate, TIME_ZONE } from '@mateka/core/format'
import { telHref } from '@mateka/core/forms/customers'
import { REQUEST_LIMITS, type DeliveryMode } from '@mateka/core/forms/requests'
import type { CustomerPickerItem } from '@mateka/core/services/customers-link'
import type { RequestCustomerSummary } from '@mateka/core/services/requests'
import { normalizePhone } from '@mateka/core/search'
import { Mail, MessageCircle, Pencil, Phone, Search, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'

import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

import { confirmCustomerAction, searchCustomersAction, setCustomerAction } from '../actions'
import { useEditor } from './editor'

export type ContactValues = {
  name: string
  phone: string
  email: string
  delivery: DeliveryMode
  address: string
  message: string
  projectNote: string
  needsHelp: boolean
}

const monthFormatter = new Intl.DateTimeFormat('ro-RO', { month: 'long', year: 'numeric', timeZone: TIME_ZONE })

const CustomerPicker = ({ onDone }: { onDone: () => void }) => {
  const editor = useEditor()
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<CustomerPickerItem[]>([])
  const [total, setTotal] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const text = query.trim()
    if (text.length < 2) return
    let stale = false
    const timer = setTimeout(() => {
      searchCustomersAction(text).then(
        (result) => {
          if (stale) return
          if (result.ok) {
            setItems(result.data.items)
            setTotal(result.data.total)
            setError(null)
          } else setError(result.error.message)
        },
        () => {
          if (!stale) setError('Nu am putut căuta clienții. Încearcă din nou.')
        },
      )
    }, 250)
    return () => {
      stale = true
      clearTimeout(timer)
    }
  }, [query])

  const pick = async (customer: CustomerPickerItem) => {
    setBusy(true)
    const result = await editor.save((version) => setCustomerAction({ id: editor.requestId, version, customerId: customer.id }), {
      success: `Am legat cererea de „${customer.name}”.`,
    })
    setBusy(false)
    if (result.ok) onDone()
  }

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <label className="flex min-h-12 items-center gap-2 rounded-[10px] border border-input bg-white px-3.5 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/25">
        <Search aria-hidden className="size-5 shrink-0 text-muted-foreground" />
        <span className="sr-only">Caută clientul</span>
        <input
          type="search"
          value={query}
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Nume, telefon, email sau firmă"
          className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground"
        />
      </label>
      {error ? <p className="text-[15px] font-medium text-destructive">{error}</p> : null}
      {query.trim().length >= 2 && items.length === 0 && !error ? (
        <p className="text-[15px] text-muted-foreground">Niciun client nu se potrivește.</p>
      ) : null}
      {query.trim().length >= 2 && items.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line">
          {items.map((customer) => (
            <li key={customer.id} className="flex items-center justify-between gap-3 py-2">
              <span className="flex min-w-0 flex-col">
                <span className="font-semibold">{customer.name}</span>
                <span className="text-sm text-muted-foreground">
                  {[customer.company, customer.primaryPhone, customer.email, customer.requestCount !== null ? countRo(customer.requestCount, 'o cerere', 'cereri') : null]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void pick(customer)}>
                Leagă
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {total > items.length ? <p className="text-sm text-muted-foreground">Se văd primii {items.length}. Scrie mai mult ca să-l găsești.</p> : null}
      <Button type="button" variant="ghost" size="sm" className="w-fit" onClick={onDone}>
        Renunță
      </Button>
    </div>
  )
}

const ContactForm = ({
  values,
  onSave,
  onCancel,
}: {
  values: ContactValues
  onSave: (values: Partial<ContactValues>) => Promise<Record<string, string> | null>
  onCancel: () => void
}) => {
  const editor = useEditor()
  const [draft, setDraft] = useState(values)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const set = <K extends keyof ContactValues>(key: K, value: ContactValues[K]) => {
    setDraft((current) => ({ ...current, [key]: value }))
    // Formularul deschis cu schimbări: plecarea de pe pagină și trimiterea ofertei așteaptă.
    editor.markDirty('contact', true)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!draft.name.trim()) return setErrors({ name: 'Scrie numele clientului.' })
    setBusy(true)
    // Doar câmpurile din formular (livrarea și adresa se schimbă în „Livrare și mesaj”).
    const { name, phone, email, message, needsHelp, projectNote } = draft
    const problems = await onSave({ name, phone, email, message, needsHelp, projectNote })
    setBusy(false)
    if (problems) return setErrors(problems)
    editor.markDirty('contact', false)
  }

  const field = (key: 'name' | 'phone' | 'email', label: string, mode: 'text' | 'tel' | 'email', max: number) => (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`contact-${key}`}>{label}</Label>
      <Input
        id={`contact-${key}`}
        type={mode}
        value={draft[key]}
        maxLength={max}
        onChange={(event) => set(key, event.target.value)}
        aria-invalid={Boolean(errors[key])}
        aria-describedby={errors[key] ? `contact-${key}-error` : undefined}
      />
      {errors[key] ? (
        <p id={`contact-${key}-error`} className="text-[15px] font-medium text-destructive">
          {errors[key]}
        </p>
      ) : null}
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t border-line pt-4">
      {field('name', 'Numele', 'text', REQUEST_LIMITS.name)}
      {field('phone', 'Telefonul', 'tel', REQUEST_LIMITS.phone)}
      {field('email', 'Emailul (dacă are)', 'email', REQUEST_LIMITS.email)}
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="contact-message">Mesajul clientului</Label>
        <Textarea id="contact-message" rows={2} className="min-h-20" value={draft.message} maxLength={REQUEST_LIMITS.message} onChange={(event) => set('message', event.target.value)} />
      </div>
      <label className="flex min-h-11 items-center gap-2.5 text-base">
        <input type="checkbox" checked={draft.needsHelp} onChange={(event) => set('needsHelp', event.target.checked)} className="size-5 accent-ink" />
        Vrea ajutor cu lista (nu știe exact ce-i trebuie)
      </label>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="contact-project">Ce construiește</Label>
        <Textarea id="contact-project" rows={2} className="min-h-20" value={draft.projectNote} maxLength={REQUEST_LIMITS.projectNote} onChange={(event) => set('projectNote', event.target.value)} />
      </div>
      {errors._ ? (
        <p role="alert" className="text-[15px] font-medium text-destructive">
          {errors._}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Salvez…' : 'Salvează contactul'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>
          Renunță
        </Button>
      </div>
    </form>
  )
}

export const CustomerCard = ({
  contact,
  customer,
  customerLinked,
  customerReview,
  requestNumber,
  saveContact,
  canUpdate,
  seesCustomers,
}: {
  contact: ContactValues
  customer: RequestCustomerSummary | null
  customerLinked: boolean
  customerReview: string | null
  requestNumber: number | null
  saveContact: (values: Partial<ContactValues>) => Promise<Record<string, string> | null>
  canUpdate: boolean
  seesCustomers: boolean
}) => {
  const editor = useEditor()
  const [editing, setEditing] = useState(false)
  const [picking, setPicking] = useState(false)
  const whatsapp = normalizePhone(contact.phone)

  const confirm = async () => {
    await editor.save((version) => confirmCustomerAction({ id: editor.requestId, version }), { success: 'Am confirmat clientul.' })
  }

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-bold">Clientul</h2>
          {canUpdate && !editing ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(true)}>
              <Pencil aria-hidden />
              Schimbă
            </Button>
          ) : null}
        </div>

        <div className="flex flex-col gap-1">
          <span className="text-lg font-semibold">{contact.name}</span>
          {contact.phone ? (
            <a href={telHref(contact.phone)} className="w-fit text-xl font-semibold tabular-nums text-ink hover:underline">
              {contact.phone}
            </a>
          ) : (
            <span className="text-base text-muted-foreground">Fără telefon</span>
          )}
          {contact.email ? (
            <a href={`mailto:${contact.email}`} className="inline-flex w-fit items-center gap-1.5 text-base break-all hover:underline">
              <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              {contact.email}
            </a>
          ) : null}
        </div>

        {contact.phone ? (
          <div className="flex flex-wrap gap-2">
            <a
              href={telHref(contact.phone)}
              className="inline-flex min-h-12 flex-1 basis-32 items-center justify-center gap-2 rounded-lg bg-ink px-4 font-semibold text-white hover:bg-ink-soft focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
            >
              <Phone aria-hidden className="size-5" />
              Sună
            </a>
            {whatsapp ? (
              <a
                href={`https://wa.me/${whatsapp}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-12 flex-1 basis-32 items-center justify-center gap-2 rounded-lg border border-input bg-white px-4 font-semibold hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <MessageCircle aria-hidden className="size-5" />
                WhatsApp
              </a>
            ) : null}
          </div>
        ) : null}

        {editing ? (
          <ContactForm
            values={contact}
            onCancel={() => {
              editor.markDirty('contact', false)
              setEditing(false)
            }}
            onSave={async (values) => {
              const problems = await saveContact(values)
              if (!problems) {
                setEditing(false)
                toast.success('Am salvat contactul.')
              }
              return problems
            }}
          />
        ) : null}

        {!customerLinked ? (
          <Alert variant="warning">
            <TriangleAlert aria-hidden />
            <div className="flex flex-col gap-1">
              <p className="font-semibold">Cererea nu e legată de niciun client.</p>
              {customerReview ? <p>{customerReview}</p> : null}
            </div>
          </Alert>
        ) : customerReview ? (
          <Alert variant="warning">
            <TriangleAlert aria-hidden />
            <div className="flex flex-col items-start gap-2">
              <p className="font-semibold">De verificat</p>
              <p>{customerReview}</p>
              {canUpdate ? (
                <Button type="button" size="sm" variant="outline" onClick={() => void confirm()} disabled={editor.saving}>
                  E clientul bun
                </Button>
              ) : null}
            </div>
          </Alert>
        ) : null}

        {customerLinked && !customer && !seesCustomers ? (
          <p className="border-t border-line pt-4 text-[15px] text-text-2">
            Cererea e legată de un client. Ca să vezi cine e și ce a mai cerut, îți trebuie dreptul „Vede” la Clienți.
          </p>
        ) : null}
        {customer ? (
          <ul className="flex flex-col gap-1 border-t border-line pt-4 text-[15px] text-text-2">
            <li>
              {seesCustomers ? (
                <Link href={`/clienti/${customer.id}`} className="font-semibold text-ink hover:underline">
                  {customer.name}
                </Link>
              ) : (
                <span className="font-semibold text-ink">{customer.name}</span>
              )}
              {customer.company && customer.company !== customer.name ? ` · ${customer.company}` : ''}
            </li>
            <li>Client din {monthFormatter.format(new Date(customer.createdAt))}</li>
            <li>
              {countRo(customer.requestCount, 'O cerere', 'cereri')}
              {requestNumber && requestNumber > 1 ? ` · asta e a ${requestNumber}-a` : ''}
              {customer.wonCount > 0 ? ` · a cumpărat ${customer.wonCount === 1 ? 'o dată' : `de ${customer.wonCount} ori`}` : ''}
            </li>
            {customer.previousRequest ? (
              <li>
                Cererea dinainte:{' '}
                <Link href={`/cereri/${customer.previousRequest.id}`} className="text-ink underline-offset-4 hover:underline">
                  {formatDate(new Date(customer.previousRequest.createdAt))}
                  {customer.previousRequest.firstItem ? `, ${customer.previousRequest.firstItem}` : ''}
                </Link>
              </li>
            ) : null}
            {seesCustomers && customer.otherRequestCount > 0 ? (
              <li>
                <Link href={`/clienti/${customer.id}`} className="font-semibold text-primary-hover underline-offset-4 hover:underline">
                  Vezi tot ce a cerut până acum
                </Link>
              </li>
            ) : null}
          </ul>
        ) : null}

        {canUpdate ? (
          picking ? (
            <CustomerPicker onDone={() => setPicking(false)} />
          ) : (
            <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setPicking(true)}>
              {!customerLinked ? 'Alege clientul' : 'Alege alt client'}
            </Button>
          )
        ) : null}
      </CardContent>
    </Card>
  )
}
