import {
  addDataAndFileToRequest,
  commitTransaction,
  initTransaction,
  killTransaction,
  type Endpoint,
} from 'payload'

import { can } from '@/access'
import type { Customer } from '@/payload-types'

/**
 * POST /api/customers/:id/merge  { sourceId }
 * Unește clientul `sourceId` (dublura) în clientul `:id`: îi mută cererile, adună telefoanele,
 * emailurile, etichetele, notele și fișierele, completează ce lipsește (firmă, CUI, adresă),
 * lasă o notă despre unire și șterge dublura. Totul într-o tranzacție: dacă un pas eșuează,
 * nu se schimbă nimic.
 */

const idOf = (value: unknown): number | null =>
  value && typeof value === 'object' ? (value as { id: number }).id : typeof value === 'number' ? value : null

const reply = (status: number, message: string): Response => Response.json({ message }, { status })

/** Interogările de aici nu au nevoie de statisticile calculate la citire. */
const context = { skipCustomerStats: true }

export const customerMergeEndpoint: Endpoint = {
  path: '/:id/merge',
  method: 'post',
  handler: async (req) => {
    if (!req.user) return reply(401, 'Trebuie să fii logat în admin.')
    // Unirea mută cererile și șterge clientul dublat.
    if (!can(req.user, 'clienti', 'update') || !can(req.user, 'clienti', 'delete')) {
      return reply(403, 'Unirea clienților cere „Modifică” și „Șterge” la clienți.')
    }
    await addDataAndFileToRequest(req)
    const targetId = Number(req.routeParams?.id)
    const sourceId = Number((req.data as { sourceId?: unknown } | undefined)?.sourceId)
    if (!Number.isInteger(targetId) || !Number.isInteger(sourceId) || targetId === sourceId) {
      return reply(400, 'Alege alt client decât cel deschis.')
    }

    const ownsTransaction = await initTransaction(req)
    try {
      const load = (id: number) =>
        req.payload.findByID({
          collection: 'customers',
          id,
          depth: 0,
          req,
          context,
          overrideAccess: true,
          disableErrors: true,
        }) as Promise<Customer | null>
      const [target, source] = await Promise.all([load(targetId), load(sourceId)])
      if (!target || !source) {
        if (ownsTransaction) await killTransaction(req)
        return reply(404, 'Unul dintre clienți nu mai există. Reîncarcă pagina.')
      }

      // Cererile dublurii trec la clientul păstrat (hook-ul de pe cereri șterge și marcajul „de verificat”).
      const { docs: requests } = await req.payload.find({
        collection: 'quote-requests',
        where: { customer: { equals: sourceId } },
        limit: 10_000,
        pagination: false,
        depth: 0,
        select: { createdAt: true },
        req,
        overrideAccess: true,
      })
      for (const request of requests) {
        await req.payload.update({
          collection: 'quote-requests',
          id: request.id,
          data: { customer: targetId },
          depth: 0,
          req,
          overrideAccess: true,
        })
      }

      const now = new Date().toISOString()
      const keepNote = (note: NonNullable<Customer['notes']>[number], keepId: boolean) => ({
        ...(keepId ? { id: note.id } : {}),
        text: note.text,
        author: idOf(note.author),
        writtenAt: note.writtenAt ?? now,
      })
      const files = [...new Set([...(target.files ?? []), ...(source.files ?? [])].map(idOf).filter((id): id is number => id !== null))]

      await req.payload.update({
        collection: 'customers',
        id: targetId,
        depth: 0,
        req,
        context,
        overrideAccess: true,
        data: {
          // Dublurile de telefon și email se scot în hook-ul colecției.
          phones: [
            ...(target.phones ?? []).map(({ id, number }) => ({ id, number })),
            ...(source.phones ?? []).map(({ number }) => ({ number })),
          ],
          emails: [
            ...(target.emails ?? []).map(({ id, email }) => ({ id, email })),
            ...(source.emails ?? []).map(({ email }) => ({ email })),
          ],
          tags: [...new Set([...(target.tags ?? []), ...(source.tags ?? [])])],
          notes: [
            ...(target.notes ?? []).map((note) => keepNote(note, true)),
            ...(source.notes ?? []).map((note) => keepNote(note, false)),
            {
              text: `Unit cu clientul „${source.name}” (#${source.id}): ${requests.length === 1 ? 'o cerere mutată' : `${requests.length} cereri mutate`} aici.`,
              author: req.user.id as number,
              writtenAt: now,
            },
          ],
          files,
          company: target.company || source.company,
          cui: target.cui || source.cui,
          address: target.address || source.address,
          kind: target.kind === 'person' && source.kind !== 'person' ? source.kind : target.kind,
        },
      })

      await req.payload.delete({ collection: 'customers', id: sourceId, req, overrideAccess: true })
      if (ownsTransaction) await commitTransaction(req)

      return Response.json({
        message: `„${source.name}” e unit aici: ${requests.length === 1 ? 'o cerere mutată' : `${requests.length} cereri mutate`}.`,
      })
    } catch (caught) {
      await killTransaction(req)
      req.payload.logger.error({ err: caught, targetId, sourceId }, 'Nu am putut uni clienții')
      return reply(500, 'Unirea nu a reușit; nu s-a schimbat nimic. Încearcă din nou.')
    }
  },
}
