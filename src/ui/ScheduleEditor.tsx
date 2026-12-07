import { AnimatePresence, motion } from 'motion/react'
import { Copy, Plus, Trash2 } from 'lucide-react'
import { useT } from '../lib/i18n'
import { fmtDay } from '../lib/format'
import { addDays, hm, toMin } from '../lib/time'
import { DAY_KEYS, type DayKey, type Interval, type WeekDays } from '../lib/types'

export const emptyWeek = (): WeekDays => ({ mon: [], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] })
const TIMES = Array.from({ length: (23 - 6) * 2 + 1 }, (_, i) => hm(6 * 60 + i * 30)) // 06:00 … 23:00

export function normalizeWeek(d: Partial<WeekDays> | null | undefined): WeekDays {
  const w = emptyWeek()
  for (const k of DAY_KEYS) w[k] = (d?.[k] ?? []).filter((i) => i && i.from && i.to).map((i) => ({ from: i.from.slice(0, 5), to: i.to.slice(0, 5) }))
  return w
}

/** returns day keys with invalid intervals (from ≥ to or overlap) */
export function invalidDays(w: WeekDays): DayKey[] {
  return DAY_KEYS.filter((k) => {
    const iv = [...w[k]].sort((a, b) => toMin(a.from) - toMin(b.from))
    return iv.some((i, n) => toMin(i.from) >= toMin(i.to) || (n > 0 && toMin(i.from) < toMin(iv[n - 1].to)))
  })
}
export const weekHours = (w: WeekDays) => DAY_KEYS.reduce((s, k) => s + w[k].reduce((a, i) => a + Math.max(0, toMin(i.to) - toMin(i.from)), 0), 0) / 60
export const isEmptyWeek = (w: WeekDays) => DAY_KEYS.every((k) => w[k].length === 0)

export function ScheduleEditor({ value, onChange, weekStart, lastWeek, big }: { value: WeekDays; onChange: (w: WeekDays) => void; weekStart: string; lastWeek?: WeekDays | null; big?: boolean }) {
  const { t, lang } = useT()
  const bad = new Set(invalidDays(value))
  const setDay = (k: DayKey, iv: Interval[]) => onChange({ ...value, [k]: iv })
  const preset = (days: DayKey[], from: string, to: string, keep = false) => {
    const w = keep ? { ...value } : emptyWeek()
    for (const k of days) w[k] = [{ from, to }]
    onChange(w)
  }
  const wk: DayKey[] = ['mon', 'tue', 'wed', 'thu', 'fri']
  return (
    <div className={`sched${big ? ' big' : ''}`}>
      <div className="sched-presets">
        <span className="xs muted strong">{t('sc.presets')}:</span>
        <button type="button" className="chip" onClick={() => preset(wk, '08:00', '16:00')}>{t('sc.preset.full')}</button>
        <button type="button" className="chip" onClick={() => preset(wk, '08:00', '20:00')}>{t('sc.preset.long')}</button>
        <button type="button" className="chip" onClick={() => preset(['sat'], '09:00', '14:00', true)}>{t('sc.preset.sat')}</button>
        {lastWeek !== undefined && (
          <button type="button" className="chip" disabled={!lastWeek} style={!lastWeek ? { opacity: 0.5 } : undefined} onClick={() => lastWeek && onChange(normalizeWeek(lastWeek))} title={!lastWeek ? t('sc.noLast') : undefined}>
            <Copy />{t('sc.copyLast')}
          </button>
        )}
        <button type="button" className="chip" onClick={() => onChange(emptyWeek())}>{t('sc.preset.clear')}</button>
      </div>
      <div className="sched-days">
        {DAY_KEYS.map((k, i) => {
          const iv = value[k]
          const off = iv.length === 0
          const date = addDays(weekStart, i)
          return (
            <motion.div key={k} layout className={`sched-day${off ? ' off' : ''}${bad.has(k) ? ' bad' : ''}`}>
              <div className="sd-head">
                <div className="sd-name">
                  <span className="strong">{t(`day.${k}`)}</span>
                  <span className="xs muted">{fmtDay(date, lang, { day: 'numeric', month: 'short' })}</span>
                </div>
                <button type="button" role="switch" aria-checked={!off} className="switch" onClick={() => setDay(k, off ? [{ from: '08:00', to: '16:00' }] : [])} aria-label={`${t(`day.${k}`)}: ${off ? t('sc.dayOff') : ''}`}>
                  <span className="track"><motion.span layout className="knob" transition={{ type: 'spring', stiffness: 700, damping: 35 }} /></span>
                  <span className="lbl small" style={{ minWidth: 54 }}>{off ? t('sc.dayOff') : ''}</span>
                </button>
              </div>
              <AnimatePresence initial={false}>
                {iv.map((x, n) => (
                  <motion.div key={n} className="sd-iv" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
                    <select className="select sm" aria-label={t('sc.from')} value={x.from} onChange={(e) => setDay(k, iv.map((y, m) => (m === n ? { ...y, from: e.target.value } : y)))}>
                      {TIMES.map((tm) => <option key={tm} value={tm}>{tm}</option>)}
                    </select>
                    <span className="muted">–</span>
                    <select className="select sm" aria-label={t('sc.to')} value={x.to} onChange={(e) => setDay(k, iv.map((y, m) => (m === n ? { ...y, to: e.target.value } : y)))}>
                      {TIMES.map((tm) => <option key={tm} value={tm}>{tm}</option>)}
                    </select>
                    <button type="button" className="icon-btn plain sm" aria-label={t('sc.removeInterval')} onClick={() => setDay(k, iv.filter((_, m) => m !== n))}><Trash2 size={16} /></button>
                  </motion.div>
                ))}
              </AnimatePresence>
              {!off && iv.length < 3 && (
                <button type="button" className="btn btn-ghost btn-sm sd-add" onClick={() => {
                  const last = iv[iv.length - 1]
                  const from = last ? hm(Math.min(toMin(last.to) + 60, 21 * 60)) : '08:00'
                  setDay(k, [...iv, { from, to: hm(Math.min(toMin(from) + 4 * 60, 23 * 60)) }])
                }}><Plus size={15} />{t('sc.addInterval')}</button>
              )}
              {i === 0 && !off && (
                <button type="button" className="btn btn-ghost btn-sm sd-add" onClick={() => onChange({ ...value, tue: iv, wed: iv, thu: iv, fri: iv })}><Copy size={14} />{t('sc.applyAll')}</button>
              )}
            </motion.div>
          )
        })}
      </div>
      <div className="xs muted mt-8">{t('sc.hoursTotal', { h: Math.round(weekHours(value) * 10) / 10 })}</div>
    </div>
  )
}
