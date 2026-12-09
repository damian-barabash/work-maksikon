import { motion } from 'motion/react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Plus, Trash2, Wand2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtDateTime, fmtMoney, parseAmount } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey, must } from '../lib/errors'
import { useBalances, usePeople, useReports, useSettlements } from '../lib/queries'
import { addDays, addMonths, monthEndOf, monthStartOf, todayW } from '../lib/time'
import { useIsMobile } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Field, Select, Textarea } from '../ui/Field'
import { Avatar, Empty, ErrorBox, PillTabs, SkRows } from '../ui/misc'
import { Sheet } from '../ui/Sheet'
import { useConfirm } from '../ui/Confirm'
import { useToast } from '../ui/Toast'
import { MoneyInput } from '../master/ReportForm'
import { TicketDrawer } from './TicketDetail'
import type { Balance, JobReport, Settlement } from '../lib/types'

type Tab = 'balances' | 'reports' | 'settlements'
type Period = 'thisMonth' | 'lastMonth' | 'last30' | 'thisYear' | 'custom'

function periodRange(p: Period, custom: [string, string]): [string, string] {
  const d = todayW()
  switch (p) {
    case 'thisMonth': return [monthStartOf(d), d]
    case 'lastMonth': { const s = addMonths(monthStartOf(d), -1); return [s, monthEndOf(s)] }
    case 'last30': return [addDays(d, -29), d]
    case 'thisYear': return [d.slice(0, 4) + '-01-01', d]
    default: return custom
  }
}

export function BalanceText({ v }: { v: number }) {
  const { t } = useT()
  const a = fmtMoney(Math.abs(v))
  if (Math.abs(v) < 0.005) return <span className="muted">{t('fn.even')}</span>
  return v < 0
    ? <span className="bal owes">{t('fn.masterOwes', { amount: a })}</span>
    : <span className="bal due">{t('fn.companyOwes', { amount: a })}</span>
}

export default function Finance() {
  const { t } = useT()
  const mobile = useIsMobile()
  const [sp, setSp] = useSearchParams()
  const tab = (sp.get('tab') ?? 'balances') as Tab
  return (
    <>
      {!mobile && <div className="page-head"><div><h1>{t('fn.title')}</h1><p className="sub">{t('fn.sub')}</p></div></div>}
      <div style={{ overflowX: 'auto' }}>
        <PillTabs value={tab} onChange={(v) => setSp(v === 'balances' ? {} : { tab: v }, { replace: true })}
          items={[{ id: 'balances', label: t('fn.balances') }, { id: 'reports', label: t('fn.reports') }, { id: 'settlements', label: t('fn.settlements') }]} />
      </div>
      {tab === 'balances' && <Balances />}
      {tab === 'reports' && <Reports />}
      {tab === 'settlements' && <Settlements />}
    </>
  )
}

function Balances() {
  const { t } = useT()
  const q = useBalances()
  const people = usePeople()
  const [rec, setRec] = useState<Balance | null>(null)
  const rows = (q.data ?? []).filter((b) => b.jobs > 0 || b.handed_over || b.paid_out || b.corrections || people.data?.masterById.get(b.master_id)?.profile.is_active)
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance))
  const tot = rows.reduce((s, b) => ({ owes: s.owes + (b.balance < 0 ? -b.balance : 0), due: s.due + (b.balance > 0 ? b.balance : 0), hand: s.hand + Math.max(0, b.cash_on_hand) }), { owes: 0, due: 0, hand: 0 })
  if (q.isError) return <ErrorBox error={q.error} onRetry={() => q.refetch()} />
  return (
    <>
      <div className="kpi-row">
        <div className="kpi accent"><div className="k-top">{t('fn.masterOwes', { amount: '' }).trim()}</div><div className="k-val">{fmtMoney(tot.owes, { decimals: 0 })}</div></div>
        <div className="kpi"><div className="k-top">{t('fn.companyOwes', { amount: '' }).trim()}</div><div className="k-val">{fmtMoney(tot.due, { decimals: 0 })}</div></div>
        <div className="kpi"><div className="k-top">{t('fn.cashOnHand')}</div><div className="k-val">{fmtMoney(tot.hand, { decimals: 0 })}</div></div>
      </div>
      {q.isLoading ? <div className="card"><SkRows n={4} h={72} /></div> : rows.length === 0 ? <div className="card"><Empty title={t('fn.noMasters')} /></div> : (
        <div className="bal-grid">
          {rows.map((b, i) => (
            <motion.section key={b.master_id} className="card bal-card" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.03 }}>
              <div className="bal-head">
                <Avatar name={b.full_name} url={b.avatar_url} />
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="strong ellipsis">{b.full_name}</div>
                  <div className="bal-meta">
                    <span>{t('fn.jobs')}: {b.jobs}</span>
                    <span>{t('fn.gross')}: {fmtMoney(b.gross, { decimals: 0 })}</span>
                  </div>
                </div>
              </div>
              <div className="bal-main"><BalanceText v={b.balance} /></div>
              <dl className="bal-kv">
                <dt>{t('fn.cash')}</dt><dd>{fmtMoney(b.cash)}</dd>
                <dt>{t('fn.card')}</dt><dd>{fmtMoney(b.card)}</dd>
                <dt>{t('fn.materials')}</dt><dd>{fmtMoney(b.materials)}</dd>
                <dt>{t('fn.company')}</dt><dd>{fmtMoney(b.company_share)}</dd>
                <dt>{t('fn.masterShare')}</dt><dd>{fmtMoney(b.master_share)}</dd>
                <dt>{t('fn.cashOnHand')}</dt><dd className="strong">{fmtMoney(b.cash_on_hand)}</dd>
                <dt>{t('fn.handedOver')}</dt><dd>{fmtMoney(b.handed_over)}</dd>
                <dt>{t('fn.paidOut')}</dt><dd>{fmtMoney(b.paid_out)}</dd>
                {b.corrections !== 0 && <><dt>{t('fn.corrections')}</dt><dd>{fmtMoney(b.corrections, { sign: true })}</dd></>}
              </dl>
              <Button className="bal-foot" variant="white" block icon={<Plus />} onClick={() => setRec(b)}>{t('fn.record')}</Button>
            </motion.section>
          ))}
        </div>
      )}
      <RecordSheet b={rec} onClose={() => setRec(null)} />
    </>
  )
}

/** effect of a settlement on balance (balance>0 = company owes master) */
const effect = (kind: Settlement['kind'], amount: number) => (kind === 'handover' ? amount : kind === 'payout' ? -amount : amount)

function RecordSheet({ b, onClose }: { b: Balance | null; onClose: () => void }) {
  const { t } = useT()
  const { profile } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const [kind, setKind] = useState<Settlement['kind']>('handover')
  const [amount, setAmount] = useState('')
  const [neg, setNeg] = useState(false)
  const [method, setMethod] = useState<'cash' | 'transfer'>('cash')
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!b) return
    setKind(b.balance > 0 ? 'payout' : 'handover'); setAmount(''); setNote(''); setErr(null); setNeg(false); setMethod(b.balance > 0 ? 'transfer' : 'cash')
  }, [b?.master_id]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!b) return <Sheet open={false} onClose={onClose}>{null}</Sheet>
  const a = parseAmount(amount)
  const signed = kind === 'correction' && neg ? -a : a
  const after = b.balance + (a > 0 ? effect(kind, signed) : 0)
  const suggest = kind === 'handover' && b.balance < 0 ? -b.balance : kind === 'payout' && b.balance > 0 ? b.balance : 0

  const save = async () => {
    if (!(a > 0)) { setErr(t('fn.amountErr')); return }
    setBusy(true)
    const { error } = await supabase.from('settlements').insert({ master_id: b.master_id, kind, amount: signed, method: kind === 'correction' ? null : method, note: note.trim() || null, created_by: profile?.id })
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['balances'] }); qc.invalidateQueries({ queryKey: ['settlements'] })
    toast.ok(t('fn.recorded'), fmtMoney(signed, { sign: kind === 'correction' }))
    onClose()
  }
  return (
    <Sheet open={!!b} onClose={onClose} title={t('fn.recordTitle', { name: b.full_name })}
      footer={<><Button variant="soft" onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" loading={busy} onClick={save}>{t('fn.record')}</Button></>}>
      <div className="col gap-16">
        <div className="panel"><div className="xs muted">{t('fn.balance')}</div><div className="strong" style={{ fontSize: 17 }}><BalanceText v={b.balance} /></div></div>
        <div className="seg">
          {(['handover', 'payout', 'correction'] as const).map((k) => (
            <button key={k} type="button" className={`seg-btn${kind === k ? ' on' : ''}`} aria-pressed={kind === k} onClick={() => { setKind(k); setMethod(k === 'payout' ? 'transfer' : 'cash') }}>{t(`fn.kind.${k}`)}</button>
          ))}
        </div>
        {kind === 'correction' && (
          <>
            <p className="xs muted">{t('fn.correctionHint')}</p>
            <PillTabs size="sm" sunk value={neg ? 'm' : 'p'} onChange={(v) => setNeg(v === 'm')} items={[{ id: 'p', label: '+' }, { id: 'm', label: '−' }]} />
          </>
        )}
        <MoneyInput id="st-amount" label={t('common.amount')} value={amount} onChange={(v) => { setAmount(v); setErr(null) }} error={err} big autoFocus
          hint={suggest > 0 ? <button type="button" className="link-btn" onClick={() => setAmount(suggest.toFixed(2).replace('.', ','))}><Wand2 size={13} /> {t('fn.suggest', { amount: fmtMoney(suggest) })}</button> : undefined} />
        {kind !== 'correction' && (
          <Field label={t('fn.method')}>
            <PillTabs size="sm" sunk value={method} onChange={setMethod} items={[{ id: 'cash', label: t('fn.method.cash') }, { id: 'transfer', label: t('fn.method.transfer') }]} />
          </Field>
        )}
        <Textarea label={t('common.notes')} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
        <div className="split-box">
          <div className="split-row"><span>{t('fn.afterBalance')}</span><span className="strong"><BalanceText v={after} /></span></div>
        </div>
      </div>
    </Sheet>
  )
}

function useTicketNumbers(ids: string[]) {
  return useQuery({
    queryKey: ['ticketNumbers', ...ids], enabled: ids.length > 0, staleTime: 10 * 60_000,
    queryFn: async () => {
      const out = new Map<string, string>()
      for (let i = 0; i < ids.length; i += 150) {
        const rows = must(await supabase.from('tickets').select('id,number').in('id', ids.slice(i, i + 150))) as { id: string; number: string }[]
        rows.forEach((r) => out.set(r.id, r.number))
      }
      return out
    },
  })
}

const csvCell = (v: unknown) => { const s = v == null ? '' : String(v); return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
const csvNum = (n: number) => n.toFixed(2).replace('.', ',')
function downloadCsv(name: string, rows: unknown[][]) {
  const blob = new Blob(['﻿' + rows.map((r) => r.map(csvCell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

function Reports() {
  const { t, lang } = useT()
  const mobile = useIsMobile()
  const people = usePeople()
  const [period, setPeriod] = useState<Period>('thisMonth')
  const [custom, setCustom] = useState<[string, string]>([monthStartOf(todayW()), todayW()])
  const [master, setMaster] = useState('')
  const [method, setMethod] = useState<'all' | 'cash' | 'card' | 'mixed'>('all')
  const [open, setOpen] = useState<string | undefined>()
  const [from, to] = periodRange(period, custom)
  const q = useReports(from, to, master || undefined)
  const rows = (q.data ?? []).filter((r) => method === 'all' || (method === 'cash' ? r.card_amount === 0 : method === 'card' ? r.cash_amount === 0 : r.cash_amount > 0 && r.card_amount > 0))
  const nums = useTicketNumbers(useMemo(() => rows.map((r) => r.ticket_id), [rows]))
  const name = (id: string) => people.data?.masterById.get(id)?.profile.full_name ?? '—'
  const tot = rows.reduce((s, r) => ({ total: s.total + r.total, cash: s.cash + r.cash_amount, card: s.card + r.card_amount, mat: s.mat + r.materials_amount, co: s.co + r.company_share, ms: s.ms + r.master_share }), { total: 0, cash: 0, card: 0, mat: 0, co: 0, ms: 0 })
  const exportCsv = () => downloadCsv(`maksikon-rozliczenia-${from}_${to}.csv`, [
    ['Data', 'Zlecenie', 'Fachowiec', 'Gotówka', 'Karta', 'Razem', 'Materiały', 'Prowizja %', 'Dla firmy', 'Dla fachowca', 'Notatka', 'Poprawione'],
    ...rows.map((r) => [fmtDateTime(r.created_at, 'pl'), nums.data?.get(r.ticket_id) ?? r.ticket_id, name(r.master_id), csvNum(r.cash_amount), csvNum(r.card_amount), csvNum(r.total), csvNum(r.materials_amount), csvNum(r.commission_pct), csvNum(r.company_share), csvNum(r.master_share), r.note ?? '', r.corrected_at ? 'tak' : '']),
    ['', '', 'SUMA', csvNum(tot.cash), csvNum(tot.card), csvNum(tot.total), csvNum(tot.mat), '', csvNum(tot.co), csvNum(tot.ms), '', ''],
  ])
  return (
    <>
      <div className="filter-row">
        <Select value={period} onChange={(e) => setPeriod(e.target.value as Period)} aria-label={t('common.period')} wrapClass="fw-sel">
          {(['thisMonth', 'lastMonth', 'last30', 'thisYear', 'custom'] as const).map((p) => <option key={p} value={p}>{t(`fn.${p}`)}</option>)}
        </Select>
        {period === 'custom' && (
          <div className="row gap-6">
            <input type="date" className="input" value={custom[0]} max={custom[1]} onChange={(e) => e.target.value && setCustom([e.target.value, custom[1]])} aria-label={t('common.from')} />
            <span>–</span>
            <input type="date" className="input" value={custom[1]} min={custom[0]} onChange={(e) => e.target.value && setCustom([custom[0], e.target.value])} aria-label={t('common.to')} />
          </div>
        )}
        <Select value={master} onChange={(e) => setMaster(e.target.value)} aria-label={t('common.master')} wrapClass="fw-sel">
          <option value="">{t('common.all')}</option>
          {(people.data?.masters ?? []).map((m) => <option key={m.id} value={m.id}>{m.profile.full_name}</option>)}
        </Select>
        <Select value={method} onChange={(e) => setMethod(e.target.value as typeof method)} aria-label={t('fn.method')} wrapClass="fw-sel">
          <option value="all">{t('fn.allMethods')}</option><option value="cash">{t('fn.methodCash')}</option><option value="card">{t('fn.methodCard')}</option><option value="mixed">{t('fn.methodMixed')}</option>
        </Select>
        <Button variant="white" icon={<Download />} disabled={!rows.length} onClick={exportCsv} style={{ marginLeft: 'auto' }}>CSV</Button>
      </div>
      <div className="kpi-row">
        <div className="kpi accent"><div className="k-top">{t('fn.gross')}</div><div className="k-val">{fmtMoney(tot.total, { decimals: 0 })}</div><div className="k-foot">{t('fn.jobs')}: {rows.length}</div></div>
        <div className="kpi"><div className="k-top">{t('fn.company')}</div><div className="k-val">{fmtMoney(tot.co, { decimals: 0 })}</div></div>
        <div className="kpi"><div className="k-top">{t('fn.masterShare')}</div><div className="k-val">{fmtMoney(tot.ms, { decimals: 0 })}</div></div>
        <div className="kpi"><div className="k-top">{t('fn.cash')} / {t('fn.card')}</div><div className="k-val md">{fmtMoney(tot.cash, { decimals: 0 })}</div><div className="k-foot">{t('fn.card')}: {fmtMoney(tot.card, { decimals: 0 })}</div></div>
      </div>
      <section className="card">
        {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <SkRows n={5} /> : rows.length === 0 ? <Empty title={t('fn.noReports')} /> : mobile ? (
          <div className="list">
            {rows.map((r) => (
              <button key={r.ticket_id} className="list-row" onClick={() => setOpen(r.ticket_id)}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="strong">{nums.data?.get(r.ticket_id) ?? '…'} {r.corrected_at && <span className="tag xs">{t('fn.corrected')}</span>}</div>
                  <div className="xs muted ellipsis">{name(r.master_id)} · {fmtDateTime(r.created_at, lang)}</div>
                </div>
                <div style={{ textAlign: 'right' }}><div className="strong num">{fmtMoney(r.total)}</div><div className="xs muted">{t('fn.company')}: {fmtMoney(r.company_share)}</div></div>
              </button>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead><tr><th>{t('common.date')}</th><th>{t('fn.jobs')}</th><th>{t('common.master')}</th><th className="r">{t('fn.cash')}</th><th className="r">{t('fn.card')}</th><th className="r">{t('fn.materials')}</th><th className="r">{t('fn.pct')}</th><th className="r">{t('fn.company')}</th><th className="r">{t('fn.masterShare')}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.ticket_id} className="clickable" onClick={() => setOpen(r.ticket_id)}>
                    <td className="nowrap">{fmtDateTime(r.created_at, lang)}</td>
                    <td className="strong nowrap">{nums.data?.get(r.ticket_id) ?? '…'} {r.corrected_at && <span className="tag xs">{t('fn.corrected')}</span>}</td>
                    <td>{name(r.master_id)}</td>
                    <td className="r num">{fmtMoney(r.cash_amount)}</td><td className="r num">{fmtMoney(r.card_amount)}</td><td className="r num">{fmtMoney(r.materials_amount)}</td>
                    <td className="r num">{r.commission_pct}%</td><td className="r num strong">{fmtMoney(r.company_share)}</td><td className="r num">{fmtMoney(r.master_share)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>{t('fn.periodTotals')}</td><td className="r num">{fmtMoney(tot.cash)}</td><td className="r num">{fmtMoney(tot.card)}</td><td className="r num">{fmtMoney(tot.mat)}</td><td /><td className="r num">{fmtMoney(tot.co)}</td><td className="r num">{fmtMoney(tot.ms)}</td></tr></tfoot>
            </table>
          </div>
        )}
      </section>
      <TicketDrawer id={open} onClose={() => setOpen(undefined)} />
    </>
  )
}

function Settlements() {
  const { t, lang } = useT()
  const people = usePeople()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [master, setMaster] = useState('')
  const q = useSettlements(master || undefined)
  const name = (id: string) => people.data?.masterById.get(id)?.profile.full_name ?? '—'
  const del = async (s: Settlement) => {
    if (!(await confirm({ title: t('common.delete') + '?', text: `${t(`fn.kindShort.${s.kind}`)} · ${name(s.master_id)} · ${fmtMoney(s.amount)}`, danger: true, confirm: t('common.delete') }))) return
    const { error } = await supabase.from('settlements').delete().eq('id', s.id)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['settlements'] }); qc.invalidateQueries({ queryKey: ['balances'] })
    toast.ok(t('common.deleted'))
  }
  return (
    <>
      <div className="filter-row">
        <Select value={master} onChange={(e) => setMaster(e.target.value)} aria-label={t('common.master')} wrapClass="fw-sel">
          <option value="">{t('common.all')}</option>
          {(people.data?.masters ?? []).map((m) => <option key={m.id} value={m.id}>{m.profile.full_name}</option>)}
        </Select>
      </div>
      <section className="card" style={{ padding: '6px 14px' }}>
        {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <SkRows n={5} /> : (q.data ?? []).length === 0 ? <Empty title={t('fn.noSettlements')} /> : (
          <div className="list">
            {q.data!.map((s: Settlement) => (
              <div key={s.id} className="list-row">
                <span className={`tag ${s.kind === 'handover' ? 'ok' : s.kind === 'payout' ? 'kobalt' : ''}`}>{t(`fn.kindShort.${s.kind}`)}</span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="strong ellipsis">{name(s.master_id)}</div>
                  <div className="xs muted ellipsis">{fmtDateTime(s.created_at, lang)}{s.method ? ` · ${t(`fn.method.${s.method}`)}` : ''}{s.note ? ` · ${s.note}` : ''}</div>
                </div>
                <span className="strong num nowrap">{fmtMoney(s.amount, { sign: s.kind === 'correction' })}</span>
                <button className="icon-btn plain sm" aria-label={t('common.delete')} onClick={() => del(s)}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  )
}

export type { JobReport }
