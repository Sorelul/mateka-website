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
  // Fără /api (login-ul și rutele își fac singure verificarea), fără fișierele statice.
  matcher: ['/((?!api/|_next/|favicon\\.ico|robots\\.txt|.*\\.(?:svg|png|jpg|ico|webmanifest)$).*)'],
}
