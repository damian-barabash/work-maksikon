import { motion } from 'motion/react'
import { CalendarClock, LogOut } from 'lucide-react'
import { Link } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtDay } from '../lib/format'
import { addDays } from '../lib/time'
import { useToast } from '../ui/Toast'
import { MasterScheduleForm } from './MySchedule'
import type { MasterState } from '../lib/types'

/** Full-screen blocking form: next week's schedule (from Wednesday). Only today's jobs stay reachable. */
export function WednesdayGate({ state }: { state: MasterState }) {
  const { t, lang } = useT()
  const { signOut } = useAuth()
  const toast = useToast()
  const ws = state.next_week_start
  return (
    <div className="onb">
      <header className="m-head">
        <div className="m-logo"><img src="/brand/Monogram-Kobalt.svg" alt="" /></div>
        <div className="m-title">{t('nav.schedule')}</div>
        <button className="icon-btn" onClick={() => signOut()} aria-label={t('nav.logout')}><LogOut /></button>
      </header>
      <main className="onb-main">
        <motion.div className="gate-hero" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
          <CalendarClock size={30} />
          <h1>{t('wg.title')}</h1>
          <p>{t('wg.text')}</p>
          <div className="tag dark" style={{ alignSelf: 'flex-start', height: 30, fontSize: 13 }}>{t('wg.week', { from: fmtDay(ws, lang, { day: 'numeric', month: 'long' }), to: fmtDay(addDays(ws, 6), lang, { day: 'numeric', month: 'long' }) })}</div>
        </motion.div>
        <Link to="/dzis" className="btn btn-white btn-lg btn-block">{t('mt.todayLink')}</Link>
        <section className="card"><MasterScheduleForm weekStart={ws} onSaved={() => toast.ok(t('wg.thanks'))} /></section>
      </main>
    </div>
  )
}
