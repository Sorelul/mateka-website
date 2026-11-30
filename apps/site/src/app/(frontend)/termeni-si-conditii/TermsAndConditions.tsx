/*
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * CIORNĂ, DE CITIT DE PROPRIETAR (și, ideal, de un jurist) înainte să fie socotită definitivă.
 * Descrie cum lucrăm azi: site-ul nu vinde online, primește cereri de ofertă; oferta o trimite un
 * coleg, pe email sau WhatsApp. Dacă se schimbă ceva (vânzare online, plată pe site), textul se
 * rescrie, iar data din LEGAL_UPDATED_AT crește.
 *
 * De verificat:
 * - dreptul de retragere în 14 zile (OUG 34/2014) la comenzile făcute de la distanță (telefon, email,
 *   WhatsApp) de persoane fizice și ce excepții se aplică la noi (marfă tăiată pe dimensiuni);
 * - că marfa nu e rezervată până la confirmarea comenzii;
 * - plata (avans, la livrare, la ridicare) și cine descarcă marfa la livrare, dacă vreți scrise aici;
 * - siglele oficiale ANPC / SAL, dacă vreți imaginile lor în locul linkurilor din subsol.
 * NU se pune link spre platforma SOL (ODR) a UE: s-a închis în iulie 2025.
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 */
import Link from 'next/link'

import type { PublicSiteSettings } from '@/lib/site'

import { ContactWays } from '../_legal/ContactWays'
import { CompanyFactsList, LegalPage, LegalSection } from '../_legal/LegalPage'
import {
  ANPC_SAL_URL,
  ANPC_URL,
  companyFacts,
  companyIdentitySentence,
  LEGAL_UPDATED_AT,
  PRIVACY_PATH,
} from '../_legal/legal'

export const TERMS_SECTIONS = [
  { id: 'cine-suntem', title: 'Cine suntem' },
  { id: 'ce-face-site-ul', title: 'Ce face site-ul' },
  { id: 'preturi', title: 'Prețurile' },
  { id: 'oferta', title: 'Oferta și comanda' },
  { id: 'livrare', title: 'Livrarea și ridicarea' },
  { id: 'poze', title: 'Pozele și descrierile' },
  { id: 'raspundere', title: 'Răspunderea' },
  { id: 'date', title: 'Datele tale' },
  { id: 'reclamatii', title: 'Reclamații și ANPC' },
  { id: 'schimbari', title: 'Schimbări și legea aplicabilă' },
] as const

type Props = { settings: PublicSiteSettings; phones: string[] }

export function TermsAndConditions({ settings, phones }: Props) {
  const deliveryInfo = settings.deliveryInfo?.trim()

  return (
    <LegalPage
      eyebrow="Cum lucrăm"
      title="Termeni și condiții"
      updatedAt={LEGAL_UPDATED_AT}
      sections={[...TERMS_SECTIONS]}
      intro={
        <p>
          Regulile pentru folosirea site-ului și pentru ofertele noastre. Pe scurt: pe site nu se cumpără și nu se
          plătește. Ne trimiți lista, iar noi îți trimitem prețul în scris.
        </p>
      }
    >
      <LegalSection id="cine-suntem" title="Cine suntem">
        <p>Site-ul este al firmei {companyIdentitySentence(settings)}.</p>
        <CompanyFactsList facts={companyFacts(settings)} />
        {settings.address?.trim() && <p>Depozitul e în {settings.address.trim()}.</p>}
        <p>Ne găsești aici:</p>
        <ContactWays settings={settings} phones={phones} />
      </LegalSection>

      <LegalSection id="ce-face-site-ul" title="Ce face site-ul">
        <p>
          Site-ul e un catalog și un formular de cerere de ofertă. Nu vindem online: pe site nu se plasează comenzi și nu
          se plătește nimic.
        </p>
        <p>
          Ne trimiți lista prin formular, ne suni sau vii la depozit. Noi calculăm prețul pentru cantitatea ta, te sunăm
          și îți trimitem oferta pe email sau pe WhatsApp. Comanda se face abia după ce ești de acord cu oferta.
        </p>
      </LegalSection>

      <LegalSection id="preturi" title="Prețurile">
        <ul>
          <li>Prețurile de pe site sunt în lei și includ TVA.</li>
          <li>
            Sunt informative: se pot schimba fără anunț și pot avea greșeli. Prețul care contează e cel din oferta scrisă
            pe care ți-o trimitem.
          </li>
          <li>La cherestea, prețul se calculează pe m³ și depinde de cantitate.</li>
          <li>La produsele cu „Cere ofertă”, prețul îl afli din ofertă.</li>
          <li>Transportul, dacă e cazul, apare separat în ofertă.</li>
        </ul>
      </LegalSection>

      <LegalSection id="oferta" title="Oferta și comanda">
        <ul>
          <li>Oferta e valabilă cât scrie pe ea. După aceea, prețul și marfa disponibilă se pot schimba.</li>
          <li>Până confirmăm comanda, marfa nu e rezervată.</li>
          <li>Cum și când se plătește scriem în ofertă sau stabilim la comandă.</li>
          <li>
            Ce scrie pe site despre stoc („În stoc”, „La comandă”) e informativ. Îți confirmăm în ofertă sau la telefon.
          </li>
          <li>
            Dacă ești persoană fizică și comanda se face de la distanță (la telefon, pe email sau pe WhatsApp, fără să
            vii la depozit), ai drepturile din OUG nr. 34/2014, inclusiv dreptul de a renunța în 14 zile, cu excepțiile
            prevăzute de lege (de exemplu, marfa tăiată pe dimensiunile tale).
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="livrare" title="Livrarea și ridicarea">
        <p>
          Poți ridica marfa de la depozit sau ți-o putem livra. Ziua, ora și costul livrării le stabilim împreună și apar
          în ofertă.
        </p>
        {deliveryInfo && <p className="whitespace-pre-line">{deliveryInfo}</p>}
      </LegalSection>

      <LegalSection id="poze" title="Pozele și descrierile">
        <ul>
          <li>Pozele sunt informative. Pe ecran, culorile pot arăta altfel decât în realitate.</li>
          <li>
            Lemnul e un material natural: culoarea, fibra și nodurile diferă de la o bucată la alta, iar asta nu e un
            defect.
          </li>
          <li>
            Volumele și numărul de bucăți calculate pe site sunt orientative. Verifică lista înainte să comanzi; noi o
            verificăm din nou în ofertă.
          </li>
        </ul>
      </LegalSection>

      <LegalSection id="raspundere" title="Răspunderea">
        <p>
          Ne străduim ca informațiile de pe site să fie corecte, dar pot apărea greșeli de preț, de stoc sau de
          descriere. Nu răspundem pentru pagube care vin din folosirea informațiilor de pe site fără o ofertă scrisă de
          la noi.
        </p>
        <p>
          Asta nu îți îngrădește drepturile pe care le ai prin lege ca și consumator, de exemplu garanția pentru marfa
          care nu e conformă.
        </p>
        <p>Textele, pozele și sigla de pe site sunt ale noastre sau le folosim cu acord. Nu le copia fără să ne întrebi.</p>
      </LegalSection>

      <LegalSection id="date" title="Datele tale">
        <p>
          Ce date folosim din cererea ta, cât le păstrăm și ce drepturi ai scrie în{' '}
          <Link href={PRIVACY_PATH}>Politica de confidențialitate</Link>.
        </p>
      </LegalSection>

      <LegalSection id="reclamatii" title="Reclamații și ANPC">
        <p>
          Dacă ceva nu e în regulă, spune-ne întâi nouă, pe una din căile de la „Cine suntem”. De cele mai multe ori
          rezolvăm cel mai repede direct.
        </p>
        <p>
          Dacă nu ajungem la o înțelegere, te poți adresa Autorității Naționale pentru Protecția Consumatorilor (
          <a href={ANPC_URL} rel="noopener">
            ANPC
          </a>
          ) sau poți folosi{' '}
          <a href={ANPC_SAL_URL} rel="noopener">
            soluționarea alternativă a litigiilor (SAL)
          </a>
          .
        </p>
      </LegalSection>

      <LegalSection id="schimbari" title="Schimbări și legea aplicabilă">
        <p>
          Putem schimba acești termeni. Versiunea de pe site e cea în vigoare, cu data de sus. O ofertă trimisă rămâne
          pe termenii de la data trimiterii.
        </p>
        <p>
          Se aplică legea română. Neînțelegerile pe care nu le rezolvăm împreună ajung la instanțele competente din
          România.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
