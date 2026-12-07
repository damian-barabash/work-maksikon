import { motion } from 'motion/react'
import { AlertTriangle, ArrowUpRight, CalendarCheck, CheckCircle2, ClipboardList, FileSignature, Flame, Inbox, Plus, UserPlus, UserX, Wallet } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtDate, fmtDay, fmtMoney, fmtNum } from '../lib/format'
import { addDays, isoDow, monthStartOf, todayW, wDate, weekStartOf, wTime } from '../lib/time'
import { OPEN_STATUSES, useApplications, useBalances, usePeople, useReports, useSchedules, useSettings, useTickets } from '../lib/queries'
import { useLive } from '../lib/realtime'
import { useNow } from '../lib/hooks'
import { Avatar, CountUp, Empty, PillTabs, Sk, StatusBadge } from '../ui/misc'
import { LiveStatus } from '../ui/Presence'
import { BarChart, type Bar } from '../ui/BarChart'
import { useNewTicket } from '../shell/StaffShell'
import type { Ticket } from '../lib/types'

export default function Dashboard() {
  const { t, lang } = useT()
  const { profile, isAdmin } = useAuth()
  const nav = useNavigate()
  const openNew = useNewTicket()
  const now = useNow(30_000)
  const today = todayW()
  const month0 = monthStartOf(today)
  const tickets = useTickets()
  const people = usePeople()
  const settings = useSettings()
  const apps = useApplications()
  const reports = useReports(month0, today, undefined, isAdmin)
  const balances = useBalances(isAdmin)
  const nextWeek = addDays(weekStartOf(today), 7)
  const nextSchedules = useSchedules(nextWeek)
  const { fresh } = useLive()
  const [chartMode, setChartMode] = useState<'tickets' | 'money'>(isAdmin ? 'money' : 'tickets')

  const list = tickets.data ?? []
  const k = useMemo(() => {
    const open = list.filter((x) => (OPEN_STATUSES as readonly string[]).includes(x.status))
    return {
      newWaiting: list.filter((x) => x.status === 'new').length,
      visitsToday: list.filter((x) => x.scheduled_at && wDate(x.scheduled_at) === today && x.status !== 'cancelled').length,
      doneToday: list.filter((x) => x.scheduled_at && wDate(x.scheduled_at) === today && x.status === 'done').length,
      doneMonth: list.filter((x) => x.status === 'done' && x.done_at && wDate(x.done_at) >= month0).length,
      urgent: open.filter((x) => x.urgent).length,
      unassigned: open.filter((x) => x.status === 'scheduled' && !x.master_id).length,
      stale: list.filter((x) => x.status === 'new' && now - new Date(x.created_at).getTime() > (settings.data?.callback_minutes ?? 15) * 60_000).length,
    }
  }, [list, today, month0, now, settings.data?.callback_minutes])

  const money = useMemo(() => {
    const r = reports.data ?? []
    const b = balances.data ?? []
    return {
      company: r.reduce((s, x) => s + x.company_share, 0),
      gross: r.reduce((s, x) => s + x.total, 0),
      jobs: r.length,
      cash: b.reduce((s, x) => s + Math.max(0, x.cash_on_hand), 0),
      toPay: b.reduce((s, x) => s + Math.max(0, x.balance), 0),
      toCollect: b.reduce((s, x) => s + Math.max(0, -x.balance), 0),
    }
  }, [reports.data, balances.data])

  const chart: Bar[] = useMemo(() => {
    const days: Bar[] = []
    const last = Number(today.slice(8, 10))
    for (let d = 1; d <= last; d++) {
      const date = month0.slice(0, 8) + String(d).padStart(2, '0')
      if (chartMode === 'tickets') {
        const n = list.filter((x) => wDate(x.created_at) === date).length
        days.push({ key: date, label: String(d), a: n, highlight: date === today, tip: `${n} · ${fmtDay(date, lang, { weekday: 'short', day: 'numeric', month: 'short' })}` })
      } else {
        const rs = (reports.data ?? []).filter((x) => wDate(x.created_at) === date)
        const comp = rs.reduce((s, x) => s + x.company_share, 0)
        const rest = rs.reduce((s, x) => s + x.master_share, 0)
        days.push({ key: date, label: String(d), a: comp, b: rest, highlight: date === today, tip: `${t('dash.chartCompany')}: ${fmtMoney(comp)} · ${t('dash.chartGross')}: ${fmtMoney(comp + rest)}` })
      }
    }
    return days
  }, [chartMode, list, reports.data, today, month0, lang, t])

  // who is where: masters with active jobs + their next visit today
  const where = useMemo(() => {
    const ms = (people.data?.masters ?? []).filter((m) => m.profile.is_active && m.verified_at)
    return ms.map((m) => {
      const mine = list.filter((x) => x.master_id === m.id)
      const active = mine.find((x) => x.status === 'en_route' || x.status === 'in_progress')
      const next = mine
        .filter((x) => x.status === 'scheduled' && x.scheduled_at && new Date(x.scheduled_at).getTime() > now - 30 * 60_000)
        .sort((a, b) => a.scheduled_at!.localeCompare(b.scheduled_at!))[0]
      return { m, active, next }
    }).sort((a, b) => Number(!!b.active) - Number(!!a.active) || (a.next?.scheduled_at ?? 'z').localeCompare(b.next?.scheduled_at ?? 'z'))
  }, [people.data, list, now])

  const alerts = useMemo(() => {
    const out: { key: string; icon: typeof AlertTriangle; text: string; to: string; tone: 'warn' | 'danger' | 'info' }[] = []
    const ms = (people.data?.masters ?? []).filter((m) => m.profile.is_active)
    if (isoDow(today) >= 3 && nextSchedules.data) {
      const filled = new Set(nextSchedules.data.map((s) => s.master_id))
      const missing = ms.filter((m) => m.verified_at && !filled.has(m.id))
      if (missing.length) out.push({ key: 'sch', icon: CalendarCheck, text: t('dash.alertSchedule', { n: missing.map((m) => m.profile.full_name.split(' ')[0]).join(', ') }), to: '/grafiki', tone: 'warn' })
    }
    const pending = ms.filter((m) => m.contract_status === 'pending').length
    if (pending) out.push({ key: 'con', icon: FileSignature, text: t('dash.alertContracts', { n: pending }), to: '/fachowcy?f=verifying', tone: 'info' })
    const newApps = (apps.data ?? []).filter((a) => a.status === 'new').length
    if (newApps) out.push({ key: 'app', icon: UserPlus, text: t('dash.alertApps', { n: newApps }), to: '/rekrutacja', tone: 'info' })
    if (k.unassigned) out.push({ key: 'una', icon: UserX, text: t('dash.alertUnassigned', { n: k.unassigned }), to: '/zlecenia?s=scheduled', tone: 'danger' })
    if (k.stale) out.push({ key: 'stl', icon: AlertTriangle, text: t('dash.alertStale', { n: k.stale, m: settings.data?.callback_minutes ?? 15 }), to: '/zlecenia?s=new', tone: 'danger' })
    return out
  }, [people.data, nextSchedules.data, apps.data, k, today, t, settings.data])

  const hour = Number(wTime(new Date()).slice(0, 2))
  const greet = hour < 12 ? 'dash.hello.morning' : hour < 18 ? 'dash.hello.day' : 'dash.hello.evening'
  const first = (profile?.full_name || '').split(' ')[0]
  const loading = tickets.isLoading
  const recent = list.slice(0, 8)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t(greet, { name: first })}</h1>
          <p className="sub">{t('dash.sub', { date: fmtDay(today, lang, { weekday: 'long', day: 'numeric', month: 'long' }) })}</p>
        </div>
        <div className="actions">
          <Link className="btn btn-white" to="/zlecenia"><ClipboardList size={18} />{t('nav.tickets')}</Link>
          <motion.button className="btn btn-dark" whileTap={{ scale: 0.97 }} onClick={openNew}><Plus size={18} />{t('nav.newTicket')}</motion.button>
        </div>
      </div>

      <div className="dash-grid">
        {isAdmin ? (
          <section className="card dash-money">
            <div className="kpi accent" style={{ padding: 20 }}>
              <div className="k-top"><span>{t('dash.revenue')}</span><span className="k-ic"><Wallet /></span></div>
              {reports.isLoading ? <Sk h={44} w={180} style={{ opacity: 0.3, marginTop: 10 }} /> : <CountUp className="k-val" value={money.company} format={(n) => fmtMoney(n, { decimals: 0 })} />}
              <div className="k-foot">{t('dash.revenueFoot', { n: money.jobs })} · {t('dash.chartGross')} {fmtMoney(money.gross, { decimals: 0 })}</div>
            </div>
            <div className="money-sub">
              <Link to="/finanse" className="money-tile">
                <span className="muted small">{t('dash.cashOnHand')}</span>
                <CountUp className="mt-v" value={money.cash} format={(n) => fmtMoney(n, { decimals: 0 })} />
              </Link>
              <Link to="/finanse" className="money-tile">
                <span className="muted small">{t('dash.toPay')}</span>
                <CountUp className="mt-v" value={money.toPay} format={(n) => fmtMoney(n, { decimals: 0 })} />
              </Link>
              <Link to="/finanse" className="money-tile">
                <span className="muted small">{t('dash.toCollect')}</span>
                <CountUp className="mt-v" value={money.toCollect} format={(n) => fmtMoney(n, { decimals: 0 })} />
              </Link>
            </div>
          </section>
        ) : (
          <WhereCard where={where} loading={people.isLoading} />
        )}

        <section className="dash-kpis">
          <Kpi to="/zlecenia?s=new" icon={<Inbox />} label={t('dash.newWaiting')} value={k.newWaiting} loading={loading} foot={t('dash.newWaitingFoot')} dark={k.newWaiting > 0} />
          <Kpi to="/kalendarz" icon={<CalendarCheck />} label={t('dash.visitsToday')} value={k.visitsToday} loading={loading} foot={`${k.doneToday} ${t('status.done').toLowerCase()}`} />
          <Kpi to="/zlecenia?s=done" icon={<CheckCircle2 />} label={t('dash.doneMonth')} value={k.doneMonth} loading={loading} foot={fmtDate(new Date(), lang, { month: 'long', year: 'numeric' })} />
          <Kpi to="/zlecenia?u=1" icon={<Flame />} label={t('dash.urgent')} value={k.urgent} loading={loading} foot={t('dash.urgentFoot')} />
        </section>

        <section className="card dash-chart">
          <div className="card-h">
            <div><h2>{t('dash.chartTitle')}</h2></div>
            {isAdmin && (
              <PillTabs size="sm" sunk value={chartMode} onChange={setChartMode}
                items={[{ id: 'money', label: t('dash.chartRevenue') }, { id: 'tickets', label: t('dash.chartTickets') }]} />
            )}
          </div>
          {(chartMode === 'money' ? reports.isLoading : loading)
            ? <Sk h={220} r={16} />
            : <BarChart data={chart} height={220}
                fmt={chartMode === 'money' ? (n) => (n >= 1000 ? fmtNum(n / 1000, 1) + 'k' : fmtNum(n)) : (n) => fmtNum(n)}
                legend={chartMode === 'money' ? { a: t('dash.chartCompany'), b: t('fn.masterShare') } : undefined} integer={chartMode === 'tickets'} />}
        </section>

        <section className="card dash-recent pad-0">
          <div className="card-h" style={{ padding: '20px 22px 0' }}>
            <h2>{t('dash.recent')}</h2>
            <Link to="/zlecenia" className="btn btn-sm btn-soft">{t('common.showAll')}<ArrowUpRight size={16} /></Link>
          </div>
          {loading ? <div style={{ padding: 22 }}><SkRowsLite /></div> : recent.length === 0 ? (
            <Empty title={t('dash.recentEmpty')} text={t('tk.emptyHint')} />
          ) : (
            <div style={{ padding: '0 12px 12px' }}>
              <div className="table-wrap hide-mobile">
                <table className="tbl">
                  <thead><tr><th>{t('tk.number')}</th><th>{t('common.description')}</th><th>{t('common.client')}</th><th>{t('common.status')}</th><th>{t('tk.visit')}</th><th className="r">{t('tk.created')}</th></tr></thead>
                  <tbody>
                    {recent.map((x) => (
                      <motion.tr key={x.id} layout className={`clickable${fresh.has(x.id) ? ' fresh' : ''}`} onClick={() => nav(`/zlecenia/${x.id}`)}
                        initial={fresh.has(x.id) ? { opacity: 0, y: -8 } : false} animate={{ opacity: 1, y: 0 }}>
                        <td className="nowrap strong">{x.number}{x.urgent && <span className="tag urgent" style={{ marginLeft: 8 }}>{t('tk.urgentTag')}</span>}</td>
                        <td style={{ maxWidth: 320 }}><div className="ellipsis">{x.description}</div></td>
                        <td className="nowrap">{x.client_name || x.phone}</td>
                        <td><LiveStatus ticket={x} /></td>
                        <td className="nowrap">{x.scheduled_at ? fmtDateTimeShort(x.scheduled_at, lang) : <span className="faint">—</span>}</td>
                        <td className="r nowrap muted">{fmtDateTimeShort(x.created_at, lang)}</td>
                      </motion.tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="list only-mobile-block">
                {recent.map((x) => <TicketRowMobile key={x.id} x={x} fresh={fresh.has(x.id)} />)}
              </div>
            </div>
          )}
        </section>

        <section className="dash-side">
          <section className="card">
            <div className="card-h"><h2>{t('dash.alerts')}</h2>{alerts.length > 0 && <span className="tag warn">{alerts.length}</span>}</div>
            {alerts.length === 0 ? (
              <div className="alert ok"><CheckCircle2 />{t('dash.alertsEmpty')}</div>
            ) : (
              <div className="col gap-6">
                {alerts.map((a, i) => (
                  <motion.div key={a.key} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
                    <Link to={a.to} className={`alert-link ${a.tone}`}><a.icon size={18} /><span className="grow">{a.text}</span><ArrowUpRight size={16} /></Link>
                  </motion.div>
                ))}
              </div>
            )}
          </section>
          {isAdmin && <WhereCard where={where} loading={people.isLoading} />}
        </section>
      </div>
    </>
  )
}

const fmtDateTimeShort = (iso: string, lang: 'pl' | 'en' | 'ru') => {
  const d = wDate(iso)
  const today = todayW()
  const tm = wTime(iso)
  if (d === today) return tm
  return `${fmtDay(d, lang, { day: 'numeric', month: 'short' })}, ${tm}`
}
export { fmtDateTimeShort }

function Kpi({ to, icon, label, value, foot, loading, dark }: { to: string; icon: React.ReactNode; label: string; value: number; foot?: string; loading?: boolean; dark?: boolean }) {
  return (
    <Link to={to} className={`kpi${dark ? ' dark' : ''}`}>
      <div className="k-top"><span>{label}</span><span className="k-ic">{icon}</span></div>
      {loading ? <Sk h={40} w={60} style={{ marginTop: 10 }} /> : <CountUp className="k-val" value={value} />}
      {foot && <div className="k-foot">{foot}</div>}
    </Link>
  )
}

function SkRowsLite() {
  return <div className="col gap-6">{[0, 1, 2, 3, 4].map((i) => <Sk key={i} h={44} r={12} />)}</div>
}

export function TicketRowMobile({ x, fresh }: { x: Ticket; fresh?: boolean }) {
  const { t, lang } = useT()
  return (
    <motion.div layout initial={fresh ? { opacity: 0, y: -10 } : false} animate={{ opacity: 1, y: 0 }}>
      <Link to={`/zlecenia/${x.id}`} className={`list-row${fresh ? ' fresh' : ''}`} style={{ alignItems: 'flex-start' }}>
        <div className="grow col gap-4">
          <div className="spread"><span className="strong">{x.number}</span><span className="xs muted">{fmtDateTimeShort(x.created_at, lang)}</span></div>
          <div className="ellipsis" style={{ fontSize: 15 }}>{x.description}</div>
          <div className="row-wrap" style={{ gap: 8 }}>
            <LiveStatus ticket={x} />
            {x.urgent && <span className="tag urgent">{t('tk.urgentTag')}</span>}
            {x.scheduled_at && <span className="tag">{fmtDateTimeShort(x.scheduled_at, lang)}</span>}
          </div>
        </div>
      </Link>
    </motion.div>
  )
}

type Where = { m: { id: string; profile: { full_name: string; avatar_url: string | null } }; active?: Ticket; next?: Ticket }
function WhereCard({ where, loading }: { where: Where[]; loading: boolean }) {
  const { t, lang } = useT()
  const busy = where.filter((w) => w.active || w.next)
  return (
    <section className="card">
      <div className="card-h"><h2>{t('dash.where')}</h2><Link to="/kalendarz" className="btn btn-sm btn-soft">{t('nav.calendar')}</Link></div>
      {loading ? <SkRowsLite /> : where.length === 0 ? (
        <p className="muted small">{t('cal.noMasters')}</p>
      ) : (
        <div className="list">
          {(busy.length ? where.slice(0, 6) : where.slice(0, 4)).map((w) => (
            <Link key={w.m.id} to={w.active ? `/zlecenia/${w.active.id}` : w.next ? `/zlecenia/${w.next.id}` : `/fachowcy/${w.m.id}`} className="list-row" style={{ minHeight: 60 }}>
              <Avatar name={w.m.profile.full_name} url={w.m.profile.avatar_url} />
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="strong ellipsis">{w.m.profile.full_name}</div>
                <div className="xs muted ellipsis">
                  {w.active ? `${w.active.number} · ${w.active.address ?? ''}` : w.next ? `${t('dash.nextVisit')}: ${fmtDateTimeShort(w.next.scheduled_at!, lang)} · ${w.next.district ?? w.next.address ?? ''}` : t('dash.free')}
                </div>
              </div>
              {w.active ? <StatusBadge status={w.active.status} pill /> : null}
            </Link>
          ))}
          {busy.length === 0 && <p className="muted small mt-8">{t('dash.whereEmpty')}</p>}
        </div>
      )}
    </section>
  )
}
