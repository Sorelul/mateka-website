/**
 * Modulele adminului: din lista asta se fac meniul din stânga, meniul de jos de pe telefon și
 * pagina „În lucru”. Un modul nou = o intrare aici (și dreptul lui în @mateka/core/permissions).
 * Ce nu poate vedea un coleg nu apare în meniul lui, iar adresa îi răspunde 404.
 */
import { can, isAdmin, type PermissionModule, type PermissionSubject } from '@mateka/core/permissions'
import {
  Car,
  Folder,
  House,
  Inbox,
  Package,
  Shield,
  SlidersHorizontal,
  Truck,
  Users,
  Warehouse,
  type LucideIcon,
} from 'lucide-react'

export const MODULE_GROUPS = ['Vânzări', 'Catalog', 'Firma'] as const
export type ModuleGroup = (typeof MODULE_GROUPS)[number]

export type AdminModule = {
  id: string
  label: string
  href: string
  icon: LucideIcon
  group: ModuleGroup
  /** Dreptul „Vede” care deschide modulul; `admin` = doar administratorii (Echipa). */
  permission: PermissionModule | 'admin'
  /** Pe telefon, în meniul de jos (restul stau la „Mai mult”). */
  phone?: boolean
  /** Ce va face, pentru pagina „În lucru”. */
  description: string
}

export const HOME = { label: 'Acasă', href: '/', icon: House } as const

export const ADMIN_MODULES: readonly AdminModule[] = [
  {
    id: 'cereri',
    label: 'Cereri',
    href: '/cereri',
    icon: Inbox,
    group: 'Vânzări',
    permission: 'cereri',
    phone: true,
    description: 'Cererile de ofertă de pe site și de la telefon: pe cine suni, cui trimiți oferta, cine a cumpărat.',
  },
  {
    id: 'clienti',
    label: 'Clienți',
    href: '/clienti',
    icon: Users,
    group: 'Vânzări',
    permission: 'clienti',
    phone: true,
    description: 'Clienții, cu telefoanele, notele, fișierele și toate cererile lor.',
  },
  {
    id: 'produse',
    label: 'Produse',
    href: '/produse',
    icon: Package,
    group: 'Catalog',
    permission: 'produse',
    phone: true,
    description: 'Produsele și cheresteaua de pe site: prețuri, poze, descrieri, ce se vede pe site.',
  },
  {
    id: 'categorii',
    label: 'Categorii și mărci',
    href: '/categorii',
    icon: Folder,
    group: 'Catalog',
    permission: 'categorii',
    description: 'Cum e împărțit catalogul și mărcile de pe site.',
  },
  {
    id: 'furnizori',
    label: 'Furnizori',
    href: '/furnizori',
    icon: Truck,
    group: 'Catalog',
    permission: 'furnizori',
    description: 'De la cine vin produsele.',
  },
  {
    id: 'stoc',
    label: 'Stoc',
    href: '/stoc',
    icon: Warehouse,
    group: 'Catalog',
    permission: 'stoc',
    description: 'Ce intră și ce iese din depozit, inventarul și ce trebuie comandat.',
  },
  {
    id: 'flota',
    label: 'Mașini',
    href: '/masini',
    icon: Car,
    group: 'Firma',
    permission: 'flota',
    description: 'Mașinile firmei și actele lor: ITP, RCA, CASCO, rovinieta, cu alertă înainte să expire.',
  },
  {
    id: 'date-site',
    label: 'Date de pe site',
    href: '/date-site',
    icon: SlidersHorizontal,
    group: 'Firma',
    permission: 'setari',
    description: 'Telefoanele, programul, adresa și cine primește cererile pe email.',
  },
  {
    id: 'echipa',
    label: 'Echipa',
    href: '/echipa',
    icon: Shield,
    group: 'Firma',
    permission: 'admin',
    description: 'Cine intră în admin și ce poate face fiecare.',
  },
]

export const canSeeModule = (user: PermissionSubject | null | undefined, module: AdminModule): boolean =>
  module.permission === 'admin' ? isAdmin(user) : can(user, module.permission, 'read')

export const visibleModules = (user: PermissionSubject | null | undefined): AdminModule[] =>
  ADMIN_MODULES.filter((module) => canSeeModule(user, module))

/** Modulul de la adresa `/<segment>`, dacă există. */
export const moduleAt = (segment: string): AdminModule | undefined =>
  ADMIN_MODULES.find((module) => module.href === `/${segment}`)
