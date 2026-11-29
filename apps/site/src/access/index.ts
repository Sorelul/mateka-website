import type { Access, FieldAccess } from 'payload'

import { can, isAdmin, type Action, type ModuleId, type StaffUser } from './permissions'

export { can, isActive, isAdmin } from './permissions'

export const anyone: Access = () => true

/** Are voie dacă are cel puțin una dintre acțiuni pe modul (ex.: poze noi la produse = „Adaugă” sau „Modifică”). */
export const allow =
  (module: ModuleId, ...actions: Action[]): Access =>
  ({ req }) =>
    actions.some((action) => can(req.user, module, action))

/** Cele patru drepturi ale unei colecții, luate direct din modulul ei. */
export const moduleAccess = (module: ModuleId) => ({
  read: allow(module, 'read'),
  create: allow(module, 'create'),
  update: allow(module, 'update'),
  delete: allow(module, 'delete'),
})

export const adminOnly: Access = ({ req }) => isAdmin(req.user)

export const adminOnlyField: FieldAccess = ({ req }) => isAdmin(req.user)

/** Ascunde din meniu și din rute colecțiile pe care utilizatorul nu le vede (cele publice au `read` deschis). */
export const hiddenWithout =
  (module: ModuleId) =>
  ({ user }: { user: unknown }) =>
    !can(user as StaffUser | null, module, 'read')

/** Vizitatorii văd doar produsele publicate; în admin, cine are „Vede” la produse vede și ciornele. */
export const publishedOrStaff =
  (module: ModuleId): Access =>
  ({ req }) => {
    if (can(req.user, module, 'read')) return true
    return { _status: { equals: 'published' } }
  }
