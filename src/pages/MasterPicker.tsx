import { motion } from 'motion/react'
import { AlertTriangle, Check, CircleSlash, Clock, Star } from 'lucide-react'
import { useMemo } from 'react'
import { useT } from '../lib/i18n'
import { usePeople, useSchedules, useScheduledTickets } from '../lib/queries'
import { conflicts, dayIntervals, insideIntervals, visitsOn } from '../lib/ticket'
import { toMin, warsawToIso, weekStartOf, wTime } from '../lib/time'
import { Avatar } from '../ui/misc'
import type { Trade } from '../lib/types'

/** Lists masters for a visit: trade fit, availability that day (schedules) and conflicts with other visits. */
export function MasterPicker({ value, onChange, date, time, duration, trade, ticketId, preferredId }: {
  value: string | null; onChange: (id: string | null) => void; date: string; time: string; duration: number; trade: Trade | null; ticketId: string; preferredId?: string | null
}) {
  const { t } = useT()
  const people = usePeople()
  const ws = date ? weekStartOf(date) : ''
  const sched = useSchedules(ws || '1970-01-05', ws || '1970-01-05')
  const visits = useScheduledTickets(date || '1970-01-01', date || '1970-01-01')

  const rows = useMemo(() => {
    const ms = (people.data?.masters ?? []).filter((m) => m.profile.is_active || m.id === value)
    const startMin = time ? toMin(time) : null
    const iso = date && time ? warsawToIso(date, time) : null
    return ms.map((m) => {
      const fits = !trade || m.trades.length === 0 || m.trades.includes(trade)
      const iv = date ? dayIntervals(sched.data, m.id, date) : null
      const inside = iv && startMin !== null ? insideIntervals(iv, startMin, duration) : null
      const conf = iso ? conflicts(visits.data, m.id, iso, duration, ticketId) : []
      const n = date ? visitsOn(visits.data, m.id, date).filter((x) => x.id !== ticketId).length : 0
      const score = (fits ? 100 : 0) + (m.verified_at ? 50 : 0) + (inside ? 30 : 0) - conf.length * 40 + (m.id === preferredId ? 60 : 0)
      return { m, fits, iv, inside, conf, n, score }
    }).sort((a, b) => b.score - a.score || a.m.profile.full_name.localeCompare(b.m.profile.full_name))
  }, [people.data, sched.data, visits.data, date, time, duration, trade, ticketId, value, preferredId])

  if (!rows.length) return <p className="muted small">{t('cal.noMasters')}</p>

  return (
    <div className="mp-list" role="radiogroup" aria-label={t('td.pickMaster')}>
      {rows.map(({ m, fits, iv, inside, conf, n }) => {
        const on = value === m.id
        const ranges = iv?.map((i) => `${i.from}–${i.to}`).join(', ')
        return (
          <motion.button key={m.id} type="button" role="radio" aria-checked={on} className={`mp-row${on ? ' on' : ''}${!fits ? ' dim' : ''}`}
            onClick={() => onChange(on ? null : m.id)} whileTap={{ scale: 0.98 }} layout="position">
            <Avatar name={m.profile.full_name} url={m.profile.avatar_url} />
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="row gap-6" style={{ flexWrap: 'wrap' }}>
                <span className="strong">{m.profile.full_name}</span>
                {m.id === preferredId && <span className="tag kobalt"><Star />{t('req.preferredShort')}</span>}
                {!m.verified_at && <span className="tag warn">{t('td.notVerified')}</span>}
                {!m.profile.is_active && <span className="tag danger">{t('common.inactive')}</span>}
              </div>
              <div className="mp-meta">
                {m.trades.map((x) => <span key={x} className={trade === x ? 'fit' : ''}>{t(`trade.${x}`)}</span>)}
              </div>
              {date && (
                <div className="mp-meta">
                  {iv === null ? <span className="warn"><CircleSlash size={13} />{t('td.noSchedule')}</span>
                    : iv.length === 0 ? <span className="bad"><CircleSlash size={13} />{t('td.notAvailable')}</span>
                    : <span className={inside === false ? 'warn' : 'good'}><Clock size={13} />{t('td.availableMany', { ranges: ranges! })}{inside === false ? ` · ${t('td.outside')}` : ''}</span>}
                  {n > 0 && <span>{t('td.visitsThatDay', { n })}</span>}
                </div>
              )}
              {conf.map((c) => <div key={c.id} className="mp-meta"><span className="bad"><AlertTriangle size={13} />{t('td.conflict', { number: c.number, time: wTime(c.scheduled_at!) })}</span></div>)}
            </div>
            <span className="mp-check" aria-hidden>{on && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}><Check size={16} /></motion.span>}</span>
          </motion.button>
        )
      })}
    </div>
  )
}
