/**
 * Echipa: formularul unui coleg (nume, email, „Ce face în firmă”, bifele de la „Altfel”), plus
 * drepturile spuse în cuvinte (Echipa și Contul meu).
 * Fără nimic de pe server: același schema zod verifică în browser și în serviciu.
 * Presetările de rol sunt în `../permissions` (o singură sursă); aici doar le folosim.
 */
import { z } from 'zod'

import {
  MODULES,
  PERMISSION_MODULES,
  ROLE_PRESETS,
  TEAM_ROLES,
  permissionsForRole,
  type ModulePermissions,
  type PermissionAction,
  type PermissionModule,
  type TeamRole,
  type UserPermissions,
} from '../permissions'

export { TEAM_ROLES, type TeamRole }

export const TEAM_LIMITS = { name: 100, email: 200 } as const

// ——— Mesajele serviciului (aici, ca ecranul să le recunoască fără să citească textul) ———

/** Versiunea veche: altcineva a salvat între timp; ecranul cere reîncărcarea. */
export const TEAM_CONFLICT = 'Altcineva a schimbat contul între timp. Reîncarcă pagina.'

export const TEAM_MESSAGES = {
  selfDemote: 'Nu-ți poți scoate singur drepturile de administrator. Roagă alt administrator, dacă e nevoie.',
  selfDeactivate: 'Nu-ți poți opri propriul cont. Roagă alt administrator, dacă e nevoie.',
  selfDelete: 'Nu-ți poți șterge propriul cont. Roagă alt administrator, dacă e nevoie.',
  lastAdmin: 'Trebuie să rămână cel puțin un administrator care poate intra. Fă întâi pe altcineva administrator.',
  inactiveLink: 'Contul e oprit. Pornește întâi „Poate intra”, apoi trimite-i linkul.',
} as const

/** Ce se întâmplă, spus înainte de salvare (fereastra de confirmare). */
export const TEAM_CONSEQUENCES = {
  becomesAdmin: 'Va putea tot, inclusiv echipa și conturile celorlalți.',
  emailChanged: 'Linkurile trimise înainte nu mai merg; intră cu adresa nouă.',
} as const

/** Capul coloanelor din „Pe scurt, poate să…”. */
export const MATRIX_ACTION_LABELS: Record<PermissionAction, string> = {
  read: 'Vadă',
  create: 'Adauge',
  update: 'Schimbe',
  delete: 'Șteargă',
}

/** Verbele pentru drepturile în cuvinte: „Cereri: vede, adaugă și schimbă.” (Echipa). */
export const ACTION_VERBS: Record<PermissionAction, string> = {
  read: 'vede',
  create: 'adaugă',
  update: 'schimbă',
  delete: 'șterge',
}

/** La fel, spus omului despre el însuși (Contul meu): „Cereri: vezi, adaugi și schimbi.” */
export const ACTION_VERBS_YOU: Record<PermissionAction, string> = {
  read: 'vezi',
  create: 'adaugi',
  update: 'schimbi',
  delete: 'ștergi',
}

/** Ordinea cardurilor „Ce face în firmă” (ca în ecranele aprobate). */
export const ROLE_CHOICES: readonly TeamRole[] = ['vanzari', 'depozit', 'vede', 'admin', 'altfel']

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export const teamNameSchema = z
  .string({ error: 'Scrie numele.' })
  .trim()
  .min(1, 'Scrie numele.')
  .max(TEAM_LIMITS.name, `Numele e prea lung: cel mult ${TEAM_LIMITS.name} de caractere.`)

/** Emailul de intrare: fără spații, cu litere mici (unic în bază). */
export const teamEmailSchema = z
  .string({ error: 'Scrie emailul.' })
  .trim()
  .toLowerCase()
  .min(1, 'Scrie emailul.')
  .max(TEAM_LIMITS.email, 'Emailul e prea lung.')
  .regex(EMAIL_PATTERN, 'Emailul nu arată bine. Scrie-l ca nume@exemplu.ro.')

const flag = z.boolean({ error: 'Bifele nu arată bine. Reîncarcă pagina.' }).optional()
const modulePermissionsSchema = z.object({ read: flag, create: flag, update: flag, delete: flag })

/** Bifele de la „Altfel”, așa cum vin din formular. Modulele necunoscute sunt refuzate. */
export const permissionsInputSchema = z.partialRecord(z.enum(PERMISSION_MODULES), modulePermissionsSchema, {
  error: 'Bifele nu arată bine. Reîncarcă pagina.',
})

export const teamMemberFormSchema = z.object({
  name: teamNameSchema,
  email: teamEmailSchema,
  role: z.enum(TEAM_ROLES, { error: 'Alege ce face în firmă.' }),
  permissions: permissionsInputSchema,
})

export type TeamMemberFormValues = z.input<typeof teamMemberFormSchema>

export const emptyTeamMemberForm: TeamMemberFormValues = {
  name: '',
  email: '',
  role: 'vanzari',
  permissions: {},
}

/**
 * „Adaugă”, „Schimbă” sau „Șterge” înseamnă și „Vede” (nu poți schimba ce nu vezi). Doar bifele `true`,
 * doar acțiunile care au sens la modul.
 */
export const withImpliedRead = (permissions: UserPermissions | null | undefined): UserPermissions => {
  const result: UserPermissions = {}
  for (const info of MODULES) {
    const given = permissions?.[info.id]
    if (!given) continue
    const kept: ModulePermissions = {}
    for (const action of info.actions) if (given[action] === true) kept[action] = true
    if (Object.keys(kept).length === 0) continue
    kept.read = true
    result[info.id] = kept
  }
  return result
}

/**
 * Ce dă rolul ales, după definiția de acum: `role`, `isAdmin` (adevărat doar la „admin”) și bifele
 * (la „Altfel”, cele de mână, cu „Vede” implicit).
 */
export const teamPermissions = (role: TeamRole, manual?: UserPermissions | null) =>
  permissionsForRole(role, role === 'altfel' ? withImpliedRead(manual) : {})

/** Aceleași bife (doar cele care au sens la module), oricum ar fi scrise. */
export const sameRights = (a: UserPermissions | null | undefined, b: UserPermissions | null | undefined): boolean =>
  MODULES.every((info) => info.actions.every((action) => Boolean(a?.[info.id]?.[action]) === Boolean(b?.[info.id]?.[action])))

/** Bifele salvate la un rol-presetare diferă de definiția de acum a rolului (rolul s-a schimbat în cod). */
export const differsFromPreset = (stored: { role: TeamRole; permissions: UserPermissions }): boolean =>
  stored.role !== 'admin' && stored.role !== 'altfel' && !sameRights(stored.permissions, teamPermissions(stored.role).permissions)

/**
 * Ce se salvează la un coleg. Regula, aceeași în browser și în serviciu:
 * - „admin”: `isAdmin = true`, fără bife; „Altfel”: bifele de mână (cu „Vede” implicit);
 * - o presetare nouă (alt rol decât cel salvat): bifele presetării, după definiția de acum;
 * - aceeași presetare: bifele salvate rămân cum sunt (nu se schimbă pe tăcute când se schimbă
 *   definiția în cod), afară de cazul în care omul a cerut bifele rolului („Pune bifele rolului”).
 */
export const rightsToSave = (
  input: { role: TeamRole; permissions?: UserPermissions | null },
  stored?: { role: TeamRole; permissions: UserPermissions } | null,
): { role: TeamRole; isAdmin: boolean; permissions: UserPermissions } => {
  const preset = teamPermissions(input.role, input.permissions)
  if (input.role === 'admin' || input.role === 'altfel') return preset
  if (!stored || stored.role !== input.role) return preset
  if (sameRights(withImpliedRead(input.permissions), preset.permissions)) return preset
  return { role: input.role, isAdmin: false, permissions: stored.permissions }
}

/**
 * O bifă schimbată în „Pe scurt, poate să…”: fără „Vadă”, restul rândului se golește; orice altă bifă
 * pune și „Vadă”.
 */
export const toggleMatrix = (
  permissions: UserPermissions,
  module: PermissionModule,
  action: PermissionAction,
  checked: boolean,
): UserPermissions => {
  const next: UserPermissions = { ...permissions }
  if (action === 'read' && !checked) {
    delete next[module]
    return next
  }
  const row: ModulePermissions = { ...(next[module] ?? {}) }
  if (checked) {
    row[action] = true
    row.read = true
  } else {
    delete row[action]
  }
  next[module] = row
  return next
}

/** Eticheta din lista de colegi: „Vânzări”, „Administrator”, „Drepturi alese de mână”. */
export const roleLabel = (member: { isAdmin: boolean; role: TeamRole }): string =>
  member.isAdmin ? ROLE_PRESETS.admin.shortLabel : ROLE_PRESETS[member.role].shortLabel

const joinRo = (words: string[]): string =>
  words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} și ${words.at(-1)}`

export type RightsLine = { module: PermissionModule | 'tot'; label: string; text: string }

/**
 * Drepturile în cuvinte, câte un rând pe parte a adminului: „Cereri: vede, adaugă și schimbă.”
 * Cu `you`, spuse omului despre el („vezi, adaugi”). Administratorul: un singur rând. Fără niciun drept: listă goală.
 */
export const rightsInWords = (
  subject: { isAdmin: boolean; permissions: UserPermissions | null | undefined },
  options: { you?: boolean } = {},
): RightsLine[] => {
  if (subject.isAdmin) {
    const can = options.you ? 'Poți' : 'Poate'
    return [{ module: 'tot', label: 'Tot', text: `${can} tot: toate părțile adminului, echipa și datele de pe site.` }]
  }
  const words = options.you ? ACTION_VERBS_YOU : ACTION_VERBS
  const lines: RightsLine[] = []
  for (const info of MODULES) {
    const given = subject.permissions?.[info.id]
    if (!given?.read) continue
    const verbs = info.actions.filter((action) => given[action] === true).map((action) => words[action])
    lines.push({ module: info.id, label: info.label, text: `${joinRo(verbs)}.` })
  }
  return lines
}
