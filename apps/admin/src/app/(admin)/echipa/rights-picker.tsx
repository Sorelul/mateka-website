'use client'

/**
 * „Ce face în firmă” (cardurile cu presetări) și „Pe scurt, poate să…” (tabelul cu bife), ca în
 * ecranele aprobate. Tabelul arată bifele care se vor salva: la colegul deschis, cele salvate (nu
 * definiția de acum a rolului); la alt rol, ale rolului. Bifele se schimbă de mână doar la „Altfel”.
 * Regula e aceeași ca în serviciu (`rightsToSave` din @mateka/core/forms/team).
 */
import {
  MATRIX_ACTION_LABELS,
  ROLE_CHOICES,
  sameRights,
  teamPermissions,
  toggleMatrix,
  type TeamRole,
} from '@mateka/core/forms/team'
import {
  MODULES,
  PERMISSION_ACTIONS,
  ROLE_PRESETS,
  type PermissionAction,
  type PermissionModule,
  type UserPermissions,
} from '@mateka/core/permissions'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

const ACTION_WORDS: Record<PermissionAction, string> = { read: 'vadă', create: 'adauge', update: 'schimbe', delete: 'șteargă' }

/** Scrise lângă bifă când tabelul nu încape (telefon, card îngust). */
const ACTION_SHORT: Record<PermissionAction, string> = { read: 'Vede', create: 'Adaugă', update: 'Schimbă', delete: 'Șterge' }

/** Ce poate face un administrator: tot, pe fiecare parte. */
const everything = (): UserPermissions =>
  Object.fromEntries(
    MODULES.map((info) => [info.id, Object.fromEntries(info.actions.map((action) => [action, true]))]),
  ) as UserPermissions

const isPreset = (role: TeamRole) => role !== 'admin' && role !== 'altfel'

type RightsPickerProps = {
  idPrefix: string
  role: TeamRole
  /** Bifele care se vor salva (la „admin” nu contează: poate tot). */
  permissions: UserPermissions
  /** Ce e salvat acum la coleg (null la un coleg nou). */
  stored?: { role: TeamRole; permissions: UserPermissions } | null
  onChange: (role: TeamRole, permissions: UserPermissions) => void
  /** Roluri care nu se pot alege, cu motivul (de exemplu: nu-ți scoți singur drepturile). */
  locked?: { roles: readonly TeamRole[]; reason: string } | null
  error?: string
}

export const RightsPicker = ({ idPrefix, role, permissions, stored, onChange, locked, error }: RightsPickerProps) => {
  const editable = role === 'altfel'
  const shown = role === 'admin' ? everything() : permissions
  const lockedRoles = new Set(locked?.roles ?? [])
  const presetDefinition = isPreset(role) ? teamPermissions(role).permissions : null
  const differs = presetDefinition !== null && !sameRights(permissions, presetDefinition)

  const pickRole = (next: TeamRole) => {
    if (next === role) return
    // „Altfel” pornește de la ce se vede acum; înapoi la rolul salvat = bifele salvate.
    if (next === 'altfel') return onChange('altfel', shown)
    if (next === 'admin') return onChange('admin', {})
    if (stored && next === stored.role) return onChange(next, stored.permissions)
    onChange(next, teamPermissions(next).permissions)
  }

  const toggle = (module: PermissionModule, action: PermissionAction, checked: boolean) => {
    if (!editable) return
    onChange('altfel', toggleMatrix(permissions, module, action, checked))
  }

  const nothing = editable && MODULES.every((info) => !permissions[info.id]?.read)

  /** O bifă, aceeași în tabel și în blocurile de pe telefon (se vede doar una dintre ele). */
  const checkbox = (module: PermissionModule, label: string, action: PermissionAction) => (
    <input
      type="checkbox"
      aria-label={`Să ${ACTION_WORDS[action]} la ${label}`}
      checked={Boolean(shown[module]?.[action])}
      disabled={!editable}
      onChange={(event) => toggle(module, action, event.target.checked)}
      className="size-[22px] shrink-0 accent-primary"
    />
  )

  return (
    <div className="flex flex-col gap-6">
      <fieldset className="flex flex-col gap-3" aria-describedby={locked ? `${idPrefix}-role-locked` : undefined}>
        <legend className="mb-1 text-lg font-bold">Ce face în firmă</legend>
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {ROLE_CHOICES.map((choice) => {
            const disabled = lockedRoles.has(choice)
            return (
              <label
                key={choice}
                className={cn(
                  'flex min-h-24 cursor-pointer items-start gap-3 rounded-xl border border-input bg-white p-4 has-checked:border-2 has-checked:border-primary has-checked:bg-primary-soft has-focus-visible:ring-3 has-focus-visible:ring-ring/30',
                  disabled && 'cursor-not-allowed opacity-60',
                )}
              >
                <input
                  type="radio"
                  name={`${idPrefix}-role`}
                  value={choice}
                  checked={role === choice}
                  disabled={disabled}
                  onChange={() => pickRole(choice)}
                  className="mt-1 size-5 shrink-0 accent-primary"
                />
                <span className="flex flex-col gap-1">
                  <span className="text-[17px] font-bold">{ROLE_PRESETS[choice].label}</span>
                  <span className="text-sm leading-snug text-text-2">
                    {choice === 'altfel' ? 'Bifezi tu, mai jos, ce poate face.' : ROLE_PRESETS[choice].description}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
        {locked ? (
          <p id={`${idPrefix}-role-locked`} className="text-[15px] text-muted-foreground">
            {locked.reason}
          </p>
        ) : null}
        {error ? <p className="text-[15px] font-medium text-destructive">{error}</p> : null}
      </fieldset>

      <section className="flex flex-col gap-2.5" aria-labelledby={`${idPrefix}-matrix`}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={`${idPrefix}-matrix`} className="text-lg font-bold">
            Pe scurt, poate să…
          </h3>
          <p className="text-[15px] text-muted-foreground">
            {editable ? 'Bifează ce poate face. Fără „Vadă”, restul nu contează.' : 'Vine din rolul ales. Alege „Altfel” ca să schimbi bifele.'}
          </p>
        </div>
        {differs ? (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-primary/30 bg-primary-soft px-4 py-3">
            <p className="text-[15px] text-ink">
              <strong>Bifele diferă de rolul de acum.</strong> Rolul „{ROLE_PRESETS[role].label}” dă acum alte bife; la
              salvare rămân cele de mai jos.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => onChange(role, presetDefinition ?? {})}>
              Pune bifele rolului
            </Button>
          </div>
        ) : null}
        {/*
          După lățimea cardului, nu a ecranului (pe calculator, lista colegilor ia și ea loc):
          îngust = câte un bloc pe parte a adminului, cu bifele scrise sub nume; lat = tabelul.
          Niciodată derulare pe orizontală. Fiecare bifă își păstrează numele pentru cititorul de ecran.
        */}
        <div className="@container">
          <ul className="flex flex-col divide-y divide-line @min-[22rem]:hidden">
            {MODULES.map((info) => (
              <li key={info.id} className="flex flex-col gap-1.5 py-3 first:pt-0">
                <span className="font-semibold">{info.label}</span>
                <span className="grid grid-cols-2 gap-x-2">
                  {info.actions.map((action) => (
                    <label
                      key={action}
                      className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg pr-3 pl-1 text-[15px] has-focus-visible:ring-3 has-focus-visible:ring-ring/30 has-disabled:cursor-default"
                    >
                      {checkbox(info.id, info.label, action)}
                      <span aria-hidden>{ACTION_SHORT[action]}</span>
                    </label>
                  ))}
                </span>
              </li>
            ))}
            <li className="py-3 text-[15px]">
              <span className="font-semibold">Echipa: </span>
              <span className="text-muted-foreground">{role === 'admin' ? 'da, e administrator.' : 'doar administratorii.'}</span>
            </li>
          </ul>

          <table className="hidden w-full table-fixed border-collapse text-base @min-[22rem]:table">
            <thead>
              <tr className="text-left text-[13px] font-semibold text-muted-foreground">
                <th scope="col" className="py-2 pr-2 font-semibold">
                  Partea din admin
                </th>
                {PERMISSION_ACTIONS.map((action) => (
                  <th key={action} scope="col" className="w-16 py-2 text-center font-semibold">
                    {MATRIX_ACTION_LABELS[action]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MODULES.map((info) => (
                <tr key={info.id} className="border-t border-line">
                  <th scope="row" className="h-12 py-1 pr-2 text-left leading-tight font-semibold break-words">
                    {info.label}
                  </th>
                  {PERMISSION_ACTIONS.map((action) => (
                    <td key={action} className="text-center">
                      {info.actions.includes(action) ? (
                        <label className="inline-flex size-11 cursor-pointer items-center justify-center rounded-lg has-focus-visible:ring-3 has-focus-visible:ring-ring/30 has-disabled:cursor-default">
                          {checkbox(info.id, info.label, action)}
                        </label>
                      ) : (
                        <span className="text-muted-foreground" aria-label="nu e cazul">
                          –
                        </span>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
              <tr className="border-t border-line">
                <th scope="row" className="h-12 py-1 pr-2 text-left font-semibold">
                  Echipa
                </th>
                <td colSpan={4} className="text-center text-[15px] text-muted-foreground">
                  {role === 'admin' ? 'Da, e administrator.' : 'Doar administratorii.'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        {nothing ? (
          <p className="text-[15px] font-medium text-text-2">
            Așa cum e acum, nu poate vedea nicio parte a adminului. Bifează măcar „Vadă” la ce trebuie să lucreze.
          </p>
        ) : (
          <p className="text-[15px] text-muted-foreground">Ce nu poate vedea nu apare deloc în meniul lui.</p>
        )}
      </section>
    </div>
  )
}
