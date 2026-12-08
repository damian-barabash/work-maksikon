import { AnimatePresence, motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { Flame, KanbanSquare, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { statusKey, useT } from '../lib/i18n'
import { fmtMoney } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { OPEN_STATUSES, listPrice, useGeo, usePeople, useTickets } from '../lib/queries'
import { useLive } from '../lib/realtime'
import { useDebounced, useIsMobile } from '../lib/hooks'
import { districtName } from '../lib/ticket'
import { addDays, todayW, wDate, weekStartOf } from '../lib/time'
import { Avatar, Chip, Empty, ErrorBox, PillTabs, SkRows } from '../ui/misc'
import { LiveStatus } from '../ui/Presence'
import { Select } from '../ui/Field'
import { Sheet } from '../ui/Sheet'
import { Button } from '../ui/Button'
import { useToast } from '../ui/Toast'
import { useNewTicket } from '../shell/StaffShell'
import { TicketDrawer } from './TicketDetail'
import { TicketRowMobile, fmtDateTimeShort } from './Dashboard'
import type { Ticket, TicketStatus } from '../lib/types'

const BOARD: TicketStatus[] = ['new', 'contacted', 'scheduled', 'en_route', 'in_progress', 'done']
type DateF = '' | 'today' | 'tomorrow' | 'week' | 'created7'

export default function Tickets() {
  const { t, lang } = useT()
  const { id } = useParams()
  const nav = useNavigate()
  const [sp, setSp] = useSearchParams()
  const mobile = useIsMobile()
  const openNew = useNewTicket()
  const { fresh } = useLive()
  const q = useTickets()
  const people = usePeople()
  const geo = useGeo()
  const [search, setSearch] = useState(sp.get('q') ?? '')
  const dq = useDebounced(search, 200)
  const [filtersOpen, setFiltersOpen] = useState(false)

  const s = sp.get('s') ?? 'open'
  const m = sp.get('m') ?? ''
  const u = sp.get('u') === '1'
  const d = (sp.get('d') ?? '') as DateF
  const dist = sp.get('dist') ?? ''
  const view = (sp.get('v') ?? 'list') as 'list' | 'board'
  const setParam = (k: string, v: string) => {
    const n = new URLSearchParams(sp)
    if (v) n.set(k, v); else n.delete(k)
    setSp(n, { replace: true })
  }

  const all = q.data ?? []
  const today = todayW()
  const filteredNoStatus = useMemo(() => {
    const needle = dq.trim().toLowerCase()
    const digits = needle.replace(/\D/g, '')
    return all.filter((x) => {
      if (m === 'none' ? x.master_id : m && x.master_id !== m) return false
      if (u && !x.urgent) return false
      if (dist && x.district !== dist) return false
      if (d) {
        const sd = x.scheduled_at ? wDate(x.scheduled_at) : null
        if (d === 'today' && sd !== today) return false
        if (d === 'tomorrow' && sd !== addDays(today, 1)) return false
        if (d === 'week' && (!sd || sd < weekStartOf(today) || sd > addDays(weekStartOf(today), 6))) return false
        if (d === 'created7' && wDate(x.created_at) < addDays(today, -7)) return false
      }
      if (needle) {
        const hay = [x.number, x.client_name, x.address, x.email, x.description, x.district].filter(Boolean).join(' ').toLowerCase()
        const phoneHit = digits.length >= 3 && x.phone.replace(/\D/g, '').includes(digits)
        if (!hay.includes(needle) && !phoneHit) return false
      }
      return true
    })
  }, [all, m, u, dist, d, dq, today])

  const counts = useMemo(() => {
    const c: Record<string, number> = { open: 0, all: filteredNoStatus.length }
    for (const x of filteredNoStatus) {
      c[x.status] = (c[x.status] ?? 0) + 1
      if ((OPEN_STATUSES as readonly string[]).includes(x.status)) c.open++
    }
    return c
  }, [filteredNoStatus])

  const list = useMemo(() => {
    const r = filteredNoStatus.filter((x) => s === 'all' || (s === 'open' ? (OPEN_STATUSES as readonly string[]).includes(x.status) : x.status === s))
    // open view: urgent & new first, then by visit time
    if (s === 'open') r.sort((a, b) => Number(b.urgent) - Number(a.urgent) || rank(a) - rank(b) || (a.scheduled_at ?? a.created_at).localeCompare(b.scheduled_at ?? b.created_at))
    return r
  }, [filteredNoStatus, s])

  const districts = useMemo(() => {
    const used = new Set(all.map((x) => x.district).filter(Boolean) as string[])
    return [...used].map((slug) => ({ slug, name: districtName(slug, geo.data?.districts) })).sort((a, b) => a.name.localeCompare(b.name, 'pl'))
  }, [all, geo.data])

  const activeFilters = [m, u ? '1' : '', d, dist].filter(Boolean).length
  const statusChips: { id: string; label: string }[] = [
    { id: 'open', label: t('tk.open') }, ...BOARD.map((x) => ({ id: x, label: t(statusKey(x)) })), { id: 'cancelled', label: t('status.cancelled') }, { id: 'all', label: t('common.all') },
  ]
  const masterName = (mid: string | null) => (mid ? people.data?.byId.get(mid) : undefined)

  const filterControls = (
    <>
      <Select className="sm" value={m} onChange={(e) => setParam('m', e.target.value)} aria-label={t('common.master')}>
        <option value="">{t('tk.allMasters')}</option>
        <option value="none">{t('common.unassigned')}</option>
        {people.data?.masters.map((x) => <option key={x.id} value={x.id}>{x.profile.full_name}</option>)}
      </Select>
      <Select className="sm" value={d} onChange={(e) => setParam('d', e.target.value)} aria-label={t('common.date')}>
        <option value="">{t('tk.anyDate')}</option>
        <option value="today">{t('tk.dateToday')}</option>
        <option value="tomorrow">{t('tk.dateTomorrow')}</option>
        <option value="week">{t('tk.dateWeek')}</option>
        <option value="created7">{t('tk.dateCreated7')}</option>
      </Select>
      <Select className="sm" value={dist} onChange={(e) => setParam('dist', e.target.value)} aria-label={t('common.district')}>
        <option value="">{t('tk.allDistricts')}</option>
        {districts.map((x) => <option key={x.slug} value={x.slug}>{x.name}</option>)}
      </Select>
      <Chip on={u} onClick={() => setParam('u', u ? '' : '1')}><Flame />{t('tk.urgentOnly')}</Chip>
      {activeFilters > 0 && <button className="btn btn-ghost btn-sm" onClick={() => { const n = new URLSearchParams(); if (s !== 'open') n.set('s', s); if (view !== 'list') n.set('v', view); setSp(n, { replace: true }) }}><X size={16} />{t('common.clear')}</button>}
    </>
  )

  return (
    <>
      {!mobile && (
        <div className="page-head">
          <div><h1>{t('tk.title')}</h1><p className="sub">{t('tk.sub')}</p></div>
          <div className="actions">
            <PillTabs value={view} onChange={(v) => setParam('v', v === 'list' ? '' : v)} items={[{ id: 'list', label: t('tk.list'), icon: <List /> }, { id: 'board', label: t('tk.board'), icon: <KanbanSquare /> }]} />
            <motion.button className="btn btn-primary" whileTap={{ scale: 0.98 }} onClick={openNew}><Plus size={18} />{t('nav.newTicket')}</motion.button>
          </div>
        </div>
      )}

      <section className={mobile ? 'filters' : 'card filters'}>
        <div className="filter-row">
          <label className="input-group">
            <Search />
            <input className="input" type="search" placeholder={t('tk.searchPh')} value={search} onChange={(e) => { setSearch(e.target.value); setParam('q', e.target.value) }} aria-label={t('common.search')} />
          </label>
          {mobile ? (
            <Button variant="white" icon={<SlidersHorizontal />} onClick={() => setFiltersOpen(true)}>{activeFilters ? `${t('common.filters')} · ${activeFilters}` : t('common.filters')}</Button>
          ) : filterControls}
        </div>
        {view === 'list' || mobile ? (
          <div className="chip-scroll" role="tablist">
            {statusChips.map((c) => <Chip key={c.id} on={s === c.id} onClick={() => setParam('s', c.id === 'open' ? '' : c.id)} count={counts[c.id] ?? 0}>{c.label}</Chip>)}
          </div>
        ) : null}
      </section>

      {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <div className="card"><SkRows n={7} /></div> : view === 'board' && !mobile ? (
        <Board list={filteredNoStatus} showCancelled={s === 'cancelled'} />
      ) : list.length === 0 ? (
        <div className="card"><Empty title={t('tk.empty')} text={t('tk.emptyHint')} action={<Button variant="dark" icon={<Plus />} onClick={openNew}>{t('nav.newTicket')}</Button>} /></div>
      ) : mobile ? (
        <div className="card" style={{ padding: '4px 14px' }}>
          <div className="list">
            <AnimatePresence initial={false}>{list.map((x) => <TicketRowMobile key={x.id} x={x} fresh={fresh.has(x.id)} />)}</AnimatePresence>
          </div>
        </div>
      ) : (
        <section className="card" style={{ padding: 12 }}>
          <div className="table-wrap">
            <table className="tbl tk-table">
              <thead><tr>
                <th>{t('tk.number')}</th><th>{t('common.description')}</th><th>{t('common.status')}</th><th>{t('common.district')}</th>
                <th>{t('tk.visit')}</th><th>{t('common.master')}</th><th className="r">{t('tk.price')}</th><th className="r">{t('tk.created')}</th>
              </tr></thead>
              <tbody>
                <AnimatePresence initial={false}>
                  {list.map((x) => {
                    const mp = masterName(x.master_id)
                    return (
                      <motion.tr key={x.id} layout="position" className={`clickable${fresh.has(x.id) ? ' fresh' : ''}${id === x.id ? ' sel' : ''}`} onClick={() => nav(`/zlecenia/${x.id}${location.search}`)}
                        initial={fresh.has(x.id) ? { opacity: 0, y: -12 } : false} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                        <td className="nowrap"><div className="strong">{x.number}</div>{x.urgent && <span className="tag urgent mt-4"><Flame />{t('tk.urgentTag')}</span>}</td>
                        <td className="tk-desc"><div className="d">{x.description}</div><div className="xs muted mt-4">{x.client_name ? `${x.client_name} · ` : ''}{x.phone}</div></td>
                        <td><LiveStatus ticket={x} /></td>
                        <td className="nowrap">{districtName(x.district, geo.data?.districts) || <span className="faint">—</span>}</td>
                        <td className="nowrap">{x.scheduled_at ? fmtDateTimeShort(x.scheduled_at, lang) : x.requested_at ? <span className="tag kobalt">{fmtDateTimeShort(x.requested_at, lang)}</span> : <span className="faint">—</span>}</td>
                        <td>{mp ? <span className="row gap-6 nowrap"><Avatar size="sm" name={mp.full_name} url={mp.avatar_url} />{mp.full_name.split(' ')[0]}</span> : <span className="faint">—</span>}</td>
                        <td className="r num"><PriceCell x={x} /></td>
                        <td className="r nowrap muted">{fmtDateTimeShort(x.created_at, lang)}</td>
                      </motion.tr>
                    )
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          </div>
          <div className="xs faint mt-8" style={{ paddingLeft: 4 }}>{t('tk.shown', { n: list.length })}</div>
        </section>
      )}

      <Sheet open={filtersOpen} onClose={() => setFiltersOpen(false)} title={t('common.filters')} footer={<Button variant="dark" block onClick={() => setFiltersOpen(false)}>{t('common.confirm')}</Button>}>
        <div className="col gap-16">{filterControls}</div>
      </Sheet>

      <TicketDrawer id={id} onClose={() => nav(`/zlecenia${location.search}`)} />
    </>
  )
}

const rank = (x: Ticket) => ({ new: 0, contacted: 1, en_route: 2, in_progress: 3, scheduled: 4, done: 5, cancelled: 6 })[x.status]

function Board({ list, showCancelled }: { list: Ticket[]; showCancelled: boolean }) {
  const { t, lang } = useT()
  const nav = useNavigate()
  const qc = useQueryClient()
  const toast = useToast()
  const people = usePeople()
  const { fresh } = useLive()
  const [drag, setDrag] = useState<string | null>(null)
  const [over, setOver] = useState<TicketStatus | null>(null)
  const cols = showCancelled ? [...BOARD, 'cancelled' as const] : BOARD
  const doneRecent = (x: Ticket) => x.status !== 'done' || (x.done_at && wDate(x.done_at) >= addDays(todayW(), -14))

  const move = async (tid: string, to: TicketStatus) => {
    const x = list.find((y) => y.id === tid)
    if (!x || x.status === to) return
    if (to === 'done' || to === 'cancelled') { toast.err(t('td.doneViaReport')); return }
    if (to === 'scheduled' && !(x.master_id && x.scheduled_at)) { toast.err(t('td.mustSchedule')); nav(`/zlecenia/${x.id}?v=board`); return }
    const snapshot = qc.getQueriesData<Ticket[]>({ queryKey: ['tickets'] })
    qc.setQueriesData<Ticket[]>({ queryKey: ['tickets'] }, (l) => l?.map((y) => (y.id === tid ? { ...y, status: to } : y)))
    const { error } = await supabase.from('tickets').update({ status: to }).eq('id', tid)
    if (error) { snapshot.forEach(([k, v]) => qc.setQueryData(k, v)); toast.err(t(errKey(error))); return }
    toast.ok(t('tk.statusChanged', { s: t(statusKey(to)) }))
  }

  return (
    <div className="board">
      {cols.map((st) => {
        const items = list.filter((x) => x.status === st && doneRecent(x))
        return (
          <div key={st} className={`board-col${over === st ? ' drop' : ''}`}
            onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(st) } }} onDragLeave={() => setOver((o) => (o === st ? null : o))}
            onDrop={(e) => { e.preventDefault(); setOver(null); if (drag) move(drag, st); setDrag(null) }}>
            <h3><span className="status"><span className="dot" style={{ background: `var(--st-${st})` }} /></span>{t(statusKey(st))}<span className="count">{items.length}</span></h3>
            <AnimatePresence initial={false}>
              {items.map((x) => {
                const mp = x.master_id ? people.data?.byId.get(x.master_id) : undefined
                return (
                  <motion.div key={x.id} layout layoutId={`b-${x.id}`} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}>
                  <div className={`bcard${drag === x.id ? ' dragging' : ''}${fresh.has(x.id) ? ' fresh' : ''}`}
                    draggable onDragStart={(e) => { setDrag(x.id); e.dataTransfer.setData('text/plain', x.id); e.dataTransfer.effectAllowed = 'move' }} onDragEnd={() => { setDrag(null); setOver(null) }}
                    onClick={() => nav(`/zlecenia/${x.id}?v=board`)} role="button" tabIndex={0} onKeyDown={(e) => { if (e.key === 'Enter') nav(`/zlecenia/${x.id}?v=board`) }}>
                    <div className="spread"><span className="strong">{x.number}</span>{x.urgent && <span className="tag urgent"><Flame /></span>}</div>
                    <div className="d">{x.description}</div>
                    <div className="meta">
                      {x.status === 'new' ? <LiveStatus ticket={x} /> : null}
                      {x.scheduled_at && <span className="tag">{fmtDateTimeShort(x.scheduled_at, lang)}</span>}
                      {mp && <span className="row gap-4"><Avatar size="sm" name={mp.full_name} url={mp.avatar_url} />{mp.full_name.split(' ')[0]}</span>}
                      {listPrice(x) != null && <span className="tag num" style={{ marginLeft: 'auto' }}>{fmtMoney(listPrice(x))}</span>}
                    </div>
                  </div>
                  </motion.div>
                )
              })}
            </AnimatePresence>
            {items.length === 0 && <div className="xs faint" style={{ textAlign: 'center', padding: 16 }}>{t('tk.boardEmpty')}</div>}
          </div>
        )
      })}
    </div>
  )
}

/** exact price: final (when closed) or the service price; source shown as a hint */
export function PriceCell({ x }: { x: Ticket }) {
  const { t } = useT()
  const v = listPrice(x)
  if (v == null) return <span className="faint">—</span>
  if (x.final_price != null) return <span className="strong" title={t('pc.final')}>{fmtMoney(v)}</span>
  return <span className={x.agreed_price != null ? '' : 'muted'} title={x.agreed_price != null ? t('pc.fromAgreed') : t('pc.fromEstimate')}>{fmtMoney(v)}</span>
}
