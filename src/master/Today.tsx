import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { ChevronUp } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router'
import { useT } from '../lib/i18n'
import { fmtDay, fmtMoney } from '../lib/format'
import { useGeo, useMyTickets } from '../lib/queries'
import { fullAddress } from '../lib/ticket'
import { addDays, todayW, wDate, wTime } from '../lib/time'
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
      <div>
        <h1>{t('nav.today')}</h1>
        <p className="muted">{fmtDay(today, lang, { weekday: 'long', day: 'numeric', month: 'long' })} · {t('mt.jobsToday', { n: todays.length })}</p>
      </div>
      {!limited && notifyPermission() === 'default' && <NotifyToggle master />}
      {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <SkRows n={3} h={120} /> : !hero ? (
        <div className="card"><Empty title={t('mt.noJobsToday')} text={t('mt.noJobsTodayHint')} /></div>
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
          {!limited && upcoming.length > 0 && (
            <section className="card">
              <h3 className="section-title">{t('mt.upcoming')}</h3>
              {upcoming.map((x) => <JobRow key={x.id} x={x} />)}
            </section>
          )}
        </>
      )}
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
