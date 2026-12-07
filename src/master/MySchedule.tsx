import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtDateTime, fmtDay } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { useSchedules } from '../lib/queries'
import { addDays, todayW, weekStartOf } from '../lib/time'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Field'
import { PillTabs, StripeLoader } from '../ui/misc'
import { ScheduleEditor, emptyWeek, invalidDays, isEmptyWeek, normalizeWeek } from '../ui/ScheduleEditor'
import { useConfirm } from '../ui/Confirm'
import { useToast } from '../ui/Toast'
import type { WeekDays } from '../lib/types'

/** schedule form used by the master (grafik tab, onboarding, Wednesday gate) */
export function MasterScheduleForm({ weekStart, onSaved, submitLabel }: { weekStart: string; onSaved?: () => void; submitLabel?: string }) {
  const { t } = useT()
  const { profile } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const sched = useSchedules(addDays(weekStart, -7), weekStart, profile?.id)
  const row = sched.data?.find((s) => s.week_start === weekStart)
  const prev = sched.data?.find((s) => s.week_start === addDays(weekStart, -7))
  const [w, setW] = useState<WeekDays>(emptyWeek())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [loadedFor, setLoadedFor] = useState('')
  useEffect(() => {
    if (sched.isLoading || loadedFor === weekStart) return
    setW(normalizeWeek(row?.days)); setNote(row?.note ?? ''); setLoadedFor(weekStart)
  }, [sched.isLoading, row, weekStart, loadedFor])

  const submit = async () => {
    if (invalidDays(w).length) { toast.err(t('sc.invalid')); return }
    if (isEmptyWeek(w) && !(await confirm({ title: t('sc.allOffConfirm'), text: t('sc.empty'), confirm: t('sc.submit') }))) return
    setBusy(true)
    const { error } = await supabase.rpc('submit_schedule', { p_week: weekStart, p_days: w, p_note: note.trim() || null })
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['schedules'] })
    qc.invalidateQueries({ queryKey: ['masterState'] })
    toast.ok(t('sc.submitted'))
    onSaved?.()
  }
  if (sched.isLoading) return <StripeLoader />
  return (
    <div className="col gap-16">
      <ScheduleEditor value={w} onChange={setW} weekStart={weekStart} lastWeek={prev ? prev.days : null} big />
      <Textarea label={t('sc.note')} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      <Button variant="primary" size="xl" block loading={busy} onClick={submit}>{submitLabel ?? t('sc.submit')}</Button>
    </div>
  )
}

export function MySchedule() {
  const { t, lang } = useT()
  const { profile } = useAuth()
  const cur = weekStartOf(todayW())
  const [ws, setWs] = useState(addDays(cur, 7))
  const sched = useSchedules(cur, addDays(cur, 7), profile?.id)
  const row = sched.data?.find((s) => s.week_start === ws)
  return (
    <>
      <h1 style={{ fontSize: 30 }}>{t('nav.schedule')}</h1>
      <PillTabs value={ws} onChange={setWs} items={[{ id: cur, label: t('common.thisWeek') }, { id: addDays(cur, 7), label: t('common.nextWeek') }]} />
      <p className="muted small">{fmtDay(ws, lang, { day: 'numeric', month: 'long' })} – {fmtDay(addDays(ws, 6), lang, { day: 'numeric', month: 'long' })} · {row ? t('sc.submittedAt', { date: fmtDateTime(row.submitted_at, lang) }) : t('sc.notFilled')}</p>
      <section className="card"><MasterScheduleForm key={ws} weekStart={ws} /></section>
    </>
  )
}
