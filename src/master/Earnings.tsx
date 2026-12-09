import { motion } from 'motion/react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtDate, fmtDateTime, fmtMoney, fmtNum } from '../lib/format'
import { useBalances, useMyTickets, useReports, useSettlements } from '../lib/queries'
import { addMonths, monthEndOf, monthStartOf, todayW, wDate } from '../lib/time'
import { BarChart, type Bar } from '../ui/BarChart'
import { CountUp, Empty, Sk } from '../ui/misc'

export function Earnings() {
  const { t, lang } = useT()
  const { profile } = useAuth()
  const [month, setMonth] = useState(monthStartOf(todayW()))
  const end = monthEndOf(month)
  const reports = useReports(month, end, profile?.id)
  const bal = useBalances()
  const sett = useSettlements(profile?.id)
  const tickets = useMyTickets()
  const me = bal.data?.find((b) => b.master_id === profile?.id)
  const rs = reports.data ?? []
  const earned = rs.reduce((s, r) => s + r.master_share, 0)
  const isCurrent = month === monthStartOf(todayW())
  const chart: Bar[] = useMemo(() => {
    const last = isCurrent ? Number(todayW().slice(8)) : Number(end.slice(8))
    return Array.from({ length: last }, (_, i) => {
      const d = month.slice(0, 8) + String(i + 1).padStart(2, '0')
      const v = rs.filter((r) => wDate(r.created_at) === d).reduce((s, r) => s + r.master_share, 0)
      return { key: d, label: String(i + 1), a: v, highlight: d === todayW(), tip: fmtMoney(v) }
    })
  }, [rs, month, end, isCurrent])
  const tk = (id: string) => tickets.data?.find((x) => x.id === id)
  const num = (id: string) => tk(id)?.number ?? '—'
  const balance = me?.balance ?? 0

  return (
    <>
      <div className="spread" style={{ flexWrap: 'wrap', rowGap: 12 }}>
        <h1>{t('ea.title')}</h1>
        <div className="row gap-4" style={{ marginLeft: 'auto' }}>
          <button className="icon-btn" aria-label={t('common.prev')} onClick={() => setMonth(addMonths(month, -1))}><ChevronLeft /></button>
          <span className="strong nowrap" style={{ minWidth: 120, textAlign: 'center' }}>{fmtDate(month + 'T12:00:00Z', lang, { month: 'long', year: 'numeric' })}</span>
          <button className="icon-btn" aria-label={t('common.next')} disabled={isCurrent} style={isCurrent ? { opacity: 0.4 } : undefined} onClick={() => setMonth(addMonths(month, 1))}><ChevronRight /></button>
        </div>
      </div>
      <div className="ea-kpis">
      <motion.div className="kpi accent" layout>
        <div className="k-top"><span>{t('ea.earned')}</span></div>
        {reports.isLoading ? <Sk h={44} w={160} style={{ opacity: 0.3 }} /> : <CountUp className="k-val" value={earned} format={(n) => fmtMoney(n, { decimals: 0 })} />}
        <div className="k-foot">{t('ea.earnedHint')} · {rs.length}</div>
      </motion.div>
      <div className="grid-2 ea-kpis-2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div className="kpi"><div className="k-top">{t('ea.cashOnHand')}</div><div className="k-val md">{bal.isLoading ? '…' : fmtMoney(me?.cash_on_hand ?? 0, { decimals: 0 })}</div></div>
        <div className={`kpi${balance < 0 ? '' : ''}`}>
          <div className="k-top">{balance < 0 ? t('ea.toHand') : t('ea.toReceive')}</div>
          <div className="k-val md" style={{ color: balance < 0 ? 'var(--warn)' : balance > 0 ? 'var(--ok)' : undefined }}>{bal.isLoading ? '…' : fmtMoney(Math.abs(balance), { decimals: 0 })}</div>
          <div className="k-foot">{t('ea.balanceHint')}</div>
        </div>
      </div>
      </div>
      <section className="card">
        <h3 className="section-title">{t('ea.perDay')}</h3>
        {reports.isLoading ? <Sk h={160} /> : <BarChart data={chart} height={160} fmt={(n) => (n >= 1000 ? fmtNum(n / 1000, 1) + 'k' : fmtNum(n))} />}
      </section>
      <div className="ea-cols">
      <section className="card">
        <h3 className="section-title">{t('ea.jobs')}</h3>
        {rs.length === 0 ? <Empty title={t('ea.noJobs')} /> : rs.map((r) => (
          <Link key={r.ticket_id} to={`/zlecenia/${r.ticket_id}`} className="job-row">
            <div className="grow" style={{ minWidth: 0 }}>
              <div className="strong">{num(r.ticket_id)}</div>
              <div className="xs muted">{fmtDateTime(r.created_at, lang)} · {t('ea.gross', { amount: fmtMoney(tk(r.ticket_id)?.final_price ?? r.total) })}{r.cash_amount > 0 ? ` · ${t('fn.cash').toLowerCase()} ${fmtMoney(r.cash_amount)}` : ''}</div>
            </div>
            <span className="display strong" style={{ fontSize: 20 }}>{fmtMoney(r.master_share)}</span>
          </Link>
        ))}
      </section>
      <section className="card">
        <h3 className="section-title">{t('ea.settlements')}</h3>
        {(sett.data ?? []).length === 0 ? <p className="muted small" style={{ padding: '4px 0 14px' }}>{t('ea.noSettlements')}</p> : sett.data!.map((s) => (
          <div key={s.id} className="job-row">
            <div className="grow"><div className="strong">{t(`fn.kindShort.${s.kind}`)}</div><div className="xs muted">{fmtDateTime(s.created_at, lang)}{s.note ? ` · ${s.note}` : ''}</div></div>
            <span className="strong num">{fmtMoney(s.amount, { sign: true })}</span>
          </div>
        ))}
      </section>
      </div>
    </>
  )
}
