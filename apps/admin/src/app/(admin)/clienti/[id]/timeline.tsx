import { countRo, formatLei, formatWhen } from '@mateka/core/format'
import { REQUEST_STAGE_LABELS } from '@mateka/core/forms/customers'
import type { CustomerDetail, CustomerTimelineEntry } from '@mateka/core/services/customers'
import { FileText, Inbox, type LucideIcon, Paperclip, Send, StickyNote, TriangleAlert } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Card, CardContent } from '@/components/ui/card'

const OFFER_CHANNEL = { email: 'pe email', whatsapp: 'pe WhatsApp' } as const

const Item = ({ icon: Icon, title, when, children }: { icon: LucideIcon; title: ReactNode; when: string; children?: ReactNode }) => (
  <li className="relative flex gap-3 pb-5 last:pb-0">
    <span className="relative z-10 inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-white text-text-2">
      <Icon aria-hidden className="size-4" />
    </span>
    <div className="flex min-w-0 flex-1 flex-col gap-1 pt-1">
      <p className="text-[15px] text-muted-foreground">
        <span className="font-semibold text-ink">{title}</span> · {when}
      </p>
      {children}
    </div>
  </li>
)

const requestLink = (id: number, label = 'Deschide cererea') => (
  <Link href={`/cereri/${id}`} className="inline-flex min-h-11 w-fit items-center text-[15px] font-semibold text-primary-hover underline-offset-4 hover:underline">
    {label}
  </Link>
)

const entry = (item: CustomerTimelineEntry, now: Date) => {
  const when = formatWhen(item.at, now)
  switch (item.kind) {
    case 'request': {
      const { request } = item
      const what = request.firstItem
        ? request.itemCount > 1
          ? `${request.firstItem} și încă ${countRo(request.itemCount - 1, 'un rând', 'rânduri')}`
          : request.firstItem
        : request.needsHelp
          ? 'Vrea ajutor cu lista'
          : 'Fără rânduri'
      return (
        <Item
          key={`request-${request.id}`}
          icon={Inbox}
          title={request.origin === 'site' ? `Cerere de pe site #${request.id}` : `Cerere primită la telefon #${request.id}`}
          when={when}
        >
          <p className="text-base">{what}</p>
          <p className="flex flex-wrap items-center gap-2 text-[15px] text-text-2">
            <span className="rounded-full bg-paper px-2.5 py-0.5 font-semibold text-ink">{REQUEST_STAGE_LABELS[request.stage]}</span>
            {request.offerTotalBani !== null ? <span className="tabular-nums">{formatLei(request.offerTotalBani)}</span> : null}
          </p>
          {request.customerReview ? (
            <p className="flex gap-2 text-[15px] text-ink">
              <TriangleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-primary-hover" />
              De verificat: {request.customerReview}
            </p>
          ) : null}
          {requestLink(request.id)}
        </Item>
      )
    }
    case 'offer': {
      const { offer } = item
      return (
        <Item key={`offer-${offer.id}`} icon={Send} title={`Ofertă trimisă ${OFFER_CHANNEL[offer.sentVia]}`} when={when}>
          <p className="text-base">
            <span className="font-semibold tabular-nums">{formatLei(offer.totalBani)}</span>
            {offer.sentByName ? <span className="text-text-2"> · de {offer.sentByName}</span> : null}
          </p>
          {requestLink(offer.requestId, `La cererea #${offer.requestId}`)}
        </Item>
      )
    }
    case 'note':
      return (
        <Item key={`note-${item.note.id}`} icon={StickyNote} title={item.note.authorName ?? 'Notă'} when={when}>
          <p className="text-base whitespace-pre-line">{item.note.text}</p>
        </Item>
      )
    case 'file':
      return (
        <Item
          key={`file-${item.file.fileId}`}
          icon={item.file.mimeType.startsWith('image/') ? Paperclip : FileText}
          title={item.file.uploadedByName ? `${item.file.uploadedByName} a încărcat un fișier` : 'Fișier încărcat'}
          when={when}
        >
          <a
            href={`/fisiere/${item.file.fileId}`}
            target="_blank"
            rel="noopener"
            className="inline-flex min-h-11 w-fit items-center text-base font-semibold text-primary-hover underline-offset-4 hover:underline"
          >
            {item.file.title || item.file.originalName}
          </a>
        </Item>
      )
  }
}

/** Tot ce s-a întâmplat cu clientul, cele mai noi primele. Cererile și ofertele, doar pentru cine vede cererile. */
export const Timeline = ({ customer, now }: { customer: CustomerDetail; now: Date }) => (
  <Card>
    <CardContent className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-bold">Istoric</h2>
        {customer.sales ? null : (
          <span className="text-[15px] text-muted-foreground">
            Cererile lui le vede doar cine are dreptul „Vede” la Cereri.
          </span>
        )}
      </div>
      {customer.timeline.length === 0 ? (
        <p className="text-base text-muted-foreground">Nimic încă: nicio cerere, notă sau fișier.</p>
      ) : (
        <ol className="relative flex flex-col before:absolute before:top-2 before:bottom-2 before:left-[17px] before:w-px before:bg-line">
          {customer.timeline.map((item) => entry(item, now))}
        </ol>
      )}
      {customer.sales?.truncated ? (
        <p className="text-[15px] text-text-2">Se văd ultimele 100 de cereri și oferte. Restul sunt în lista de cereri.</p>
      ) : null}
    </CardContent>
  </Card>
)
