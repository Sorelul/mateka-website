/*
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 * CIORNĂ, DE CITIT DE PROPRIETAR (și, ideal, de un jurist) înainte să fie socotită definitivă.
 * Textul descrie ce face site-ul azi (noiembrie 2026). Dacă se schimbă ceva din lista de mai jos,
 * se schimbă și aici, iar data din LEGAL_UPDATED_AT crește.
 *
 * De verificat:
 * - numele firmei care găzduiește serverul și țara (acum scrie doar „firma care ne găzduiește”);
 * - că Resend, Google și Microsoft sunt încă în Data Privacy Framework (dataprivacyframework.gov)
 *   sau au clauze contractuale standard în contractul lor;
 * - în Google Analytics: Admin → Data retention (2 sau 14 luni) și că Google Signals e oprit;
 * - în Microsoft Clarity: Settings → Masking pe „Balanced” sau „Strict” (textul din câmpuri ascuns);
 * - că nu avem obligația unui responsabil cu protecția datelor (DPO): nu prelucrăm date la scară mare;
 * - că ofertele trimise pe WhatsApp sunt în regulă așa cum sunt descrise.
 * Ce face de fapt codul: amprenta IP (HMAC) în `quote_requests.ip_hash`, ștearsă după 30 de zile, și
 * ștergerea clienților la 3 ani după ultima activitate (fără cei cu contracte sau facturi), a istoricului
 * lucrurilor șterse de mână după 30 de zile: `packages/core/src/retention.ts`. Jurnalele serverului (IP-ul)
 * le ține găzduirea: de aflat cât.
 * ─────────────────────────────────────────────────────────────────────────────────────────────
 */
import Link from 'next/link'

import type { PublicSiteSettings } from '@/lib/site'

import { ContactWays } from '../_legal/ContactWays'
import { CompanyFactsList, LegalPage, LegalSection } from '../_legal/LegalPage'
import {
  ANSPDCP_URL,
  companyDisplayName,
  companyFacts,
  companyIdentitySentence,
  COOKIES_ANCHOR,
  LEGAL_UPDATED_AT,
  TERMS_PATH,
  type TrackingTools,
} from '../_legal/legal'

export const PRIVACY_SECTIONS = [
  { id: 'operator', title: 'Cine răspunde de datele tale' },
  { id: 'ce-date', title: 'Ce date folosim' },
  { id: 'de-ce', title: 'De ce și pe ce temei' },
  { id: 'cat-timp', title: 'Cât timp le păstrăm' },
  { id: 'cine-le-vede', title: 'Cine le mai vede' },
  { id: 'in-afara-ue', title: 'Date trimise în afara UE' },
  { id: 'drepturi', title: 'Drepturile tale' },
  { id: 'cum-ne-ceri', title: 'Cum ne ceri ceva' },
  { id: 'plangere', title: 'Plângere la ANSPDCP' },
  { id: COOKIES_ANCHOR, title: 'Cookie-uri și statistici' },
] as const

type Props = { settings: PublicSiteSettings; phones: string[]; tracking: TrackingTools }

/** „A”, „A și B”, „A, B și C”; valorile goale se sar. */
const joinRo = (values: (string | false)[]): string => {
  const names = values.filter((value): value is string => Boolean(value))
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} și ${names.at(-1)}` : (names[0] ?? '')
}

export function PrivacyPolicy({ settings, phones, tracking }: Props) {
  const company = companyDisplayName(settings)
  const hasTracking = tracking.googleAnalytics || tracking.clarity
  const trackingNames = joinRo([tracking.googleAnalytics && 'Google Analytics', tracking.clarity && 'Microsoft Clarity'])
  const usProviders = ['Resend', tracking.googleAnalytics && 'Google', tracking.clarity && 'Microsoft'].filter(
    (name): name is string => Boolean(name),
  )

  return (
    <LegalPage
      eyebrow="Datele tale"
      title="Politica de confidențialitate"
      updatedAt={LEGAL_UPDATED_AT}
      sections={[...PRIVACY_SECTIONS]}
      intro={
        <>
          <p>
            Pe scurt: folosim datele din cererea de ofertă ca să-ți răspundem și să-ți trimitem oferta. Păstrăm
            istoricul cererilor tale cât timp mai vii la noi și îl ștergem la 3 ani după ultima cerere.
          </p>
          <p>Nu vindem datele nimănui și nu îți trimitem reclame.</p>
        </>
      }
    >
      <LegalSection id="operator" title="Cine răspunde de datele tale">
        <p>Operatorul datelor este {companyIdentitySentence(settings)}.</p>
        <CompanyFactsList facts={companyFacts(settings)} />
        {settings.address?.trim() && <p>Depozitul, unde ne găsești, e în {settings.address.trim()}.</p>}
        <p>Pentru orice întrebare despre datele tale ne găsești aici:</p>
        <ContactWays settings={settings} phones={phones} />
      </LegalSection>

      <LegalSection id="ce-date" title="Ce date folosim">
        <p>Doar ce ne dai tu, plus câteva date tehnice despre cerere:</p>
        <ul>
          <li>
            <strong>Din formularul de cerere de ofertă:</strong> numele, telefonul, emailul (dacă îl scrii), adresa de
            livrare (dacă vrei livrare), mesajul, ce construiești (dacă ne ceri ajutor cu lista), lista de produse și
            cantități și poza sau PDF-ul cu lista, dacă îl trimiți.
          </li>
          <li>
            <strong>Când ne suni sau vii la depozit:</strong> ce ne spui ca să-ți facem oferta. La firme, și numele
            firmei, codul fiscal și adresa.
          </li>
          <li>
            <strong>Ce ținem noi despre cereri:</strong> ofertele trimise (ce conțin, când și pe ce cale: email sau
            WhatsApp), notițe ale colegilor (de exemplu „livrare doar dimineața”) și documente legate de comenzi, ca
            ofertele sau contractele.
          </li>
          <li>
            <strong>Date tehnice:</strong> pagina de pe care ai trimis cererea, site-ul de pe care ai venit și
            eventualul nume al campaniei din link. Site-ul nu păstrează adresa IP lângă cerere: păstrează doar o amprentă
            a ei, un cod calculat cu o cheie secretă, din care adresa nu se poate citi. Cu ea limităm cererile trimise în
            serie de pe aceeași conexiune. Serverul pe care rulează site-ul ține adresa IP în jurnalele lui tehnice, o
            perioadă limitată, pentru siguranță.
          </li>
          {hasTracking && (
            <li>
              <strong>Statistici despre folosirea site-ului,</strong> doar dacă le accepți. Detaliile sunt mai jos, la{' '}
              <a href={`#${COOKIES_ANCHOR}`}>Cookie-uri și statistici</a>.
            </li>
          )}
        </ul>
        <p>Nu cerem date pe care nu le folosim: nu cerem CNP, date de card sau parole.</p>
      </LegalSection>

      <LegalSection id="de-ce" title="De ce și pe ce temei">
        <ul>
          <li>
            <strong>Ca să-ți răspundem la cerere</strong>, să te sunăm și să-ți trimitem oferta pe email sau WhatsApp.
            Temeiul: ne-ai cerut tu oferta, deci sunt pași făcuți la cererea ta înainte de o eventuală comandă (art. 6
            alin. (1) lit. b din GDPR).
          </li>
          <li>
            <strong>Ca să păstrăm istoricul cererilor tale</strong> și să te recunoaștem când revii (același telefon sau
            email înseamnă același client), ca să nu o luăm de fiecare dată de la zero. Temeiul: interesul nostru
            legitim de a ține evidența clienților (lit. f). Te poți opune oricând: ne spui și ștergem istoricul.
          </li>
          <li>
            <strong>Ca să-ți confirmăm pe email că am primit cererea</strong>, dacă ți-ai lăsat emailul (lit. b).
          </li>
          <li>
            <strong>Ca să oprim cererile trimise automat</strong>, cu amprenta IP. Temeiul: interesul nostru legitim de a
            ține site-ul sigur (lit. f).
          </li>
          <li>
            <strong>Pentru facturi și acte contabile</strong>, dacă cumperi: ne obligă legea (lit. c).
          </li>
          {hasTracking && (
            <li>
              <strong>Ca să vedem cum e folosit site-ul</strong> ({trackingNames}): doar cu acordul tău (lit. a), pe
              care îl poți retrage oricând.
            </li>
          )}
        </ul>
        <p>
          Bifa din formularul de cerere arată că ai aflat cum folosim datele. Nu luăm decizii automate despre tine și nu
          facem profiluri pentru reclame. Dacă nu ne dai numele și telefonul, nu putem să-ți răspundem la cerere.
        </p>
      </LegalSection>

      <LegalSection id="cat-timp" title="Cât timp le păstrăm">
        <ul>
          <li>
            <strong>Datele tale de client și cererile tale:</strong> cât timp mai lucrăm împreună. Le ștergem la 3 ani
            după ultima activitate (ultima cerere, ofertă sau notiță), cu tot cu ofertele, notițele și fișierele legate de
            ele. Ce ne-ai trimis și ofertele pe care ți le-am trimis rămân cu cererea, tot atât.
          </li>
          <li>
            <strong>Cererile pe care nu le-am putut lega de un client:</strong> 3 ani după ultima activitate pe ele.
          </li>
          <li>
            <strong>Contractele și facturile păstrate la client:</strong> cât cere legea. Cât timp le avem, păstrăm și
            datele tale de client; după aceea le șterge un coleg.
          </li>
          <li>
            <strong>Amprenta adresei IP:</strong> 30 de zile. Jurnalele tehnice ale serverului: o perioadă limitată.
          </li>
          <li>
            <strong>Coada de trimitere a emailurilor automate</strong> (confirmarea cererii, anunțul pentru depozit): 30
            de zile după ce au plecat.
          </li>
          <li>
            <strong>Istoricul intern al schimbărilor</strong> (cine ce a schimbat): pleacă odată cu clientul sau cererea.
            Când un coleg șterge ceva de mână, istoricul lui se șterge după 30 de zile.
          </li>
          {hasTracking && (
            <li>
              <strong>Statisticile:</strong> cât stabilesc setările {trackingNames}. Cookie-urile lor țin cât scrie în
              tabelul de la <a href={`#${COOKIES_ANCHOR}`}>Cookie-uri și statistici</a>.
            </li>
          )}
          <li>
            <strong>Facturile și actele contabile din contabilitate:</strong> cât cere legea contabilității.
          </li>
        </ul>
        <p>Ștergerea se face automat, în fiecare zi.</p>
      </LegalSection>

      <LegalSection id="cine-le-vede" title="Cine le mai vede">
        <ul>
          <li>Colegii din {company} care se ocupă de cereri și oferte, fiecare doar cu ce are nevoie.</li>
          <li>
            <strong>Resend</strong> (Resend, Inc., SUA): trimite emailurile site-ului, adică confirmarea cererii,
            anunțul pentru depozit și oferta pe email.
          </li>
          <li>
            <strong>Firma care ne găzduiește site-ul</strong> și baza de date, pe serverul ei.
          </li>
          <li>
            <strong>WhatsApp</strong> (Meta), doar dacă alegi să primești oferta pe WhatsApp. Mesajul îl trimitem din
            aplicația WhatsApp, după regulile WhatsApp.
          </li>
          {tracking.googleAnalytics && (
            <li>
              <strong>Google</strong> (Google Analytics), doar dacă accepți statisticile.
            </li>
          )}
          {tracking.clarity && (
            <li>
              <strong>Microsoft</strong> (Microsoft Clarity), doar dacă accepți statisticile.
            </li>
          )}
          <li>Autoritățile, doar când legea ne obligă (de exemplu ANAF sau o instanță).</li>
        </ul>
        <p>
          Resend și firma de găzduire lucrează pentru noi, după contractul cu ele, și nu folosesc datele în alt scop.
          Nu vindem și nu închiriem datele nimănui.
        </p>
      </LegalSection>

      <LegalSection id="in-afara-ue" title="Date trimise în afara UE">
        <p>
          {joinRo(usProviders)} {usProviders.length > 1 ? 'sunt firme' : 'e o firmă'} din SUA, deci unele date pot
          ajunge acolo. Transferul se face cu garanțiile cerute de GDPR: cadrul UE–SUA privind protecția datelor (Data
          Privacy Framework), la firmele certificate, sau clauzele contractuale standard aprobate de Comisia Europeană.
        </p>
      </LegalSection>

      <LegalSection id="drepturi" title="Drepturile tale">
        <p>Ai dreptul:</p>
        <ul>
          <li>să afli ce date avem despre tine și să primești o copie (dreptul de acces);</li>
          <li>să ne ceri să corectăm datele greșite (rectificare);</li>
          <li>să ne ceri să le ștergem, în afară de ce ne obligă legea să păstrăm (ștergere);</li>
          <li>să ne ceri să le folosim doar în parte, cât lămurim ceva (restricționare);</li>
          <li>să te opui folosirii lor pe baza interesului nostru legitim (opoziție);</li>
          <li>să primești datele pe care ni le-ai dat într-un fișier pe care îl poți duce în altă parte (portabilitate);</li>
          {hasTracking && (
            <li>
              să îți retragi acordul pentru statistici oricând, din „Setări cookie-uri”, jos în pagină. Ce am făcut până
              atunci rămâne legal.
            </li>
          )}
        </ul>
      </LegalSection>

      <LegalSection id="cum-ne-ceri" title="Cum ne ceri ceva">
        <p>Spune-ne ce vrei, pe una din căile de mai jos:</p>
        <ContactWays settings={settings} phones={phones} />
        <p>
          E gratuit. Îți răspundem în cel mult o lună. La cererile complicate termenul se poate prelungi cu încă două
          luni, iar atunci îți spunem de ce. Ca să nu dăm datele tale altcuiva, te putem ruga să ne arăți că ești tu (de
          exemplu, să ne suni de pe telefonul din cerere).
        </p>
      </LegalSection>

      <LegalSection id="plangere" title="Plângere la ANSPDCP">
        <p>
          Dacă crezi că nu ne-am purtat corect cu datele tale, poți face plângere la Autoritatea Națională de
          Supraveghere a Prelucrării Datelor cu Caracter Personal (ANSPDCP):{' '}
          <a href={ANSPDCP_URL} rel="noopener">
            www.dataprotection.ro
          </a>
          . Te rugăm să ne spui întâi nouă: de cele mai multe ori rezolvăm mai repede direct.
        </p>
      </LegalSection>

      <LegalSection id={COOKIES_ANCHOR} title="Cookie-uri și statistici">
        <p>
          Site-ul nu pune cookie-uri de reclamă.{' '}
          {hasTracking
            ? 'Cookie-uri de statistici pune doar dacă apeși „Accept” în bannerul de jos.'
            : 'Acum nu folosim nici statistici, deci site-ul nu pune niciun cookie.'}
        </p>
        <p>
          În browserul tău (în memoria lui, nu în cookie-uri) ținem lista de cerere pe care o faci, ca să nu se piardă
          dacă închizi pagina{hasTracking ? ', și alegerea ta despre statistici' : ''}. Lista ajunge la noi doar când
          trimiți cererea.
        </p>
        {hasTracking && (
          <>
            <p>
              Dacă accepți, folosim {trackingNames} ca să vedem ce pagini se citesc, ce se caută și unde se încurcă
              lumea. Nu folosim aceste date pentru reclame.
              {tracking.clarity &&
                ' Clarity arată și cum e folosită o pagină (clicuri, derulare), fără ce scrii în câmpuri.'}
            </p>
            <div className="overflow-x-auto rounded-lg border border-line bg-white">
              <table className="w-full border-collapse text-left text-[15px]">
                <caption className="sr-only">Cookie-urile de statistici</caption>
                <thead className="bg-paper">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Cookie
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Al cui
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      La ce folosește
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Cât ține
                    </th>
                  </tr>
                </thead>
                <tbody className="[&_td]:border-t [&_td]:border-line [&_td]:px-3 [&_td]:py-2 [&_td]:align-top">
                  {tracking.googleAnalytics && (
                    <>
                      <tr>
                        <td>_ga</td>
                        <td>Google Analytics</td>
                        <td>deosebește vizitatorii între ei</td>
                        <td>2 ani</td>
                      </tr>
                      <tr>
                        <td>_ga_…</td>
                        <td>Google Analytics</td>
                        <td>ține minte vizita de acum</td>
                        <td>2 ani</td>
                      </tr>
                    </>
                  )}
                  {tracking.clarity && (
                    <>
                      <tr>
                        <td>_clck</td>
                        <td>Microsoft Clarity</td>
                        <td>deosebește vizitatorii între ei</td>
                        <td>1 an</td>
                      </tr>
                      <tr>
                        <td>_clsk</td>
                        <td>Microsoft Clarity</td>
                        <td>leagă paginile aceleiași vizite</td>
                        <td>1 zi</td>
                      </tr>
                      <tr>
                        <td>CLID, MUID, ANONCHK, MR, SM</td>
                        <td>Microsoft</td>
                        <td>leagă înregistrările Clarity între ele</td>
                        <td>până la 1 an</td>
                      </tr>
                    </>
                  )}
                </tbody>
              </table>
            </div>
            <p>
              Îți poți schimba alegerea oricând din „Setări cookie-uri”, jos în pagină. Dacă îți retragi acordul,
              statisticile nu se mai încarcă. Cookie-urile puse deja de Google sau Microsoft expiră singure; le poți și
              șterge oricând din setările browserului.
            </p>
          </>
        )}
        <p>
          Despre cum se fac ofertele și comenzile citește <Link href={TERMS_PATH}>Termeni și condiții</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  )
}
