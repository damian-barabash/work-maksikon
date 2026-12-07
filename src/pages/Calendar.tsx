import { useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useRef, useState, type PointerEvent as RPE } from 'react'
import { useSearchParams } from 'react-router'
import { useT } from '../lib/i18n'
import { fmtDay } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { usePeople, useScheduledTickets, useSchedules } from '../lib/queries'
import { addDays, hm, todayW, toMin, wDate, wMinutes, warsawToIso, weekStartOf } from '../lib/time'
import { dayIntervals, insideIntervals } from '../lib/ticket'
import { useIsMobile, useNow } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Avatar, Empty, ErrorBox, PillTabs, SkRows } from '../ui/misc'
import { useToast } from '../ui/Toast'
import { TicketDrawer } from './TicketDetail'
import { DAY_KEYS, type MasterFull, type Ticket } from '../lib/types'

const H0 = 7, H1 = 21 // visible hours
const SPAN = (H1 - H0) * 60
const pct = (min: number) => `${((Math.max(H0 * 60, Math.min(H1 * 60, min)) - H0 * 60) / SPAN) * 100}%`
type View = 'day' | 'week'

export default function Calendar() {
  const { t, lang } = useT()
  const mobile = useIsMobile()
  const [sp, setSp] = useSearchParams()
  const today = todayW()
  const view = (sp.get('v') ?? 'day') as View
  const date = sp.get('d') ?? today
  const ws = weekStartOf(date)
  const [from, to] = view === 'day' ? [date, date] : [ws, addDays(ws, 6)]
  const people = usePeople()
  const tickets = useScheduledTickets(from, to)
  const sched = useSchedules(weekStartOf(from), weekStartOf(to))
  const [open, setOpen] = useState<string | undefined>()
  const set = (o: Record<string, string>) => setSp({ v: view, d: date, ...o }, { replace: true })
  const step = (n: number) => set({ d: addDays(date, view === 'day' ? n : 7 * n) })
  const masters = (people.data?.masters ?? []).filter((m) => m.profile.is_active && m.verified_at)
  const unassigned = (tickets.data ?? []).filter((x) => !x.master_id)

  const title = view === 'day'
    ? fmtDay(date, lang, { weekday: 'long', day: 'numeric', month: 'long' })
    : `${fmtDay(ws, lang, { day: 'numeric', month: 'short' })} – ${fmtDay(addDays(ws, 6), lang, { day: 'numeric', month: 'short', year: 'numeric' })}`

  return (
    <>
      {!mobile && <div className="page-head"><div><h1>{t('cal.title')}</h1><p className="sub">{t('cal.sub')}</p></div></div>}
      <div className="spread" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div className="row gap-4">
          <button className="icon-btn" aria-label={t('common.prev')} onClick={() => step(-1)}><ChevronLeft /></button>
          <span className="strong cal-title">{title}</span>
          <button className="icon-btn" aria-label={t('common.next')} onClick={() => step(1)}><ChevronRight /></button>
          {date !== today && <Button size="sm" variant="soft" onClick={() => set({ d: today })}>{t('common.today')}</Button>}
        </div>
        <div className="row-wrap">
          <input type="date" className="input sm" style={{ width: 160 }} value={date} onChange={(e) => e.target.value && set({ d: e.target.value })} aria-label={t('common.date')} />
          <PillTabs value={view} onChange={(v) => set({ v })} items={[{ id: 'day', label: t('common.day') }, { id: 'week', label: t('common.week') }]} />
        </div>
      </div>
      {people.isError || tickets.isError ? <ErrorBox error={people.error ?? tickets.error} onRetry={() => { people.refetch(); tickets.refetch() }} />
        : people.isLoading || tickets.isLoading ? <div className="card"><SkRows n={5} h={56} /></div>
        : masters.length === 0 ? <div className="card"><Empty title={t('cal.noMasters')} /></div>
        : view === 'day'
          ? <DayView date={date} masters={masters} tickets={tickets.data ?? []} unassigned={unassigned} schedules={sched.data} onOpen={setOpen} range={[from, to]} />
          : <WeekView ws={ws} masters={masters} tickets={tickets.data ?? []} unassigned={unassigned} schedules={sched.data} onOpen={setOpen} onDay={(d) => set({ v: 'day', d })} />}
      <TicketDrawer id={open} onClose={() => setOpen(undefined)} />
    </>
  )
}

type VP = { masters: MasterFull[]; tickets: Ticket[]; unassigned: Ticket[]; schedules: Parameters<typeof dayIntervals>[0]; onOpen: (id: string) => void }

function DayView({ date, masters, tickets, unassigned, schedules, onOpen, range }: VP & { date: string; range: [string, string] }) {
  const { t } = useT()
  const now = useNow(60_000)
  const nowMin = wDate(new Date(now)) === date ? wMinutes(new Date(now)) : null
  const hours = Array.from({ length: H1 - H0 + 1 }, (_, i) => H0 + i)
  const rows: { id: string; m?: MasterFull; list: Ticket[] }[] = [
    ...masters.map((m) => ({ id: m.id, m, list: tickets.filter((x) => x.master_id === m.id) })),
    ...(unassigned.length ? [{ id: '_', list: unassigned }] : []),
  ]
  return (
    <div className="card cal-card">
      <p className="xs muted" style={{ margin: '0 4px 8px' }}>{t('cal.dragHint')} <span className="cal-legend"><i />{t('cal.available')}</span></p>
      <div className="cal-day">
        <div className="cal-row cal-hours">
          <div className="cal-name" />
          <div className="cal-track">{hours.map((h) => <span key={h} style={{ left: pct(h * 60) }}>{String(h).padStart(2, '0')}</span>)}</div>
        </div>
        {rows.map((r) => {
          const iv = r.m ? dayIntervals(schedules, r.m.id, date) : []
          const lanes = layoutLanes(r.list)
          return (
            <div key={r.id} className="cal-row" style={lanes.n > 1 ? { minHeight: 64 + (lanes.n - 1) * 34 } : undefined}>
              <div className="cal-name">
                {r.m ? <><Avatar size="sm" name={r.m.profile.full_name} url={r.m.profile.avatar_url} /><span className="ellipsis strong">{r.m.profile.full_name}</span></> : <span className="muted strong">{t('cal.unassignedRow')}</span>}
                {r.m && iv === null && <span className="tag warn xs" title={t('sc.notFilled')}>!</span>}
              </div>
              <div className="cal-track">
                {hours.map((h) => <span key={h} className="cal-grid" style={{ left: pct(h * 60) }} />)}
                {(iv ?? []).map((i, n) => <span key={n} className="cal-avail" style={{ left: pct(toMin(i.from)), width: `calc(${pct(toMin(i.to))} - ${pct(toMin(i.from))})` }} title={`${i.from}–${i.to}`} />)}
                {nowMin !== null && <span className="cal-now" style={{ left: pct(nowMin) }} />}
                {r.list.map((x) => <Block key={x.id} x={x} date={date} range={range} intervals={iv} onOpen={onOpen} lane={lanes.of.get(x.id) ?? 0} lanesN={lanes.n} />)}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Block({ x, date, range, intervals, onOpen, lane, lanesN }: { x: Ticket; date: string; range: [string, string]; intervals: ReturnType<typeof dayIntervals>; onOpen: (id: string) => void; lane: number; lanesN: number }) {
  const { t } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const start = wMinutes(x.scheduled_at!)
  const ref = useRef<HTMLButtonElement>(null)
  const drag = useRef<{ x0: number; ppm: number; moved: boolean } | null>(null)
  const [dx, setDx] = useState(0)
  const movable = !['done', 'in_progress', 'cancelled'].includes(x.status)
  const snap = (px: number) => Math.round(px / (drag.current?.ppm ?? 1) / 15) * 15

  const down = (e: RPE) => {
    if (!movable || e.button !== 0) return
    const track = ref.current?.parentElement
    if (!track) return
    drag.current = { x0: e.clientX, ppm: track.clientWidth / SPAN, moved: false }
    ref.current!.setPointerCapture(e.pointerId)
  }
  const move = (e: RPE) => {
    if (!drag.current) return
    const d = e.clientX - drag.current.x0
    if (Math.abs(d) > 4) drag.current.moved = true
    if (drag.current.moved) setDx(d)
  }
  const up = async () => {
    const d = drag.current
    drag.current = null
    if (!d) return
    if (!d.moved) { onOpen(x.id); return }
    const delta = snap(dx)
    setDx(0)
    if (!delta) return
    const nm = Math.max(H0 * 60, Math.min(H1 * 60 - 15, start + delta))
    const iso = warsawToIso(date, hm(nm))
    const key = ['scheduled', range[0], range[1]]
    const snapData = qc.getQueryData<Ticket[]>(key)
    qc.setQueryData<Ticket[]>(key, (l) => l?.map((y) => (y.id === x.id ? { ...y, scheduled_at: iso } : y)))
    const { error } = await supabase.from('tickets').update({ scheduled_at: iso }).eq('id', x.id)
    if (error) { qc.setQueryData(key, snapData); toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['tickets'] })
    qc.invalidateQueries({ queryKey: ['ticket', x.id] })
    const outside = intervals && x.master_id ? !insideIntervals(intervals, nm, x.duration_min) : false
    toast.push({ kind: outside ? 'info' : 'ok', title: t('cal.moved', { time: hm(nm) }), sub: outside ? t('td.outside') : undefined })
  }
  const shown = dx && drag.current ? hm(Math.max(H0 * 60, start + snap(dx))) : wMinutesLabel(x)
  return (
    <button ref={ref} type="button" className={`cal-block st-${x.status}${dx ? ' dragging' : ''}${movable ? ' movable' : ''}`}
      style={{ left: pct(start), width: `calc(${pct(start + x.duration_min)} - ${pct(start)})`, ...(lanesN > 1 ? { top: `calc(7px + ${lane} * (100% - 14px) / ${lanesN})`, bottom: 'auto', height: `calc((100% - 14px) / ${lanesN} - 3px)` } : {}), transform: dx ? `translateX(${dx}px)` : undefined, ['--c' as string]: `var(--st-${x.status})` }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setDx(0) }}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(x.id) } }}
      title={`${x.number} · ${x.description}`}>
      <span className="cb-time">{shown}</span>
      <span className="cb-num">{x.number}</span>
      <span className="cb-desc">{x.description}</span>
    </button>
  )
}
const wMinutesLabel = (x: Ticket) => hm(wMinutes(x.scheduled_at!))

/** overlapping visits go to separate lanes */
function layoutLanes(list: Ticket[]) {
  const ends: number[] = []
  const of = new Map<string, number>()
  for (const x of [...list].sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!))) {
    const st = wMinutes(x.scheduled_at!)
    let l = ends.findIndex((e) => e <= st)
    if (l < 0) { l = ends.length; ends.push(0) }
    ends[l] = st + x.duration_min
    of.set(x.id, l)
  }
  return { of, n: Math.max(1, ends.length) }
}

function WeekView({ ws, masters, tickets, unassigned, schedules, onOpen, onDay }: VP & { ws: string; onDay: (d: string) => void }) {
  const { t } = useT()
  const today = todayW()
  const days = DAY_KEYS.map((_, i) => addDays(ws, i))
  const rows = useMemo(() => [
    ...masters.map((m) => ({ id: m.id, m, list: tickets.filter((x) => x.master_id === m.id) })),
    ...(unassigned.length ? [{ id: '_', m: undefined, list: unassigned }] : []),
  ], [masters, tickets, unassigned])
  return (
    <div className="card sg-card">
      <div className="sg cal-week">
        <div className="sg-row sg-head">
          <div className="sg-name">{t('common.master')}</div>
          {days.map((d, i) => (
            <button key={d} className={`sg-cell cal-dayhead${d === today ? ' today' : ''}`} onClick={() => onDay(d)}>
              <span className="strong">{t(`dayShort.${DAY_KEYS[i]}`)}</span> <span className="xs muted">{d.slice(8)}.{d.slice(5, 7)}</span>
            </button>
          ))}
          <div className="sg-sum">Σ</div>
        </div>
        {rows.map((r) => (
          <div key={r.id} className="sg-row">
            <div className="sg-name">
              {r.m ? <><Avatar size="sm" name={r.m.profile.full_name} url={r.m.profile.avatar_url} /><span className="strong ellipsis">{r.m.profile.full_name}</span></> : <span className="muted strong">{t('cal.unassignedRow')}</span>}
            </div>
            {days.map((d) => {
              const iv = r.m ? dayIntervals(schedules, r.m.id, d) : []
              const vs = r.list.filter((x) => wDate(x.scheduled_at!) === d).sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!))
              return (
                <div key={d} className={`sg-cell cw-cell${d === today ? ' today' : ''}${r.m && iv && iv.length ? ' avail' : ''}`}>
                  {r.m && iv && iv.length > 0 && <span className="cw-iv">{iv.map((i) => `${i.from}–${i.to}`).join(', ')}</span>}
                  {r.m && iv === null && <span className="cw-iv muted">—</span>}
                  {vs.map((x) => (
                    <button key={x.id} className={`cw-visit st-${x.status}`} style={{ ['--c' as string]: `var(--st-${x.status})` }} onClick={() => onOpen(x.id)} title={x.description}>
                      <span className="strong">{hm(wMinutes(x.scheduled_at!))}</span> {x.number}
                    </button>
                  ))}
                </div>
              )
            })}
            <div className="sg-sum">{r.list.length || ''}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
