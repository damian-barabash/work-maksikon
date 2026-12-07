import { Banknote, CalendarDays, CalendarRange, ClipboardList, HardHat, LayoutGrid, Settings, Tags, UserPlus, Sun, Wallet, CalendarClock, UserRound } from 'lucide-react'
import type { DictKey } from '../lib/dict'
import type { Role } from '../lib/types'

export type NavGroup = 'work' | 'team' | 'money' | 'account'
export type NavItem = { to: string; key: DictKey; icon: typeof LayoutGrid; roles: Role[]; mobileMain?: boolean; group?: NavGroup }
/** desktop top nav is split into these segments (in order); mobile "more" sheet uses the same grouping */
export const NAV_GROUPS: NavGroup[] = ['work', 'team', 'money', 'account']

export const STAFF_NAV: NavItem[] = [
  { to: '/', key: 'nav.dashboard', icon: LayoutGrid, roles: ['admin', 'manager'], mobileMain: true, group: 'work' },
  { to: '/zlecenia', key: 'nav.tickets', icon: ClipboardList, roles: ['admin', 'manager'], mobileMain: true, group: 'work' },
  { to: '/kalendarz', key: 'nav.calendar', icon: CalendarDays, roles: ['admin', 'manager'], mobileMain: true, group: 'work' },
  { to: '/fachowcy', key: 'nav.masters', icon: HardHat, roles: ['admin', 'manager'], mobileMain: true, group: 'team' },
  { to: '/grafiki', key: 'nav.schedules', icon: CalendarRange, roles: ['admin', 'manager'], group: 'team' },
  { to: '/rekrutacja', key: 'nav.recruitment', icon: UserPlus, roles: ['admin', 'manager'], group: 'team' },
  { to: '/finanse', key: 'nav.finance', icon: Banknote, roles: ['admin'], group: 'money' },
  { to: '/cennik', key: 'nav.prices', icon: Tags, roles: ['admin'], group: 'money' },
]
export const SETTINGS_NAV: NavItem = { to: '/ustawienia', key: 'nav.settings', icon: Settings, roles: ['admin'], group: 'account' }

export const MASTER_NAV: NavItem[] = [
  { to: '/', key: 'nav.today', icon: Sun, roles: ['master'] },
  { to: '/zlecenia', key: 'nav.myJobs', icon: ClipboardList, roles: ['master'] },
  { to: '/zarobki', key: 'nav.earnings', icon: Wallet, roles: ['master'] },
  { to: '/grafik', key: 'nav.schedule', icon: CalendarClock, roles: ['master'] },
  { to: '/profil', key: 'nav.profileShort', icon: UserRound, roles: ['master'] },
]

export const isActive = (to: string, path: string) => (to === '/' ? path === '/' : path === to || path.startsWith(to + '/'))
