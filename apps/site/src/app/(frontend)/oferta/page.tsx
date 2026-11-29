import type { Metadata } from 'next'
import Link from 'next/link'

import { telHref } from '@/lib/contact'
import { getLumberCatalog, getLumberPricesShown } from '@/lib/lumber-catalog'
import { getPhones, getSiteSettings, openingHoursText } from '@/lib/site'

import { QuoteForm } from './QuoteForm'

export const metadata: Metadata = {
  title: 'Cerere de ofertă',
  description:
    'Fă lista de cherestea pe dimensiuni (volumul se calculează singur), adaugă produse din catalog sau trimite o poză cu lista. Îți trimitem prețul pentru cantitatea ta. Depozit în Tulcea.',
  alternates: { canonical: '/oferta' },
}

type SearchParams = Promise<{ produs?: string | string[] }>

export default async function QuotePage({ searchParams }: { searchParams: SearchParams }) {
  const [catalog, settings, params, lumberPricesShown] = await Promise.all([
    getLumberCatalog(),
    getSiteSettings(),
    searchParams,
    getLumberPricesShown(),
  ])
  const phones = getPhones(settings)
  const openingHours = openingHoursText(settings)
  const initialProductId = Number(Array.isArray(params.produs) ? params.produs[0] : params.produs) || null

  return (
    <>
      <div className="mx-auto flex max-w-7xl flex-col gap-3.5 px-4 pt-6 pb-7 sm:px-6 lg:px-8">
        <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
          <Link href="/" className="hover:underline">
            Acasă
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-foreground" aria-current="page">
            Cerere de ofertă
          </span>
        </nav>
        <p className="eyebrow mt-1.5 text-muted-foreground">Cherestea la bucată · preț pe m³</p>
        <h1 className="display text-[clamp(2.6rem,4.6vw,4.25rem)]">Cerere de ofertă</h1>
        <p className="max-w-[42em] text-lg text-pretty text-[#4a453f]">
          Fă lista de cherestea pe dimensiuni (volumul se calculează singur), adaugă produse din catalog sau trimite o
          poză cu lista ta. Prețul ți-l trimitem noi, pentru cantitatea ta.
        </p>
      </div>
      <div className="ruler h-3.5 bg-[length:100%_14px,100%_7px]" aria-hidden="true" />

      <div className="mx-auto flex max-w-7xl flex-wrap items-start gap-x-8 gap-y-6 px-4 pt-8 pb-18 sm:px-6 lg:px-8">
        <div className="min-w-0 flex-[999_1_600px]">
          <QuoteForm
            catalog={catalog}
            phones={phones}
            responseTime={settings.responseTime ?? null}
            initialProductId={initialProductId}
          />
        </div>

        <aside
          aria-labelledby="cum-se-face-pretul"
          className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 rounded-lg border border-line bg-white p-5 sm:p-7"
        >
          <h2 id="cum-se-face-pretul" className="text-xl font-bold">
            Cum se face prețul
          </h2>
          <p className="text-base text-[#4a453f]">
            {lumberPricesShown
              ? 'Cheresteaua se vinde la bucată, iar prețul pe m³ depinde de cantitate. Unde prețul e afișat pe site, îl vezi la produs; pentru restul, și pentru cantitatea ta, îl trimitem în ofertă. La celelalte produse prețul depinde tot de cantitate și de livrare.'
              : 'Cheresteaua se vinde la bucată, dar prețul se calculează pe m³ și depinde de cantitate. La celelalte produse prețul depinde tot de cantitate și de livrare. De aceea îl trimitem pe cerere.'}
          </p>
          <ol className="flex flex-col gap-3 text-base">
            {[
              'Ne trimiți cererea.',
              'Calculăm prețul pentru cantitatea ta.',
              settings.responseTime ? `Te sunăm ${settings.responseTime}.` : 'Te sunăm cu oferta.',
            ].map((step, index) => (
              <li key={step} className="flex items-baseline gap-3">
                <span className="display min-w-4.5 text-2xl leading-none">{index + 1}</span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <dl className="flex flex-col gap-2.5 border-t border-[#ece8e0] pt-4 text-base">
            {settings.address && (
              <div className="flex flex-col">
                <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Depozit</dt>
                <dd className="font-semibold">{settings.address}</dd>
              </div>
            )}
            {openingHours && (
              <div className="flex flex-col">
                <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Program</dt>
                <dd className="font-semibold whitespace-pre-line">{openingHours}</dd>
              </div>
            )}
            <div className="flex flex-col">
              <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                Nu găsești o dimensiune sau un produs?
              </dt>
              <dd>
                Scrie-l la Mesaj
                {phones[0] ? (
                  <>
                    {' '}
                    sau sună la{' '}
                    <a href={telHref(phones[0])} className="font-semibold underline underline-offset-2">
                      {phones[0]}
                    </a>
                  </>
                ) : null}
                .
              </dd>
            </div>
          </dl>
        </aside>
      </div>
    </>
  )
}
