import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { useMasterState, usePeople } from '../lib/queries'
import { Avatar, ErrorBox, StripeLoader, SuccessCheck } from '../ui/misc'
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
import { ReportSuccess, reportEvents } from './ReportForm'
import { Sheet } from '../ui/Sheet'
import type { JobReport } from '../lib/types'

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

  if (st.isLoading) return <div style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}><StripeLoader /></div>
  if (st.isError || !st.data) return <div style={{ padding: 16 }}><ErrorBox error={st.error} onRetry={() => st.refetch()} /></div>

  if (celebrate) {
    return (
      <div className="celebrate">
        <motion.div className="col" style={{ alignItems: 'center', textAlign: 'center', gap: 18, maxWidth: 420 }} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 22 }}>
          <div className="celebrate-stripes" aria-hidden />
          <SuccessCheck size={120} color="#fff" />
          <h1 style={{ fontSize: 40 }}>{t('ob.verifiedTitle')}</h1>
          <p style={{ fontSize: 18, opacity: 0.9 }}>{t('ob.verifiedText')}</p>
          <Button variant="white" size="xl" block onClick={() => { localStorage.setItem(seenKey, '1'); setCelebrate(false) }}>{t('ob.go')}</Button>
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
  const [done, setDone] = useState<JobReport | null>(null)
  useEffect(() => {
    const h = (e: Event) => setDone((e as CustomEvent<JobReport>).detail)
    reportEvents.addEventListener('done', h)
    return () => reportEvents.removeEventListener('done', h)
  }, [])
  return (
    <div className="m-shell master">
      <header className="m-head">
        <Link to="/" className="m-logo" aria-label="Maksikon"><img src="/brand/Monogram-Kobalt.svg" alt="" /></Link>
        <div className="m-title">{t('mt.hello', { name: (profile?.full_name ?? '').split(' ')[0] })}</div>
        <ConnPill compact />
        <Link to="/profil" aria-label={t('nav.profileShort')}><Avatar name={profile?.full_name} url={profile?.avatar_url} /></Link>
      </header>
      <main className="m-content">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={loc.pathname} className="page" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} transition={{ duration: 0.18 }}>
            {children}
          </motion.div>
        </AnimatePresence>
      </main>
      {!limited && (
        <nav className="tabbar" aria-label={t('nav.menu')}>
          {MASTER_NAV.map((i) => {
            const on = isActive(i.to, loc.pathname)
            return (
              <NavLink key={i.to} to={i.to} end={i.to === '/'} className={`tab${on ? ' on' : ''}`}>
                {on && <motion.span layoutId="mtab-ind" className="tab-ind" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
                <motion.span animate={{ scale: on ? 1.08 : 1 }} style={{ display: 'grid' }}><i.icon /></motion.span>
                <span className="tab-lbl">{t(i.key)}</span>
              </NavLink>
            )
          })}
        </nav>
      )}
      <Sheet open={!!done} onClose={() => setDone(null)} title={t('rp.title')}>
        {done && <ReportSuccess done={done} onClose={() => setDone(null)} />}
      </Sheet>
      {limited && (
        <div className="tabbar" style={{ display: 'flex', alignItems: 'center', padding: '0 12px' }}>
          <Link to="/" className="btn btn-primary btn-block btn-lg">{t('wg.title')}</Link>
        </div>
      )}
    </div>
  )
}
