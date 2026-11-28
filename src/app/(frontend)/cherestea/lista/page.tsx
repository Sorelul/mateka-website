import type { Metadata } from 'next'
import Link from 'next/link'

import { telHref } from '@/lib/contact'
import { getLumberCatalog } from '@/lib/lumber-catalog'
import { getPhones, getSiteSettings } from '@/lib/site'

import { LumberListForm } from './LumberListForm'

export const revalidate = 3600

export const metadata: Metadata = {
  title: 'Lista de cherestea',
  description:
    'Alege tipul, dimensiunile și numărul de bucăți de cherestea. Calculăm volumul pe loc și îți trimitem prețul pentru cantitatea ta. Depozit în Tulcea.',
  alternates: { canonical: '/cherestea/lista' },
}

export default async function LumberListPage() {
  const [catalog, settings] = await Promise.all([getLumberCatalog(), getSiteSettings()])
  const phones = getPhones(settings)

  return (
    <>
      <div className="mx-auto flex max-w-7xl flex-col gap-3.5 px-4 pt-6 pb-7 sm:px-6 lg:px-8">
        <nav aria-label="Navigare" className="flex flex-wrap gap-1.5 text-[15px] text-muted-foreground">
          <Link href="/" className="hover:underline">
            Acasă
          </Link>
          <span aria-hidden="true">/</span>
          <Link href="/catalog/cherestea" className="hover:underline">
            Cherestea
          </Link>
          <span aria-hidden="true">/</span>
          <span className="font-semibold text-foreground" aria-current="page">
            Lista de cherestea
          </span>
        </nav>
        <p className="eyebrow mt-1.5 text-muted-foreground">Cherestea la bucată · preț pe m³</p>
        <h1 className="display text-[clamp(2.6rem,4.6vw,4.25rem)]">Lista de cherestea</h1>
        <p className="max-w-[40em] text-lg text-pretty text-[#4a453f]">
          Adaugă câte un rând pentru fiecare dimensiune. Volumul se calculează singur. Prețul ți-l trimitem noi, în
          funcție de cantitate.
        </p>
      </div>
      <div className="ruler h-3.5 bg-[length:100%_14px,100%_7px]" aria-hidden="true" />

      <div className="mx-auto flex max-w-7xl flex-wrap items-start gap-x-8 gap-y-6 px-4 pt-8 pb-18 sm:px-6 lg:px-8">
        <div className="min-w-0 flex-[999_1_600px]">
          <LumberListForm catalog={catalog} phones={phones} responseTime={settings.responseTime ?? null} />
        </div>

        <aside
          aria-labelledby="cum-se-face-pretul"
          className="flex min-w-0 flex-[1_1_320px] flex-col gap-4 rounded-lg border border-line bg-white p-5 sm:p-7"
        >
          <h2 id="cum-se-face-pretul" className="text-xl font-bold">
            Cum se face prețul
          </h2>
          <p className="text-base text-[#4a453f]">
            Cheresteaua se vinde la bucată, dar prețul se calculează pe m³ și depinde de cantitate. De aceea nu îl
            afișăm pe site.
          </p>
          <ol className="flex flex-col gap-3 text-base">
            {[
              'Ne trimiți lista.',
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
            {settings.openingHours && (
              <div className="flex flex-col">
                <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">Program</dt>
                <dd className="font-semibold whitespace-pre-line">{settings.openingHours}</dd>
              </div>
            )}
            <div className="flex flex-col">
              <dt className="text-[13px] font-semibold tracking-[0.08em] text-muted-foreground uppercase">
                Nu găsești o dimensiune?
              </dt>
              <dd>
                Scrie-o la Mesaj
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
