import { APIError, type CollectionBeforeChangeHook, type CollectionBeforeDeleteHook, type CollectionConfig, type Field, type FieldAccess } from 'payload'

import { adminOnly, adminOnlyField, isActive, isAdmin } from '@/access'
import { ACTION_LABELS, MODULES } from '@/access/permissions'

/** O grupă pe modul, cu bifele pe un singur rând: Vede, Adaugă, Modifică, Șterge. */
const permissionFields: Field[] = MODULES.map((module) => ({
  name: module.id,
  type: 'group',
  label: module.label,
  admin: { description: 'description' in module ? module.description : undefined },
  fields: [
    {
      type: 'row',
      fields: module.actions.map((action) => ({
        name: action,
        type: 'checkbox',
        label: ACTION_LABELS[action],
        defaultValue: false,
      })),
    },
  ],
}))

/** Drepturile le schimbă doar un administrator; fiecare își vede propriile drepturi. */
const rightsFieldAccess: { read: FieldAccess; create: FieldAccess; update: FieldAccess } = {
  read: ({ req, doc }) => isAdmin(req.user) || (req.user != null && doc?.id === req.user.id),
  create: adminOnlyField,
  update: adminOnlyField,
}

const LAST_ADMIN_MESSAGE = 'Trebuie să rămână cel puțin un administrator activ.'

const otherActiveAdmins = async (req: Parameters<CollectionBeforeDeleteHook>[0]['req'], id: number | string) => {
  const { totalDocs } = await req.payload.count({
    collection: 'users',
    where: { and: [{ isAdmin: { equals: true } }, { active: { equals: true } }, { id: { not_equals: id } }] },
    req,
    overrideAccess: true,
  })
  return totalDocs
}

const protectAdmins: CollectionBeforeChangeHook = async ({ data, operation, originalDoc, req }) => {
  if (operation === 'create') {
    // Primul cont (din ecranul „Creează primul utilizator”) e administrator, altfel n-ar putea face nimic.
    const { totalDocs } = await req.payload.count({ collection: 'users', req, overrideAccess: true })
    if (totalDocs === 0) return { ...data, isAdmin: true, active: true }
    return data
  }

  const wasActiveAdmin = Boolean(originalDoc?.isAdmin) && originalDoc?.active !== false
  const staysActiveAdmin = Boolean(data.isAdmin ?? originalDoc?.isAdmin) && (data.active ?? originalDoc?.active) !== false
  if (wasActiveAdmin && !staysActiveAdmin && (await otherActiveAdmins(req, originalDoc.id)) === 0) {
    throw new APIError(LAST_ADMIN_MESSAGE, 400, undefined, true)
  }
  return data
}

const protectDelete: CollectionBeforeDeleteHook = async ({ id, req }) => {
  if (req.user && String(req.user.id) === String(id)) {
    throw new APIError('Nu-ți poți șterge propriul cont. Roagă alt administrator.', 400, undefined, true)
  }
  const user = await req.payload.findByID({ collection: 'users', id, depth: 0, req, overrideAccess: true, disableErrors: true })
  if (user?.isAdmin && user.active !== false && (await otherActiveAdmins(req, id)) === 0) {
    throw new APIError(LAST_ADMIN_MESSAGE, 400, undefined, true)
  }
}

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Utilizator', plural: 'Utilizatori' },
  admin: {
    useAsTitle: 'email',
    group: 'Administrare',
    defaultColumns: ['email', 'name', 'isAdmin', 'active'],
    // Lista conturilor o vede doar administratorul; fiecare își schimbă datele din „Contul meu”.
    hidden: ({ user }) => !isAdmin(user as Parameters<typeof isAdmin>[0]),
  },
  auth: true,
  access: {
    // Colegii își văd numele între ei (ex.: cine a scris o notă la client); drepturile, doar ale lor.
    read: ({ req }) => isActive(req.user),
    create: adminOnly,
    update: ({ req }) => {
      if (isAdmin(req.user)) return true
      return isActive(req.user) ? { id: { equals: req.user.id } } : false
    },
    delete: adminOnly,
    unlock: adminOnly,
    // Un cont dezactivat nu mai intră în admin, nici cu o sesiune deja deschisă.
    admin: ({ req }) => isActive(req.user),
  },
  hooks: {
    beforeChange: [protectAdmins],
    beforeDelete: [protectDelete],
    beforeLogin: [
      ({ user }) => {
        if (user.active === false) {
          throw new APIError('Contul e dezactivat. Vorbește cu un administrator.', 403, undefined, true)
        }
      },
    ],
  },
  fields: [
    { name: 'name', type: 'text', label: 'Nume' },
    {
      name: 'active',
      type: 'checkbox',
      label: 'Cont activ',
      defaultValue: true,
      access: rightsFieldAccess,
      admin: {
        position: 'sidebar',
        description: 'Debifează când cineva pleacă din firmă: nu mai poate intra, dar notele și istoricul lui rămân.',
      },
    },
    {
      name: 'isAdmin',
      type: 'checkbox',
      label: 'Administrator',
      defaultValue: false,
      access: rightsFieldAccess,
      admin: {
        position: 'sidebar',
        description: 'Vede și schimbă tot, inclusiv conturile celorlalți. Bifele de pe module nu mai contează.',
      },
    },
    {
      name: 'permissions',
      type: 'group',
      label: 'Ce poate face în admin',
      access: rightsFieldAccess,
      admin: {
        description: 'Fără „Vede”, modulul nu apare deloc în meniu.',
        condition: (data) => !data?.isAdmin,
      },
      fields: permissionFields,
    },
  ],
}
