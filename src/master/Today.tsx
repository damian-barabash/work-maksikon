import { AnimatePresence } from 'motion/react'
import { useMemo } from 'react'
import { useT } from '../lib/i18n'
import { fmtDay } from '../lib/format'
import { useMyTickets } from '../lib/queries'
import { addDays, todayW, wDate } from '../lib/time'
import { Empty, ErrorBox, SkRows } from '../ui/misc'
import { NotifyToggle } from '../shell/StaffShell'
import { notifyPermission } from '../lib/realtime'
import { JobHero, JobRow } from './jobs'

export function Today({ limited }: { limited?: boolean }) {
  const { t, lang } = useT()
  const q = useMyTickets()
  const today = todayW()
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

  return (
    <>
      <div>
        <h1 style={{ fontSize: 30 }}>{t('nav.today')}</h1>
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
            <section className="card" style={{ padding: '6px 14px' }}>
              <h3 className="section-title" style={{ marginTop: 12 }}>{t('mt.later')}</h3>
              <AnimatePresence initial={false}>{later.map((x) => <JobRow key={x.id} x={x} />)}</AnimatePresence>
            </section>
          )}
          {!limited && upcoming.length > 0 && (
            <section className="card" style={{ padding: '6px 14px' }}>
              <h3 className="section-title" style={{ marginTop: 12 }}>{t('mt.upcoming')}</h3>
              {upcoming.map((x) => <JobRow key={x.id} x={x} />)}
            </section>
          )}
        </>
      )}
    </>
  )
}
