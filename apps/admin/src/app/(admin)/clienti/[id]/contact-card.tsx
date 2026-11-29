import { CUSTOMER_KIND_LABELS, telHref, whatsappHref } from '@mateka/core/forms/customers'
import type { CustomerDetail } from '@mateka/core/services/customers'
import { Mail, MessageCircle, Phone } from 'lucide-react'

import { Card, CardContent } from '@/components/ui/card'

/** Contactul clientului, cu „Sună” și „WhatsApp” pe primul telefon (butoane mari, pentru telefon). */
export const ContactCard = ({ customer }: { customer: CustomerDetail }) => {
  const [primary, ...otherPhones] = customer.phones
  const details = [
    CUSTOMER_KIND_LABELS[customer.kind],
    customer.company,
    customer.cui ? `CUI ${customer.cui}` : null,
  ].filter(Boolean)

  return (
    <Card>
      <CardContent className="flex flex-col gap-4">
        <h2 className="text-xl font-bold">Contact</h2>
        <p className="text-base text-text-2">{details.join(' · ')}</p>

        {primary ? (
          <div className="flex flex-col gap-3">
            <a href={telHref(primary.number)} className="w-fit text-2xl font-semibold tabular-nums text-ink hover:underline">
              {primary.number}
            </a>
            <div className="flex flex-wrap gap-2">
              <a
                href={telHref(primary.number)}
                className="inline-flex min-h-12 flex-1 basis-32 items-center justify-center gap-2 rounded-lg bg-ink px-4 font-semibold text-white hover:bg-ink-soft focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <Phone aria-hidden className="size-5" />
                Sună
              </a>
              {primary.normalized ? (
                <a
                  href={whatsappHref(primary.normalized)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-12 flex-1 basis-32 items-center justify-center gap-2 rounded-lg border border-input bg-white px-4 font-semibold text-foreground hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
                >
                  <MessageCircle aria-hidden className="size-5" />
                  WhatsApp
                </a>
              ) : null}
            </div>
          </div>
        ) : (
          <p className="text-base text-muted-foreground">Fără telefon. Cererile noi nu se pot lega singure de el.</p>
        )}

        {otherPhones.length > 0 || customer.emails.length > 0 || customer.address ? (
          <ul className="flex flex-col gap-2 border-t border-line pt-4 text-base">
            {otherPhones.map((phone) => (
              <li key={phone.number}>
                <a href={telHref(phone.number)} className="inline-flex min-h-11 items-center gap-2 tabular-nums hover:underline">
                  <Phone aria-hidden className="size-4 text-muted-foreground" />
                  {phone.number}
                </a>
              </li>
            ))}
            {customer.emails.map((email) => (
              <li key={email.email}>
                <a href={`mailto:${email.email}`} className="inline-flex min-h-11 items-center gap-2 break-all hover:underline">
                  <Mail aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  {email.email}
                </a>
              </li>
            ))}
            {customer.address ? <li className="whitespace-pre-line text-text-2">{customer.address}</li> : null}
          </ul>
        ) : null}

        {customer.tags.length > 0 ? (
          <ul aria-label="Etichete" className="flex flex-wrap gap-2">
            {customer.tags.map((tag) => (
              <li key={tag} className="rounded-full bg-paper px-3 py-1 text-[15px] font-medium text-ink">
                {tag}
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  )
}
