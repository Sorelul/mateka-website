'use client'

import Script from 'next/script'
import { useEffect } from 'react'

import { track } from '@/lib/analytics'
import { useConsent } from '@/lib/consent'

type Props = { gaId?: string; clarityId?: string }

/**
 * GA4 și Microsoft Clarity, încărcate doar după acordul vizitatorului (bannerul de cookie-uri).
 * GA4 pornește cu reclamele refuzate (Consent Mode v2): colectăm doar statistici.
 * Clicurile pe telefon și WhatsApp se raportează de oriunde din site, fără cod pe fiecare link.
 */
export function Analytics({ gaId, clarityId }: Props) {
  const consent = useConsent()

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.('a')
      const href = link?.getAttribute('href') ?? ''
      const method = href.startsWith('tel:') ? 'telefon' : href.includes('wa.me/') ? 'whatsapp' : null
      if (method) track('contact_click', { method, page: window.location.pathname })
    }
    document.addEventListener('click', onClick)
    return () => document.removeEventListener('click', onClick)
  }, [])

  if (consent !== 'granted') return null

  return (
    <>
      {gaId && (
        <>
          <Script src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`} strategy="afterInteractive" />
          <Script id="ga4-init" strategy="afterInteractive">
            {`window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
window.gtag = gtag;
gtag('consent', 'default', { ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', analytics_storage: 'granted' });
gtag('js', new Date());
gtag('config', ${JSON.stringify(gaId)});`}
          </Script>
        </>
      )}
      {clarityId && (
        <Script id="clarity-init" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script",${JSON.stringify(clarityId)});
window.clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' });`}
        </Script>
      )}
    </>
  )
}
