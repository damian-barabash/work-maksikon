import { motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { useMasterState, usePeople } from '../lib/queries'
import { Avatar, ErrorBox, PageLoader, SuccessCheck } from '../ui/misc'
import { Button } from '../ui/Button'
import { ConnPill } from '../shell/ConnPill'
import { MASTER_NAV, isActive } from '../shell/nav'
import { Onboarding } from './Onboarding'
import { WednesdayGate } from './WednesdayGate'
import { Today } from './Today'
import { MyJobs } from './MyJobs'
import { MasterTicket } from './MasterTicket'
import { Earnings } from './Earnings'
import { MySchedule } from './MySchedule'
import Profile from '../pages/Profile'

export default function MasterApp() {
  const st = useMasterState()
  const { t } = useT()
  const loc = useLocation()
  const { profile } = useAuth()
  const seenKey = `mk-verified-seen-${profile?.id}`
  const [celebrate, setCelebrate] = useState(false)
  const verified = st.data?.verified

  const people = usePeople()
  const verifiedAt = profile ? people.data?.masterById.get(profile.id)?.verified_at : undefined
  useEffect(() => {
    // show once per device, only for a freshly verified account (≤ 14 days)
    if (!verified || !verifiedAt || localStorage.getItem(seenKey) === '1') return
    if (Date.now() - new Date(verifiedAt).getTime() < 14 * 86400_000) setCelebrate(true)
    else localStorage.setItem(seenKey, '1')
  }, [verified, verifiedAt, seenKey])

  if (st.isLoading) return <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}><PageLoader /></div>
  if (st.isError || !st.data) return <div style={{ padding: 16 }}><ErrorBox error={st.error} onRetry={() => st.refetch()} /></div>

  if (celebrate) {
    return (
      <div className="celebrate">
        <motion.div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 18, maxWidth: 420 }} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
          <SuccessCheck size={96} />
          <h1 style={{ fontSize: 32 }}>{t('ob.verifiedTitle')}</h1>
          <p className="muted" style={{ fontSize: 17 }}>{t('ob.verifiedText')}</p>
          <Button variant="primary" size="xl" block onClick={() => { localStorage.setItem(seenKey, '1'); setCelebrate(false) }}>{t('ob.go')}</Button>
        </motion.div>
      </div>
    )
  }

  if (!st.data.verified) return <Onboarding state={st.data} />

  if (st.data.must_fill_schedule && !loc.pathname.startsWith('/dzis') && !loc.pathname.startsWith('/zlecenia/')) {
    return <WednesdayGate state={st.data} />
  }

  return (
    <MasterShell gateLink={st.data.must_fill_schedule}>
      <Routes>
        <Route path="/" element={<Today />} />
        <Route path="/dzis" element={<Today limited />} />
        <Route path="/zlecenia" element={<MyJobs />} />
        <Route path="/zlecenia/:id" element={<MasterTicket />} />
        <Route path="/zarobki" element={<Earnings />} />
        <Route path="/grafik" element={<MySchedule />} />
        <Route path="/profil" element={<Profile />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </MasterShell>
  )
}

function MasterShell({ children, gateLink }: { children: ReactNode; gateLink?: boolean }) {
  const { t } = useT()
  const { profile } = useAuth()
  const loc = useLocation()
  const limited = gateLink && (loc.pathname.startsWith('/dzis') || loc.pathname.startsWith('/zlecenia/'))
  const first = (profile?.full_name ?? '').split(' ')[0]
  return (
    <div className="m-shell master">
      {/* desktop: side navigation (hidden < 1024 px, where the header + bottom tab bar take over) */}
      <aside className="m-side" aria-label={t('nav.menu')}>
        <Link to="/" className="m-side-logo" aria-label="Maksikon"><img src="/brand/Wordmark-Grafit.svg" alt="Maksikon" /></Link>
        {limited ? (
          <div className="m-side-gate">
            <Link to="/" className="btn btn-primary btn-block">{t('wg.title')}</Link>
          </div>
        ) : (
          <nav className="m-side-nav">
            {MASTER_NAV.map((i) => {
              const on = isActive(i.to, loc.pathname)
              return (
                <NavLink key={i.to} to={i.to} end={i.to === '/'} className={`m-side-link${on ? ' on' : ''}`}>
                  {on && <motion.span layoutId="mside-ind" className="m-side-ind" transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }} />}
                  <i.icon />
                  <span>{t(i.key)}</span>
                </NavLink>
              )
            })}
          </nav>
        )}
        <div className="m-side-spacer" />
        <ConnPill />
        <Link to="/profil" className="m-side-user">
          <Avatar name={profile?.full_name} url={profile?.avatar_url} />
          <span className="grow" style={{ minWidth: 0 }}>
            <span className="m-side-name ellipsis">{profile?.full_name}</span>
            <span className="m-side-role">{t('role.master')}</span>
          </span>
        </Link>
      </aside>
      <header className="m-head">
        <Link to="/" className="m-logo" aria-label="Maksikon"><img src="/brand/Monogram-Kobalt.svg" alt="" /></Link>
        <div className="m-title">{t('mt.hello', { name: first })}</div>
        <ConnPill compact />
        <Link to="/profil" aria-label={t('nav.profileShort')}><Avatar name={profile?.full_name} url={profile?.avatar_url} /></Link>
      </header>
      <main className="m-content">
        {/* enter-only: route children change immediately, an exit animation could hang on a blank screen */}
        <motion.div key={loc.pathname} className="page" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.18 }}>
          {children}
        </motion.div>
      </main>
      {!limited && (
        <nav className="tabbar" aria-label={t('nav.menu')}>
          {MASTER_NAV.map((i) => {
            const on = isActive(i.to, loc.pathname)
            return (
              <NavLink key={i.to} to={i.to} end={i.to === '/'} className={`tab${on ? ' on' : ''}`}>
                {on && <motion.span layoutId="mtab-ind" className="tab-ind" transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }} />}
                <motion.span animate={{ scale: on ? 1.08 : 1 }} style={{ display: 'grid' }}><i.icon /></motion.span>
                <span className="tab-lbl">{t(i.key)}</span>
              </NavLink>
            )
          })}
        </nav>
      )}
      {limited && (
        <div className="tabbar" style={{ display: 'flex', alignItems: 'center', padding: '0 12px' }}>
          <Link to="/" className="btn btn-primary btn-block btn-lg">{t('wg.title')}</Link>
        </div>
      )}
    </div>
  )
}
