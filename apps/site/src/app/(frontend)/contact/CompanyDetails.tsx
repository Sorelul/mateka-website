import Link from 'next/link'

import type { PublicSiteSettings } from '@/lib/site'

import { CompanyFactsList } from '../_legal/LegalPage'
import { companyFacts, PRIVACY_PATH, TERMS_PATH } from '../_legal/legal'

/**
 * „Date firmă” pe pagina de contact: numele din registru, codul fiscal, Registrul Comerțului și
 * sediul social, din „Date de pe site”. Ce nu e completat nu apare; fără nimic completat, lipsește tot.
 */
export function CompanyDetails({ settings }: { settings: PublicSiteSettings }) {
  const facts = companyFacts(settings)
  if (facts.length === 0) return null

  return (
    <section aria-labelledby="date-firma" className="border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-wrap gap-x-16 gap-y-6 px-4 py-14 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-3">
          <h2 id="date-firma" className="display text-3xl sm:text-4xl">
            Date firmă
          </h2>
          <p className="max-w-[28em] text-base text-[#4a453f]">
            Pentru facturi și contracte. Cum lucrăm și ce facem cu datele tale scrie în{' '}
            <Link href={TERMS_PATH} className="font-semibold underline underline-offset-2">
              Termeni și condiții
            </Link>{' '}
            și în{' '}
            <Link href={PRIVACY_PATH} className="font-semibold underline underline-offset-2">
              Politica de confidențialitate
            </Link>
            .
          </p>
        </div>
        <CompanyFactsList
          facts={facts}
          className="grid min-w-0 flex-[1.3_1_420px] content-start gap-x-8 gap-y-3 text-lg sm:grid-cols-[max-content_1fr]"
        />
      </div>
    </section>
  )
}
