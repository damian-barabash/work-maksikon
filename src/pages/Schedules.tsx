import { motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronLeft, ChevronRight, Pencil } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useT } from '../lib/i18n'
import { fmtDateTime, fmtDay } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { usePeople, useSchedules } from '../lib/queries'
import { addDays, todayW, weekStartOf } from '../lib/time'
import { useIsMobile } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Field'
import { Avatar, Empty, ErrorBox, SkRows } from '../ui/misc'
import { Sheet } from '../ui/Sheet'
import { ScheduleEditor, emptyWeek, invalidDays, normalizeWeek, weekHours } from '../ui/ScheduleEditor'
import { useToast } from '../ui/Toast'
import { DAY_KEYS, type MasterFull, type Schedule, type WeekDays } from '../lib/types'

export default function Schedules() {
  const { t, lang } = useT()
  const mobile = useIsMobile()
  const today = todayW()
  const cur = weekStartOf(today)
  const [ws, setWs] = useState(addDays(cur, 7))
  const people = usePeople()
  const sched = useSchedules(addDays(ws, -7), ws)
  const nextSched = useSchedules(addDays(cur, 7))
  const [edit, setEdit] = useState<MasterFull | null>(null)
  const masters = (people.data?.masters ?? []).filter((m) => m.profile.is_active)
  const byMaster = useMemo(() => new Map((sched.data ?? []).filter((s) => s.week_start === ws).map((s) => [s.master_id, s])), [sched.data, ws])
  const missingNext = masters.filter((m) => m.verified_at && !(nextSched.data ?? []).some((s) => s.master_id === m.id))

  return (
    <>
      {!mobile && <div className="page-head"><div><h1>{t('sc.title')}</h1><p className="sub">{t('sc.sub')}</p></div></div>}
      {!nextSched.isLoading && (
        missingNext.length > 0 ? (
          <div className="alert warn" style={{ alignItems: 'flex-start' }}>
            <AlertTriangle />
            <div className="col gap-6">
              <span className="strong">{t('sc.missing')} ({fmtDay(addDays(cur, 7), lang, { day: 'numeric', month: 'short' })} – {fmtDay(addDays(cur, 13), lang, { day: 'numeric', month: 'short' })})</span>
              <div className="row-wrap">{missingNext.map((m) => <button key={m.id} className="tag" onClick={() => { setWs(addDays(cur, 7)); setEdit(m) }}>{m.profile.full_name}</button>)}</div>
            </div>
          </div>
        ) : masters.length > 0 && <div className="alert ok">{t('sc.missingNone')}</div>
      )}
      <div className="spread" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div className="row gap-4">
          <button className="icon-btn" aria-label={t('common.prev')} onClick={() => setWs(addDays(ws, -7))}><ChevronLeft /></button>
          <span className="strong" style={{ minWidth: 150, textAlign: 'center' }}>{fmtDay(ws, lang, { day: 'numeric', month: 'short' })} – {fmtDay(addDays(ws, 6), lang, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
          <button className="icon-btn" aria-label={t('common.next')} onClick={() => setWs(addDays(ws, 7))}><ChevronRight /></button>
        </div>
        <div className="row-wrap">
          {ws !== cur && <Button size="sm" variant="soft" onClick={() => setWs(cur)}>{t('common.thisWeek')}</Button>}
          {ws !== addDays(cur, 7) && <Button size="sm" variant="soft" onClick={() => setWs(addDays(cur, 7))}>{t('common.nextWeek')}</Button>}
        </div>
      </div>
      {people.isError ? <ErrorBox error={people.error} onRetry={() => people.refetch()} /> : people.isLoading || sched.isLoading ? <div className="card"><SkRows n={5} /></div> : masters.length === 0 ? (
        <div className="card"><Empty title={t('cal.noMasters')} /></div>
      ) : (
        <div className="card sg-card">
          <div className="sg" role="table">
            <div className="sg-row sg-head" role="row">
              <div className="sg-name" role="columnheader">{t('common.master')}</div>
              {DAY_KEYS.map((k, i) => {
                const d = addDays(ws, i)
                return <div key={k} role="columnheader" className={`sg-cell${d === today ? ' today' : ''}`}><span className="strong">{t(`dayShort.${k}`)}</span> <span className="xs muted">{d.slice(8)}.{d.slice(5, 7)}</span></div>
              })}
              <div className="sg-sum" role="columnheader">Σ</div>
            </div>
            {masters.map((m, n) => {
              const s = byMaster.get(m.id)
              const w = s ? normalizeWeek(s.days) : null
              return (
                <motion.div key={m.id} role="row" className={`sg-row${!s ? ' missing' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: n * 0.02 }}>
                  <div className="sg-name">
                    <Avatar size="sm" name={m.profile.full_name} url={m.profile.avatar_url} />
                    <div style={{ minWidth: 0 }}>
                      <Link to={`/fachowcy/${m.id}?tab=schedule`} className="strong ellipsis" style={{ display: 'block', color: 'var(--text)' }}>{m.profile.full_name}</Link>
                      <span className="xs muted">{s ? fmtDateTime(s.submitted_at, lang) : t('sc.notFilled')}</span>
                    </div>
                    <button className="icon-btn plain sm" aria-label={t('sc.editFor', { name: m.profile.full_name })} onClick={() => setEdit(m)}><Pencil size={16} /></button>
                  </div>
                  {DAY_KEYS.map((k, i) => (
                    <div key={k} role="cell" className={`sg-cell${addDays(ws, i) === today ? ' today' : ''}`}>
                      {!w ? <span className="sg-none">—</span> : w[k].length === 0 ? <span className="sg-off">{t('sc.dayOff')}</span> : w[k].map((iv, j) => <span key={j} className="sg-iv">{iv.from}–{iv.to}</span>)}
                    </div>
                  ))}
                  <div className="sg-sum" role="cell">{w ? `${Math.round(weekHours(w))} h` : ''}</div>
                </motion.div>
              )
            })}
          </div>
        </div>
      )}
      <EditSheet m={edit} ws={ws} all={sched.data ?? []} onClose={() => setEdit(null)} />
    </>
  )
}

function EditSheet({ m, ws, all, onClose }: { m: MasterFull | null; ws: string; all: Schedule[]; onClose: () => void }) {
  const { t, lang } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const row = m ? all.find((s) => s.master_id === m.id && s.week_start === ws) : undefined
  const prev = m ? all.find((s) => s.master_id === m.id && s.week_start === addDays(ws, -7)) : undefined
  const [w, setW] = useState<WeekDays>(emptyWeek())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (m) { setW(normalizeWeek(row?.days)); setNote(row?.note ?? '') } }, [m?.id, ws]) // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!m) return
    if (invalidDays(w).length) { toast.err(t('sc.invalid')); return }
    setBusy(true)
    const { error } = await supabase.from('schedules').upsert({ master_id: m.id, week_start: ws, days: w, note: note.trim() || null }, { onConflict: 'master_id,week_start' })
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['schedules'] })
    toast.ok(t('sc.submitted'))
    onClose()
  }
  return (
    <Sheet open={!!m} onClose={onClose} variant="drawer" wide title={m ? t('sc.editFor', { name: m.profile.full_name }) : ''}
      footer={<><Button variant="soft" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} onClick={save}>{t('common.save')}</Button></>}>
      {m && (
        <div className="col gap-16">
          <p className="small muted">{fmtDay(ws, lang, { day: 'numeric', month: 'long' })} – {fmtDay(addDays(ws, 6), lang, { day: 'numeric', month: 'long' })}</p>
          <div className="alert info small">{t('sc.staffEditNote')}</div>
          <ScheduleEditor value={w} onChange={setW} weekStart={ws} lastWeek={prev ? prev.days : null} />
          <Textarea label={t('sc.note')} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        </div>
      )}
    </Sheet>
  )
}
