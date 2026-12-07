import { AnimatePresence } from 'motion/react'
import { useMemo, useState } from 'react'
import { useT } from '../lib/i18n'
import { useMyTickets } from '../lib/queries'
import { todayW, wDate } from '../lib/time'
import { Empty, ErrorBox, PillTabs, SkRows } from '../ui/misc'
import { JobRow } from './jobs'

export function MyJobs() {
  const { t } = useT()
  const q = useMyTickets()
  const [tab, setTab] = useState<'up' | 'hist'>('up')
  const { up, hist } = useMemo(() => {
    const all = q.data ?? []
    const up = all.filter((x) => !['done', 'cancelled'].includes(x.status)).sort((a, b) => (a.scheduled_at ?? 'z').localeCompare(b.scheduled_at ?? 'z'))
    const hist = all.filter((x) => ['done', 'cancelled'].includes(x.status)).sort((a, b) => (b.done_at ?? b.updated_at).localeCompare(a.done_at ?? a.updated_at))
    return { up, hist }
  }, [q.data])
  const list = tab === 'up' ? up : hist
  const groups = useMemo(() => {
    const m = new Map<string, typeof list>()
    for (const x of list) { const k = x.scheduled_at ? wDate(x.scheduled_at) : '—'; m.set(k, [...(m.get(k) ?? []), x]) }
    return [...m.entries()]
  }, [list])
  const { lang } = useT()
  return (
    <>
      <h1 style={{ fontSize: 30 }}>{t('nav.myJobs')}</h1>
      <PillTabs value={tab} onChange={setTab} items={[{ id: 'up', label: t('mt.upcomingTab'), count: up.length }, { id: 'hist', label: t('mt.historyTab') }]} />
      {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <SkRows n={5} h={76} /> : list.length === 0 ? (
        <div className="card"><Empty title={tab === 'up' ? t('mt.noUpcoming') : t('mt.noHistory')} text={tab === 'hist' ? t('mt.noHistoryHint') : t('mt.noJobsTodayHint')} /></div>
      ) : groups.map(([day, xs]) => (
        <section key={day} className="card" style={{ padding: '6px 14px' }}>
          <h3 className="section-title" style={{ marginTop: 12 }}>{day === '—' ? '—' : day === todayW() ? t('common.today') : new Intl.DateTimeFormat(lang === 'pl' ? 'pl-PL' : lang === 'ru' ? 'ru-RU' : 'en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(day + 'T12:00:00Z'))}</h3>
          <AnimatePresence initial={false}>{xs.map((x) => <JobRow key={x.id} x={x} />)}</AnimatePresence>
        </section>
      ))}
    </>
  )
}
