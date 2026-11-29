/**
 * Cine ce poate face în admin. Logica stă aici, fără nimic legat de Payload, ca să rămână la fel
 * oricare ar fi backendul: pe fiecare modul, un utilizator poate să vadă, să adauge, să modifice
 * sau să șteargă. Administratorul poate tot, inclusiv conturile altora. Un cont dezactivat nu poate nimic.
 * Fișierul e folosit și în browser (panourile din admin), deci nu importă nimic de pe server.
 */

export type Action = 'read' | 'create' | 'update' | 'delete'

export const ACTION_LABELS: Record<Action, string> = {
  read: 'Vede',
  create: 'Adaugă',
  update: 'Modifică',
  delete: 'Șterge',
}

const ALL_ACTIONS: Action[] = ['read', 'create', 'update', 'delete']

export const MODULES = [
  {
    id: 'cereri',
    label: 'Cereri de ofertă',
    description: 'Cu pozele și fișierele trimise de clienți. „Modifică” înseamnă și trimiterea ofertei.',
    actions: ALL_ACTIONS,
  },
  {
    id: 'clienti',
    label: 'Clienți',
    description: 'Cu notele și fișierele lor. Unirea a doi clienți dublați cere „Modifică” și „Șterge”.',
    actions: ALL_ACTIONS,
  },
  { id: 'produse', label: 'Produse', description: 'Cu pozele lor.', actions: ALL_ACTIONS },
  { id: 'categorii', label: 'Categorii și mărci', actions: ALL_ACTIONS },
  { id: 'furnizori', label: 'Furnizori', actions: ALL_ACTIONS },
  {
    id: 'setari',
    label: 'Setări site',
    description: 'Telefoane, program, adresa, cine primește cererile pe email.',
    actions: ['read', 'update'] as Action[],
  },
] as const satisfies readonly { id: string; label: string; description?: string; actions: Action[] }[]

export type ModuleId = (typeof MODULES)[number]['id']

type ModulePermissions = Partial<Record<Action, boolean | null>>

/** Cât trebuie să știm despre un cont ca să-i verificăm drepturile. */
export type StaffUser = {
  id: number | string
  isAdmin?: boolean | null
  active?: boolean | null
  permissions?: Partial<Record<ModuleId, ModulePermissions | null>> | null
}

type MaybeUser = StaffUser | null | undefined

/** Conturile vechi, dinainte de câmpul „Cont activ”, contează ca active. */
export const isActive = (user: MaybeUser): user is StaffUser => Boolean(user) && user?.active !== false

export const isAdmin = (user: MaybeUser): boolean => isActive(user) && Boolean(user.isAdmin)

export const can = (user: MaybeUser, module: ModuleId, action: Action): boolean => {
  if (!isActive(user)) return false
  if (user.isAdmin) return true
  return Boolean(user.permissions?.[module]?.[action])
}
