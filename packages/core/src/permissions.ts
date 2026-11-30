/**
 * Cine ce poate face în admin. Mutat din adminul Payload al site-ului (scos în valul 3). Pe fiecare
 * modul, un coleg poate să vadă, să adauge, să modifice sau să șteargă. Administratorul poate tot,
 * inclusiv echipa. Un cont oprit nu poate nimic.
 *
 * Fără nimic de pe server: fișierul se folosește și în browser (meniul, butoanele).
 * Presetările de rol („Ce face în firmă” de pe ecranul Echipa) sunt definite doar aici.
 */
import {
  PERMISSION_ACTIONS,
  PERMISSION_MODULES,
  TEAM_ROLES,
  type ModulePermissions,
  type PermissionAction,
  type PermissionModule,
  type TeamRole,
  type UserPermissions,
} from '@mateka/db/values'

export { PERMISSION_ACTIONS, PERMISSION_MODULES, TEAM_ROLES }
export type { ModulePermissions, PermissionAction, PermissionModule, TeamRole, UserPermissions }

export const ACTION_LABELS: Record<PermissionAction, string> = {
  read: 'Vede',
  create: 'Adaugă',
  update: 'Modifică',
  delete: 'Șterge',
}

export type ModuleInfo = {
  id: PermissionModule
  label: string
  description?: string
  /** Acțiunile care au sens la modul („Date de pe site” nu se adaugă și nu se șterg). */
  actions: readonly PermissionAction[]
}

export const MODULES: readonly ModuleInfo[] = [
  {
    id: 'cereri',
    label: 'Cereri',
    description: 'Cu pozele și fișierele trimise de clienți. „Modifică” înseamnă și trimiterea ofertei.',
    actions: PERMISSION_ACTIONS,
  },
  {
    id: 'clienti',
    label: 'Clienți',
    description: 'Cu notele și fișierele lor. Unirea a doi clienți dublați cere „Modifică” și „Șterge”.',
    actions: PERMISSION_ACTIONS,
  },
  { id: 'produse', label: 'Produse', description: 'Cu pozele lor.', actions: PERMISSION_ACTIONS },
  { id: 'categorii', label: 'Categorii și mărci', actions: PERMISSION_ACTIONS },
  { id: 'furnizori', label: 'Furnizori', actions: PERMISSION_ACTIONS },
  {
    id: 'setari',
    label: 'Date de pe site',
    description: 'Telefoane, program, adresa, datele firmei, cine primește cererile pe email.',
    actions: ['read', 'update'],
  },
  {
    id: 'stoc',
    label: 'Stoc',
    description: 'Ce intră și ce iese din depozit, inventarul și stocul minim. „Șterge” înseamnă anularea unei mișcări greșite.',
    actions: PERMISSION_ACTIONS,
  },
  {
    id: 'flota',
    label: 'Mașini',
    description: 'Mașinile firmei și actele lor (ITP, RCA, CASCO, rovinieta, ISCIR).',
    actions: PERMISSION_ACTIONS,
  },
]

export const moduleInfo = (id: PermissionModule): ModuleInfo => MODULES.find((m) => m.id === id)!

/** Cât trebuie să știm despre un cont ca să-i verificăm drepturile. */
export type PermissionSubject = {
  isAdmin?: boolean | null
  active?: boolean | null
  permissions?: UserPermissions | null
}

type MaybeSubject = PermissionSubject | null | undefined

/** Un cont fără câmpul „Poate intra” (null) contează ca activ, ca în Payload. */
export const isActive = (user: MaybeSubject): user is PermissionSubject => Boolean(user) && user?.active !== false

export const isAdmin = (user: MaybeSubject): boolean => isActive(user) && Boolean(user.isAdmin)

export const can = (user: MaybeSubject, module: PermissionModule, action: PermissionAction): boolean => {
  if (!isActive(user)) return false
  if (user.isAdmin) return true
  return Boolean(user.permissions?.[module]?.[action])
}

/** Echipa (conturi, drepturi, linkuri de parolă) e doar a administratorului. */
export const canManageTeam = isAdmin

// ——— Presetările de rol ———

const allActions: ModulePermissions = { read: true, create: true, update: true, delete: true }

export type RolePreset = {
  label: string
  /** Rândul de sub nume, pe ecranul Echipa. */
  description: string
  /** Eticheta din lista de colegi. */
  shortLabel: string
}

export const ROLE_PRESETS: Record<TeamRole, RolePreset> = {
  vanzari: {
    label: 'Vânzări',
    shortLabel: 'Vânzări',
    description: 'Cereri și clienți: tot, fără să șteargă. Produsele și stocul doar le vede.',
  },
  depozit: {
    label: 'Depozit și catalog',
    shortLabel: 'Depozit și catalog',
    description: 'Produse, categorii, furnizori, stoc: tot. Cererile și mașinile doar le vede.',
  },
  vede: { label: 'Doar se uită', shortLabel: 'Doar se uită', description: 'Vede tot, nu schimbă nimic.' },
  admin: {
    label: 'Administrator',
    shortLabel: 'Administrator',
    description: 'Tot, inclusiv echipa și datele firmei.',
  },
  altfel: {
    label: 'Altfel (aleg eu)',
    shortLabel: 'Drepturi alese de mână',
    description: 'Bifezi tu ce poate face.',
  },
}

/** Drepturile fiecărei presetări. „admin” nu are bife (are isAdmin), „altfel” le are de mână. */
const PRESET_PERMISSIONS: Record<Exclude<TeamRole, 'admin' | 'altfel'>, UserPermissions> = {
  vanzari: {
    cereri: { read: true, create: true, update: true },
    clienti: { read: true, create: true, update: true },
    produse: { read: true },
    categorii: { read: true },
    stoc: { read: true },
  },
  depozit: {
    produse: allActions,
    categorii: allActions,
    furnizori: allActions,
    cereri: { read: true },
    stoc: allActions,
    flota: { read: true },
  },
  vede: Object.fromEntries(PERMISSION_MODULES.map((m) => [m, { read: true }])) as UserPermissions,
}

/**
 * Ce se salvează la un coleg când i se alege rolul: `isAdmin` și bifele. La „altfel” se păstrează
 * bifele alese de mână (curățate). Rolul „admin” ține `isAdmin = true`, celelalte `false`.
 */
export const permissionsForRole = (
  role: TeamRole,
  manual: UserPermissions | null | undefined = {},
): { role: TeamRole; isAdmin: boolean; permissions: UserPermissions } => {
  if (role === 'admin') return { role, isAdmin: true, permissions: {} }
  if (role === 'altfel') return { role, isAdmin: false, permissions: cleanPermissions(manual) }
  return { role, isAdmin: false, permissions: cleanPermissions(PRESET_PERMISSIONS[role]) }
}

/**
 * Doar bifele `true`, doar module și acțiuni care există și au sens la modul. Fără „Vede”, restul
 * bifelor unui modul nu contează, deci modulul dispare.
 */
export const cleanPermissions = (permissions: UserPermissions | null | undefined): UserPermissions => {
  const clean: UserPermissions = {}
  for (const info of MODULES) {
    const given = permissions?.[info.id]
    if (!given?.read) continue
    const kept: ModulePermissions = {}
    for (const action of info.actions) if (given[action] === true) kept[action] = true
    clean[info.id] = kept
  }
  return clean
}

const samePermissions = (a: UserPermissions, b: UserPermissions): boolean =>
  MODULES.every((info) => info.actions.every((action) => Boolean(a[info.id]?.[action]) === Boolean(b[info.id]?.[action])))

/** Presetarea care se potrivește exact cu bifele (la copierea din Payload), altfel „altfel”. */
export const roleForPermissions = (isAdminFlag: boolean, permissions: UserPermissions | null | undefined): TeamRole => {
  if (isAdminFlag) return 'admin'
  const clean = cleanPermissions(permissions)
  const match = (Object.keys(PRESET_PERMISSIONS) as (keyof typeof PRESET_PERMISSIONS)[]).find((role) =>
    samePermissions(cleanPermissions(PRESET_PERMISSIONS[role]), clean),
  )
  return match ?? 'altfel'
}
