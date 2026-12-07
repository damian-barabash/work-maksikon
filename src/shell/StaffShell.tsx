import { AnimatePresence, motion } from 'motion/react'
import { Bell, BellOff, BellRing, LogOut, MoreHorizontal, Plus, Settings, UserRound, Volume2, VolumeX } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { askNotify, notifyPermission, useLive } from '../lib/realtime'
import { useIsMobile } from '../lib/hooks'
import { PillTabs } from '../ui/misc'
import { Sheet } from '../ui/Sheet'
import { Button } from '../ui/Button'
import { useToast } from '../ui/Toast'
import { NewTicketSheet } from '../pages/NewTicket'
import { ConnPill } from './ConnPill'
import { UserMenu } from './UserMenu'
import { NAV_GROUPS, STAFF_NAV, SETTINGS_NAV, isActive, type NavItem } from './nav'

export function useNewTicket() {
  const nav = useNavigate()
  const loc = useLocation()
  return () => nav(loc.pathname + (loc.search ? loc.search + '&' : '?') + 'nowe=1')
}

export function StaffShell({ children }: { children: ReactNode }) {
  const { role } = useAuth()
  const { t } = useT()
  const loc = useLocation()
  const nav = useNavigate()
  const mobile = useIsMobile()
  const live = useLive()
  const items = STAFF_NAV.filter((i) => role && i.roles.includes(role))
  const current = items.find((i) => isActive(i.to, loc.pathname))
  const newOpen = new URLSearchParams(loc.search).has('nowe')
  const openNew = useNewTicket()
  const closeNew = () => {
    const p = new URLSearchParams(loc.search); p.delete('nowe')
    nav(loc.pathname + (p.toString() ? '?' + p : ''), { replace: true })
  }
  const [more, setMore] = useState(false)
  useEffect(() => { if (isActive('/zlecenia', loc.pathname)) live.markSeen() }, [loc.pathname, live.unseen]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setMore(false) }, [loc.pathname])

  const page = (
    // enter-only transition: an exit animation (mode="wait") never finishes when the next lazy page suspends → blank screen
    <motion.div key={loc.pathname.split('/')[1] || 'home'} className="page"
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}>
      {children}
    </motion.div>
  )

  if (mobile) {
    const main = items.filter((i) => i.mobileMain)
    const rest = items.filter((i) => !i.mobileMain)
    const inRest = rest.some((i) => isActive(i.to, loc.pathname)) || isActive('/ustawienia', loc.pathname) || isActive('/profil', loc.pathname)
    return (
      <div className="m-shell">
        <header className="m-head">
          <Link to="/" className="m-logo" aria-label="Maksikon"><img src="/brand/Monogram-Kobalt.svg" alt="" /></Link>
          <div className="m-title">{current ? t(current.key) : isActive('/ustawienia', loc.pathname) ? t('nav.settings') : isActive('/profil', loc.pathname) ? t('nav.profile') : 'Maksikon'}</div>
          <ConnPill compact />
          <motion.button className="icon-btn" style={{ background: 'var(--kobalt)', color: '#fff', borderColor: 'var(--kobalt)' }} whileTap={{ scale: 0.9 }} onClick={openNew} aria-label={t('nav.newTicket')}><Plus /></motion.button>
          <UserMenu compact />
        </header>
        <main className="m-content">{page}</main>
        <nav className="tabbar" aria-label={t('nav.menu')}>
          {main.map((i) => {
            const on = isActive(i.to, loc.pathname)
            return (
              <NavLink key={i.to} to={i.to} className={`tab${on ? ' on' : ''}`} end={i.to === '/'}>
                {on && <motion.span layoutId="tab-ind" className="tab-ind" transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }} />}
                <i.icon />
                <span className="tab-lbl">{t(i.key)}</span>
                {i.to === '/zlecenia' && live.unseen > 0 && <motion.span className="tab-badge" initial={{ scale: 0 }} animate={{ scale: 1 }}>{live.unseen}</motion.span>}
              </NavLink>
            )
          })}
          <button className={`tab${inRest ? ' on' : ''}`} onClick={() => setMore(true)}>
            {inRest && <motion.span layoutId="tab-ind" className="tab-ind" />}
            <MoreHorizontal /><span className="tab-lbl">{t('common.more')}</span>
          </button>
        </nav>
        <Sheet open={more} onClose={() => setMore(false)} title={t('common.more')}>
          <div className="more-grid">
            {NAV_GROUPS.map((g) => {
              const its: NavItem[] = [...rest, ...(role === 'admin' ? [SETTINGS_NAV] : [])].filter((i) => i.group === g)
              if (g === 'account') its.push({ to: '/profil', key: 'nav.profile', icon: UserRound, roles: [], group: 'account' })
              if (!its.length) return null
              return (
                <div key={g} className="more-group">
                  {its.map((i) => <Link key={i.to} to={i.to} className="more-item"><i.icon />{t(i.key)}</Link>)}
                </div>
              )
            })}
          </div>
          <div className="col mt-16">
            <SoundToggle />
            <NotifyToggle />
          </div>
        </Sheet>
        <NewTicketSheet open={newOpen} onClose={closeNew} />
      </div>
    )
  }

  return (
    <div className="shell">
      <aside className="rail" aria-label={t('nav.menu')}>
        <Link to="/" className="rail-logo" aria-label="Maksikon"><img src="/brand/Monogram-Kobalt.svg" alt="" /></Link>
        <div className="rail-group">
          <motion.button className="rail-btn accent" whileTap={{ scale: 0.9 }} onClick={openNew} aria-label={t('nav.newTicket')}><Plus /><span className="tip">{t('nav.newTicket')}</span></motion.button>
          <RailSound />
          <RailNotify />
        </div>
        <div className="rail-spacer" />
        <div className="rail-group">
          {role === 'admin' && (
            <NavLink to="/ustawienia" className={({ isActive: a }) => `rail-btn${a ? ' on' : ''}`} aria-label={t('nav.settings')}><Settings /><span className="tip">{t('nav.settings')}</span></NavLink>
          )}
          <NavLink to="/profil" className={({ isActive: a }) => `rail-btn${a ? ' on' : ''}`} aria-label={t('nav.profile')}><UserRound /><span className="tip">{t('nav.profile')}</span></NavLink>
          <LogoutRail />
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <Link to="/" className="brand" aria-label="Maksikon">
            <img className="wm" src="/brand/Primary-Grafit.svg" alt="Maksikon" style={{ height: 24 }} />
            <img className="mono" src="/brand/Monogram-Kobalt.svg" alt="" />
          </Link>
          <nav className="topnav" aria-label={t('nav.menu')}>
            {NAV_GROUPS.map((g) => {
              const its = items.filter((i) => i.group === g)
              if (!its.length) return null
              return (
                <PillTabs key={g}
                  value={current && current.group === g ? current.to : ''}
                  onChange={(to) => nav(to)}
                  items={its.map((i) => ({ id: i.to, label: t(i.key), count: i.to === '/zlecenia' ? live.unseen : undefined }))}
                />
              )
            })}
          </nav>
          <div className="top-right">
            <ConnPill />
            <UserMenu />
          </div>
        </header>
        {page}
      </div>
      <NewTicketSheet open={newOpen} onClose={closeNew} />
    </div>
  )
}

function RailSound() {
  const { sound, setSound } = useLive()
  const { t } = useT()
  const label = sound ? t('nav.soundOn') : t('nav.soundOff')
  return (
    <motion.button className="rail-btn" whileTap={{ scale: 0.9 }} onClick={() => setSound(!sound)} aria-label={label} aria-pressed={sound}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span key={String(sound)} initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.6, opacity: 0 }} style={{ display: 'grid' }}>
          {sound ? <Volume2 /> : <VolumeX />}
        </motion.span>
      </AnimatePresence>
      <span className="tip">{label}</span>
    </motion.button>
  )
}

function RailNotify() {
  const { t } = useT()
  const toast = useToast()
  const [perm, setPerm] = useState(notifyPermission())
  if (perm === 'unsupported') return null
  const label = perm === 'granted' ? t('live.notifyOn') : perm === 'denied' ? t('live.notifyDenied') : t('live.notifyAsk')
  return (
    <motion.button className="rail-btn" whileTap={{ scale: 0.9 }} aria-label={label}
      onClick={async () => {
        const p = await askNotify(); setPerm(p)
        if (p === 'granted') toast.ok(t('live.notifyOn')); else if (p === 'denied') toast.err(t('live.notifyDenied'))
      }}>
      {perm === 'granted' ? <BellRing /> : perm === 'denied' ? <BellOff /> : <Bell />}
      {perm === 'default' && <span className="badge-dot" style={{ position: 'absolute', top: 11, right: 12, width: 8, height: 8, borderRadius: 8, background: 'var(--kobalt)' }} />}
      <span className="tip">{label}</span>
    </motion.button>
  )
}

function LogoutRail() {
  const { signOut } = useAuth()
  const { t } = useT()
  return <button className="rail-btn" onClick={() => signOut()} aria-label={t('nav.logout')}><LogOut /><span className="tip">{t('nav.logout')}</span></button>
}

export function SoundToggle() {
  const { sound, setSound } = useLive()
  const { t } = useT()
  return (
    <Button variant="soft" block onClick={() => setSound(!sound)} icon={sound ? <Volume2 /> : <VolumeX />} style={{ justifyContent: 'flex-start' }}>
      {sound ? t('nav.soundOn') : t('nav.soundOff')}
    </Button>
  )
}

export function NotifyToggle({ master }: { master?: boolean }) {
  const { t } = useT()
  const toast = useToast()
  const [perm, setPerm] = useState(notifyPermission())
  if (perm === 'unsupported') return null
  if (perm === 'granted') return <div className="alert ok"><BellRing />{t('live.notifyOn')}</div>
  if (perm === 'denied') return <div className="alert warn"><BellOff />{t('live.notifyDenied')}</div>
  return (
    <div className="alert info" style={{ alignItems: 'center' }}>
      <Bell />
      <div className="grow small">{master ? t('live.notifyWhyMaster') : t('live.notifyWhy')}</div>
      <Button size="sm" variant="primary" onClick={async () => { const p = await askNotify(); setPerm(p); if (p === 'granted') toast.ok(t('live.notifyOn')) }}>{t('live.enable')}</Button>
    </div>
  )
}
