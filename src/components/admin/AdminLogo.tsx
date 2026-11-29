/* eslint-disable @next/next/no-img-element -- în admin, o imagine statică simplă; next/image nu aduce nimic aici. */

/** Logo-ul Mateka pe pagina de intrare în admin. Pe tema întunecată se inversează (e negru pe transparent). */
export function AdminLogo() {
  return <img src="/images/logo-mateka.png" alt="Mateka Pro Distribution" width={283} height={231} className="mateka-admin-logo" />
}
