import { MapPin, MessageCircle, Navigation } from 'lucide-react'
import Image from 'next/image'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { telHref, whatsappHref } from '@/lib/contact'
import type { PublicSiteSettings } from '@/lib/site'

type Props = {
  settings: PublicSiteSettings
  phones: string[]
  headingLevel?: 'h1' | 'h2'
  title?: string
}

export function ContactSection({ settings, phones, headingLevel = 'h2', title = 'Vino la depozit' }: Props) {
  const Heading = headingLevel

  return (
    <section id="contact" className="border-t border-line bg-white">
      <div className="mx-auto flex max-w-7xl flex-wrap gap-x-16 gap-y-10 px-4 py-20 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-6">
          <Heading className="display text-4xl sm:text-5xl">{title}</Heading>
          <dl className="flex flex-col gap-4.5">
            {settings.address && <ContactItem label="Adresă">{settings.address}</ContactItem>}
            {phones.length > 0 && (
              <ContactItem label="Telefon">
                <span className="flex flex-wrap gap-x-5 gap-y-1">
                  {phones.map((phone) => (
                    <a key={phone} href={telHref(phone)} className="hover:underline">
                      {phone}
                    </a>
                  ))}
                </span>
              </ContactItem>
            )}
            {settings.email && (
              <ContactItem label="Email">
                <a href={`mailto:${settings.email}`} className="hover:underline">
                  {settings.email}
                </a>
              </ContactItem>
            )}
            {settings.openingHours.length > 0 && (
              <ContactItem label="Program">
                <span className="whitespace-pre-line">{settings.openingHours.join('\n')}</span>
              </ContactItem>
            )}
          </dl>
          <div className="flex flex-wrap gap-2.5">
            {settings.wazeUrl && (
              <Button asChild variant="outlineInk" size="lg">
                <a href={settings.wazeUrl}>
                  <Navigation aria-hidden="true" />
                  Waze
                </a>
              </Button>
            )}
            {settings.mapsUrl && (
              <Button asChild variant="outlineInk" size="lg">
                <a href={settings.mapsUrl}>
                  <MapPin aria-hidden="true" />
                  Google Maps
                </a>
              </Button>
            )}
            {settings.whatsapp && (
              <Button asChild variant="outlineInk" size="lg">
                <a href={whatsappHref(settings.whatsapp)}>
                  <MessageCircle aria-hidden="true" />
                  WhatsApp
                </a>
              </Button>
            )}
          </div>
        </div>
        {settings.mapsUrl ? (
          <a href={settings.mapsUrl} className={`group ${photoBox}`}>
            <YardPhoto />
            <span className="absolute bottom-4 left-4 inline-flex items-center gap-2 rounded bg-ink px-3.5 py-2.5 font-semibold text-paper">
              <MapPin className="size-5" aria-hidden="true" />
              Deschide harta
            </span>
          </a>
        ) : (
          // Fără link de hartă, poza nu mai trimite nicăieri (înainte ducea la #contact, adică la ea însăși).
          <div className={photoBox}>
            <YardPhoto />
          </div>
        )}
      </div>
    </section>
  )
}

const photoBox = 'relative min-h-[320px] min-w-0 flex-[1.3_1_420px] overflow-hidden rounded-lg bg-ink-soft'

function YardPhoto() {
  return (
    <Image
      src="/images/curtea-depozitului.jpg"
      alt=""
      fill
      sizes="(min-width: 1040px) 50vw, 100vw"
      className="object-cover object-[60%_55%] transition-transform duration-500 group-hover:scale-[1.02]"
    />
  )
}

function ContactItem({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">{label}</dt>
      <dd className="text-xl font-semibold">{children}</dd>
    </div>
  )
}
