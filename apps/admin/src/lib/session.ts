import 'server-only'

/**
 * Cine e în cont, recitit la fiecare cerere: sesiunea din Better Auth (din bază, fără cache în
 * cookie) și colegul din `users` (activ, administrator, bife). Un cont oprit e tratat ca anonim.
 * `cache` = o singură citire pe cerere, oricâte componente o cer.
 */
import { createContext, type Actor, type ServiceContext } from '@mateka/core/services/context'
import { loadActor, touchLastSeen } from '@mateka/core/users'
import { getDb } from '@mateka/db'
import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'

import { getAuth } from '@/lib/auth'

export const getActor = cache(async (): Promise<Actor | null> => {
  const session = await getAuth().api.getSession({ headers: await headers() })
  if (!session) return null
  const actor = await loadActor(getDb(), session.user.id)
  if (actor) {
    // „Ultima intrare” e doar informativă: dacă nu se poate scrie, pagina merge mai departe.
    try {
      await touchLastSeen(getDb(), actor.id, new Date())
    } catch (error) {
      console.error('[session] N-am putut scrie „ultima intrare”:', error instanceof Error ? error.message : error)
    }
  }
  return actor
})

/** Pentru paginile adminului: fără cont, la login. */
export const requireActor = async (): Promise<Actor> => {
  const actor = await getActor()
  if (!actor) redirect('/login')
  return actor
}

/**
 * Contextul pentru servicii, cu colegul recitit acum. Fără cont, `actor` e null și serviciul
 * răspunde `forbidden`. Server actions îl folosesc așa, fără verificări proprii.
 */
export const serviceContext = async (): Promise<ServiceContext> => createContext(getDb(), await getActor())
