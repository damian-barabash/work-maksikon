import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronRight, ChevronUp } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router'
import { useT } from '../lib/i18n'
import { fmtDay, fmtMoney } from '../lib/format'
import { useBalances, useGeo, useMyTickets, useSchedules } from '../lib/queries'
import { useAuth } from '../lib/auth'
import { DAY_KEYS } from '../lib/types'
import { fullAddress } from '../lib/ticket'
import { addDays, todayW, wDate, wTime, weekStartOf } from '../lib/time'
import { useNow } from '../lib/hooks'
import { Empty, ErrorBox, SkRows, SuccessCheck } from '../ui/misc'
import { Button } from '../ui/Button'
import { PriceRows } from '../ui/PriceBox'
import { NotifyToggle } from '../shell/StaffShell'
import { notifyPermission } from '../lib/realtime'
import { JobHero, JobRow } from './jobs'
import { FocusJob } from './FocusJob'
import { phaseOf, pickFocus, useTakeover } from './focus'
import type { Completed } from './CloseFlow'

const MIN_KEY = 'mk-focus-min'

export function Today({ limited }: { limited?: boolean }) {
  const { t, lang } = useT()
  const q = useMyTickets()
  const geo = useGeo()
  const now = useNow(30_000)
  const today = todayW()
  const [sp, setSp] = useSearchParams()
  const { todays, hero, later, upcoming } = useMemo(() => {
    const open = (q.data ?? []).filter((x) => !['done', 'cancelled'].includes(x.status) && x.scheduled_at)
      .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!))
    const active = open.find((x) => x.status === 'en_route' || x.status === 'in_progress')
    const todays = open.filter((x) => wDate(x.scheduled_at!) === today || x.status === 'en_route' || x.status === 'in_progress')
    const hero = active ?? todays[0] ?? open[0]
    return {
      todays, hero,
      later: todays.filter((x) => x.id !== hero?.id),
      upcoming: open.filter((x) => wDate(x.scheduled_at!) > today && wDate(x.scheduled_at!) <= addDays(today, 3) && x.id !== hero?.id),
    }
  }, [q.data, today])

  // ── focus screen: from 60 min before a visit and while en route / working
  const focus = useMemo(() => pickFocus(q.data, now), [q.data, now])
  const focusKey = focus ? `${focus.id}:${phaseOf(focus)}` : ''
  // minimising hides the focus screen for this job until its phase changes
  const [minimized, setMinimized] = useState(() => sessionStorage.getItem(MIN_KEY) ?? '')
  const minimize = () => { sessionStorage.setItem(MIN_KEY, focusKey); setMinimized(focusKey) }
  const restore = () => { sessionStorage.removeItem(MIN_KEY); setMinimized('') }
  // "?job=<id>" (from the job page) → open the focus screen
  const want = sp.get('job')
  useEffect(() => {
    if (!want) return
    if (focus?.id === want) restore()
    const n = new URLSearchParams(sp); n.delete('job'); setSp(n, { replace: true })
  }, [want, focus?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [done, setDone] = useState<Completed | null>(null)
  const showFocus = !!focus && minimized !== focusKey && !done

  const addr = focus ? fullAddress(focus, geo.data?.cities, geo.data?.districts) : ''
  return (
    <>
      {focus && !showFocus && !done && (
        <motion.button type="button" className="fx-banner" onClick={restore} initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
          <span className="fx-banner-dot" aria-hidden />
          <span className="grow ellipsis">
            {focus.status === 'in_progress' || focus.status === 'en_route'
              ? t('fx.bannerActive', { addr: addr || focus.number })
              : t('fx.bannerNext', { time: focus.scheduled_at ? wTime(focus.scheduled_at) : '—', addr: addr || focus.number })}
          </span>
          <span className="fx-banner-go">{t('fx.backToJob')}<ChevronUp size={18} /></span>
        </motion.button>
      )}
      <div className="mt-head">
        <h1>{t('nav.today')}</h1>
        <p className="muted">{fmtDay(today, lang, { weekday: 'long', day: 'numeric', month: 'long' })} · {t('mt.jobsToday', { n: todays.length })}</p>
      </div>
      {!limited && notifyPermission() === 'default' && <NotifyToggle master />}
      <div className="mt-grid">
        <div className="mt-main">
          {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <SkRows n={3} h={120} /> : !hero ? (
            <div className="card mt-empty"><Empty title={t('mt.noJobsToday')} text={t('mt.noJobsTodayHint')} /></div>
          ) : (
            <>
              <div className="xs muted strong" style={{ marginBottom: -6 }}>{hero.status === 'en_route' || hero.status === 'in_progress' ? t('mt.current') : t('mt.next')}</div>
              <JobHero x={hero} />
              {later.length > 0 && (
                <section className="card">
                  <h3 className="section-title">{t('mt.later')}</h3>
                  <AnimatePresence initial={false}>{later.map((x) => <JobRow key={x.id} x={x} />)}</AnimatePresence>
                </section>
              )}
            </>
          )}
        </div>
        {!limited && (
          <aside className="mt-aside">
            {upcoming.length > 0 ? (
              <section className="card">
                <h3 className="section-title">{t('mt.upcoming')}</h3>
                {upcoming.map((x) => <JobRow key={x.id} x={x} />)}
              </section>
            ) : !q.isLoading && (
              <section className="card only-desktop">
                <h3 className="section-title">{t('mt.upcoming')}</h3>
                <p className="muted small">{t('mt.noUpcoming')}</p>
              </section>
            )}
            <WeekCard />
            <MoneyCard />
          </aside>
        )}
      </div>
      {createPortal(
        <AnimatePresence>
          {showFocus && <FocusJob key={focus.id} x={focus} onMinimize={minimize} onDone={setDone} />}
          {done && <DoneScreen key="done" done={done} onClose={() => setDone(null)} />}
        </AnimatePresence>,
        document.body,
      )}
    </>
  )
}

function DoneScreen({ done, onClose }: { done: Completed; onClose: () => void }) {
  const { t } = useT()
  const reduce = useReducedMotion()
  useTakeover()
  return (
    <motion.div className="fx fx-done" role="dialog" aria-modal="true" aria-label={t('fx.doneTitle')}
      initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="fx-body" style={{ alignItems: 'center', textAlign: 'center' }}>
        <SuccessCheck size={96} />
        <h1 style={{ fontSize: 30 }}>{t('fx.doneTitle')}</h1>
        <p className="muted" style={{ fontSize: 17 }}>{done.number} · {t('fx.doneText')}</p>
        <div className="fx-topay" style={{ width: '100%' }}>
          <span>{done.method === 'card' ? t('fx.doneCard') : t('fx.doneCash')}</span>
          <strong>{fmtMoney(done.b.total)}</strong>
        </div>
        <div style={{ width: '100%', textAlign: 'left' }}><PriceRows b={done.b} /></div>
      </div>
      <footer className="fx-foot"><Button variant="dark" className="fx-go" block onClick={onClose}>{t('common.close')}</Button></footer>
    </motion.div>
  )
}

/** desktop side card: this week's submitted hours, today highlighted */
function WeekCard() {
  const { t, lang } = useT()
  const { profile } = useAuth()
  const today = todayW()
  const ws = weekStartOf(today)
  const q = useSchedules(ws, ws, profile?.id)
  const row = q.data?.find((s) => s.week_start === ws)
  return (
    <section className="card only-desktop mt-week">
      <div className="spread" style={{ marginBottom: 10 }}>
        <h3 className="section-title" style={{ margin: 0 }}>{t('mt.myWeek')}</h3>
        <Link to="/grafik" className="link-more">{t('mt.editSchedule')}<ChevronRight size={16} /></Link>
      </div>
      {q.isLoading ? <SkRows n={3} h={28} /> : !row ? <p className="muted small">{t('mt.noWeek')}</p> : (
        <ul className="mt-week-list">
          {DAY_KEYS.map((k, i) => {
            const d = addDays(ws, i)
            const iv = row.days?.[k] ?? []
            return (
              <li key={k} className={`${d === today ? 'on' : ''}${d < today ? ' past' : ''}`}>
                <span className="mt-week-day">{t(`dayShort.${k}`)} <span className="muted">{fmtDay(d, lang, { day: 'numeric' })}</span></span>
                <span className="mt-week-iv">
                  {iv.length ? iv.map((x, j) => <span key={j} className="sg-iv">{x.from}–{x.to}</span>) : <span className="sg-off">{t('sc.dayOff')}</span>}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** desktop side card: where the master stands with the company */
function MoneyCard() {
  const { t } = useT()
  const { profile } = useAuth()
  const bal = useBalances()
  const me = bal.data?.find((b) => b.master_id === profile?.id)
  const v = me?.balance ?? 0
  return (
    <section className="card only-desktop">
      <div className="spread" style={{ marginBottom: 10 }}>
        <h3 className="section-title" style={{ margin: 0 }}>{t('mt.money')}</h3>
        <Link to="/zarobki" className="link-more">{t('mt.moneyMore')}<ChevronRight size={16} /></Link>
      </div>
      {bal.isLoading ? <SkRows n={2} h={28} /> : (
        <div className="mt-money">
          <div><div className="xs muted">{t('ea.cashOnHand')}</div><div className="mt-money-v">{fmtMoney(me?.cash_on_hand ?? 0, { decimals: 0 })}</div></div>
          <div>
            <div className="xs muted">{Math.abs(v) < 0.005 ? t('ea.even') : v < 0 ? t('ea.toHand') : t('ea.toReceive')}</div>
            <div className="mt-money-v" style={{ color: v < -0.004 ? 'var(--warn)' : v > 0.004 ? 'var(--ok)' : undefined }}>{fmtMoney(Math.abs(v), { decimals: 0 })}</div>
          </div>
        </div>
      )}
    </section>
  )
}
