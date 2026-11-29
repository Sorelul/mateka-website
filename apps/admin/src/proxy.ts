/**
 * Doar o scurtătură: cine nu are deloc cookie de sesiune ajunge direct la /login.
 * Verificarea adevărată (sesiune validă, cont activ, drepturi) se face pe server, la fiecare pagină
 * și în fiecare serviciu. Un cookie fals trece de aici, dar nu mai departe.
 */
import { NextResponse, type NextRequest } from 'next/server'

import { hasSessionCookie } from '@/lib/auth-cookie'

const PUBLIC_PATHS = ['/login', '/parola-noua']

export const proxy = (request: NextRequest) => {
  const { pathname, search } = request.nextUrl
  if (PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`))) return NextResponse.next()
  if (hasSessionCookie(request.cookies)) return NextResponse.next()

  const login = new URL('/login', request.url)
  if (pathname !== '/') login.searchParams.set('inapoi', `${pathname}${search}`)
  return NextResponse.redirect(login)
}

export const config = {
  // Fără /api (login-ul și rutele își fac singure verificarea), fără fișierele statice și fără rutele de
  // încărcare (`/poze`, `/clienti/<id>/fisiere`): când proxy-ul prinde un POST, Next citește tot corpul
  // înainte de rută, deci limita de 10 MB n-ar mai putea refuza din antet. Rutele de încărcare își verifică
  // singure originea, sesiunea, dreptul și mărimea, înainte să citească fișierul.
  matcher: [
    '/((?!api/|_next/|favicon\\.ico|robots\\.txt|poze$|clienti/[^/]+/fisiere$|.*\\.(?:svg|png|jpg|ico|webmanifest)$).*)',
  ],
}
