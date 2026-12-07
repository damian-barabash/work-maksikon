import { motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { Download, FileUp, Mail, Plus, RefreshCw, Send, Trash2, UserPlus } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtDateTime } from '../lib/format'
import { callFn, supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { signedUrl, useGeo, useOutbox, usePeople, useSettings } from '../lib/queries'
import { isPdf, safeName } from '../lib/image'
import { useIsMobile } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Input, Select, TagInput } from '../ui/Field'
import { Avatar, Empty, ErrorBox, PillTabs, SkRows, StripeLoader, Switch } from '../ui/misc'
import { useConfirm } from '../ui/Confirm'
import { useToast } from '../ui/Toast'
import { UserCreateSheet } from './UserCreate'
import { setActive } from './MasterDetail'
import { DAY_KEYS, type City, type DayKey, type Role, type Settings as S } from '../lib/types'

type Tab = 'company' | 'hours' | 'pricing' | 'notify' | 'areas' | 'contract' | 'users' | 'outbox'
const TABS: Tab[] = ['company', 'hours', 'pricing', 'notify', 'areas', 'contract', 'users', 'outbox']
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export default function Settings() {
  const { t, lang } = useT()
  const mobile = useIsMobile()
  const [sp, setSp] = useSearchParams()
  const tab = (sp.get('tab') ?? 'company') as Tab
  const s = useSettings()
  return (
    <>
      {!mobile && <div className="page-head"><div><h1>{t('st.title')}</h1><p className="sub">{t('st.sub')}</p></div>
        {s.data && <span className="xs muted">{t('st.lastUpdated', { date: fmtDateTime(s.data.updated_at, lang) })}</span>}</div>}
      <div style={{ overflowX: 'auto' }}>
        <PillTabs value={tab} onChange={(v) => setSp(v === 'company' ? {} : { tab: v }, { replace: true })} items={TABS.map((x) => ({ id: x, label: t(`st.tab.${x}`) }))} />
      </div>
      {s.isError ? <ErrorBox error={s.error} onRetry={() => s.refetch()} /> : !s.data ? <StripeLoader /> : (
        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
          {tab === 'company' && <CompanyTab s={s.data} />}
          {tab === 'hours' && <HoursTab s={s.data} />}
          {tab === 'pricing' && <PricingTab s={s.data} />}
          {tab === 'notify' && <NotifyTab s={s.data} />}
          {tab === 'areas' && <AreasTab />}
          {tab === 'contract' && <ContractTab s={s.data} />}
          {tab === 'users' && <UsersTab />}
          {tab === 'outbox' && <OutboxTab />}
        </motion.div>
      )}
    </>
  )
}

function useSaveSettings() {
  const qc = useQueryClient()
  const toast = useToast()
  const { t } = useT()
  const [busy, setBusy] = useState(false)
  const save = async (p: Partial<S>) => {
    setBusy(true)
    const { error } = await supabase.from('settings').update({ ...p, updated_at: new Date().toISOString() }).eq('id', 1)
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return false }
    qc.invalidateQueries({ queryKey: ['settings'] })
    toast.ok(t('common.changesSaved'))
    return true
  }
  return { save, busy }
}

function Panel({ title, hint, children, footer }: { title: string; hint?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="card col gap-16 st-panel">
      <div><h3 className="section-title" style={{ marginBottom: 4 }}>{title}</h3>{hint && <p className="small muted">{hint}</p>}</div>
      {children}
      {footer && <div className="row" style={{ justifyContent: 'flex-end', gap: 10 }}>{footer}</div>}
    </section>
  )
}

function CompanyTab({ s }: { s: S }) {
  const { t } = useT()
  const { save, busy } = useSaveSettings()
  const [f, setF] = useState({ ...s.company, phone: s.phone ?? '', email: s.email ?? '', site_url: s.site_url, panel_url: s.panel_url })
  const c = (k: keyof typeof f) => ({ value: f[k] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value }) })
  return (
    <Panel title={t('st.tab.company')} hint={t('st.publicHint')}
      footer={<Button variant="primary" loading={busy} onClick={() => save({ company: { name: f.name, street: f.street, postal: f.postal, city: f.city, nip: f.nip, regon: f.regon }, phone: f.phone.trim() || null, email: f.email.trim() || null, site_url: f.site_url.trim(), panel_url: f.panel_url.trim() })}>{t('common.save')}</Button>}>
      <Input label={t('st.companyName')} {...c('name')} />
      <div className="grid-3">
        <Input label={t('st.street')} {...c('street')} wrapClass="span-2" />
        <Input label={t('common.postal')} {...c('postal')} />
      </div>
      <div className="grid-3">
        <Input label={t('common.city')} {...c('city')} />
        <Input label={t('st.nip')} {...c('nip')} />
        <Input label={t('st.regon')} {...c('regon')} />
      </div>
      <div className="grid-2">
        <Input label={t('st.publicPhone')} type="tel" {...c('phone')} />
        <Input label={t('st.publicEmail')} type="email" {...c('email')} />
        <Input label={t('st.siteUrl')} {...c('site_url')} />
        <Input label={t('st.panelUrl')} {...c('panel_url')} />
      </div>
    </Panel>
  )
}

const TIMES = Array.from({ length: 37 }, (_, i) => `${String(5 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)

function HoursTab({ s }: { s: S }) {
  const { t } = useT()
  const { save, busy } = useSaveSettings()
  const [h, setH] = useState(s.office_hours)
  const [cb, setCb] = useState(String(s.callback_minutes))
  const set = (k: DayKey, v: [string, string] | null) => setH({ ...h, [k]: v })
  const bad = DAY_KEYS.some((k) => h[k] && h[k]![0] >= h[k]![1])
  return (
    <Panel title={t('st.officeHours')} hint={t('st.officeHoursHint')}
      footer={<Button variant="primary" loading={busy} disabled={bad} onClick={() => save({ office_hours: h, callback_minutes: Math.max(1, parseInt(cb, 10) || 30) })}>{t('common.save')}</Button>}>
      <div className="col gap-6">
        {DAY_KEYS.map((k) => {
          const v = h[k]
          return (
            <div key={k} className={`hours-row${v && v[0] >= v[1] ? ' bad' : ''}`}>
              <span className="strong" style={{ width: 110 }}>{t(`day.${k}`)}</span>
              <Switch checked={!!v} onChange={(on) => set(k, on ? ['08:00', '20:00'] : null)} />
              {v ? (
                <div className="row gap-6">
                  <select className="select sm" value={v[0]} onChange={(e) => set(k, [e.target.value, v[1]])} aria-label={t('common.from')}>{TIMES.map((x) => <option key={x}>{x}</option>)}</select>
                  <span>–</span>
                  <select className="select sm" value={v[1]} onChange={(e) => set(k, [v[0], e.target.value])} aria-label={t('common.to')}>{TIMES.map((x) => <option key={x}>{x}</option>)}</select>
                </div>
              ) : <span className="muted small">{t('st.closed')}</span>}
            </div>
          )
        })}
      </div>
      <Input label={t('st.callback')} inputMode="numeric" value={cb} onChange={(e) => setCb(e.target.value.replace(/\D/g, ''))} wrapClass="w-240" />
    </Panel>
  )
}

function PricingTab({ s }: { s: S }) {
  const { t } = useT()
  const { save, busy } = useSaveSettings()
  const [f, setF] = useState({ pct: String(s.default_commission_pct), travel: String(s.travel_fee), spread: String(s.estimate_spread_pct), ai: s.ai_enabled, daily: String(s.ai_daily_limit), ip: String(s.ai_ip_hourly_limit) })
  const n = (v: string) => Number(v.replace(',', '.'))
  const valid = [f.pct, f.travel, f.spread, f.daily, f.ip].every((v) => v !== '' && Number.isFinite(n(v)) && n(v) >= 0) && n(f.pct) <= 100
  return (
    <div className="two-col">
      <Panel title={t('st.tab.pricing')}>
        <Input label={t('st.commission')} inputMode="decimal" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value })} />
        <Input label={t('st.travelFee')} inputMode="decimal" value={f.travel} onChange={(e) => setF({ ...f, travel: e.target.value })} />
        <Input label={t('st.spread')} hint={t('st.spreadHint')} inputMode="decimal" value={f.spread} onChange={(e) => setF({ ...f, spread: e.target.value })} />
      </Panel>
      <Panel title="AI" footer={<Button variant="primary" loading={busy} disabled={!valid} onClick={() => save({ default_commission_pct: n(f.pct), travel_fee: n(f.travel), estimate_spread_pct: n(f.spread), ai_enabled: f.ai, ai_daily_limit: Math.round(n(f.daily)), ai_ip_hourly_limit: Math.round(n(f.ip)) })}>{t('common.save')}</Button>}>
        <Switch checked={f.ai} onChange={(v) => setF({ ...f, ai: v })} label={t('st.aiEnabled')} hint={t('st.aiEnabledHint')} />
        <div className="grid-2">
          <Input label={t('st.aiDaily')} inputMode="numeric" value={f.daily} onChange={(e) => setF({ ...f, daily: e.target.value.replace(/\D/g, '') })} />
          <Input label={t('st.aiIp')} inputMode="numeric" value={f.ip} onChange={(e) => setF({ ...f, ip: e.target.value.replace(/\D/g, '') })} />
        </div>
      </Panel>
    </div>
  )
}

function TestMailsButton() {
  const { t } = useT()
  const toast = useToast()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const run = async () => {
    setBusy(true)
    try {
      const r = await callFn<{ queued: number }>('mailer', { action: 'test', lang: 'pl' })
      toast.ok(t('st.testSent'), `${r.queued}`)
      qc.invalidateQueries({ queryKey: ['outbox'] })
    } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(false) }
  }
  return <Button variant="soft" icon={<Send />} loading={busy} onClick={run}>{t('st.testMails')}</Button>
}

function NotifyTab({ s }: { s: S }) {
  const { t } = useT()
  const { profile } = useAuth()
  const { save, busy } = useSaveSettings()
  const [emails, setEmails] = useState(s.notify_emails)
  return (
    <div className="two-col">
      <Panel title={t('st.notifyEmails')} hint={t('st.notifyHint')} footer={<Button variant="primary" loading={busy} onClick={() => save({ notify_emails: emails })}>{t('common.save')}</Button>}>
        <TagInput value={emails} onChange={setEmails} placeholder="biuro@maksikon.pl" validate={(x) => EMAIL_RE.test(x)} />
      </Panel>
      <Panel title={t('st.testMails')} hint={<>{t('st.testMailsHint')} <span className="strong">{profile?.email}</span></>}>
        <div><TestMailsButton /></div>
      </Panel>
    </div>
  )
}

function AreasTab() {
  const { t } = useT()
  const geo = useGeo()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [newCity, setNewCity] = useState('')
  const [newKind, setNewKind] = useState<City['kind']>('city')
  const [newDist, setNewDist] = useState<Record<string, string>>({})
  const slug = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  const run = async (p: PromiseLike<{ error: unknown }>, ok?: string) => {
    const { error } = await p
    if (error) { toast.err(t(errKey(error))); return false }
    qc.invalidateQueries({ queryKey: ['geo'] }); if (ok) toast.ok(ok)
    return true
  }
  const addCity = async () => {
    const n = newCity.trim(); if (!n) return
    if (await run(supabase.from('cities').insert({ name: n, slug: slug(n), kind: newKind, sort: (geo.data?.cities.length ?? 0) * 10 }), t('common.saved'))) setNewCity('')
  }
  const addDist = async (c: City) => {
    const n = (newDist[c.id] ?? '').trim(); if (!n) return
    if (await run(supabase.from('districts').insert({ city_id: c.id, name: n, slug: slug(n), sort: 999 }))) setNewDist({ ...newDist, [c.id]: '' })
  }
  if (geo.isLoading) return <SkRows n={4} />
  return (
    <div className="col gap-16">
      <Panel title={t('st.cities')}>
        <div className="row-wrap">
          <input className="input" style={{ flex: '1 1 200px', maxWidth: 320 }} value={newCity} onChange={(e) => setNewCity(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addCity()} placeholder={t('st.addCity')} aria-label={t('st.addCity')} />
          <PillTabs size="sm" sunk value={newKind} onChange={setNewKind} items={[{ id: 'city', label: t('st.kind.city') }, { id: 'suburb', label: t('st.kind.suburb') }]} />
          <Button variant="dark" icon={<Plus />} onClick={addCity} disabled={!newCity.trim()}>{t('common.add')}</Button>
        </div>
      </Panel>
      <div className="bal-grid">
        {(geo.data?.cities ?? []).map((c) => {
          const ds = (geo.data?.districts ?? []).filter((d) => d.city_id === c.id)
          return (
            <section key={c.id} className={`card col gap-12${c.is_active ? '' : ' dim'}`}>
              <div className="spread">
                <div><div className="strong" style={{ fontSize: 18 }}>{c.name}</div><div className="xs muted">{t(`st.kind.${c.kind}`)} · {t('st.districtsN', { n: ds.length })}</div></div>
                <div className="row gap-6">
                  <Switch checked={c.is_active} onChange={(v) => run(supabase.from('cities').update({ is_active: v }).eq('id', c.id))} label={<span className="sr-only">{t('common.active')}</span>} />
                  <button className="icon-btn plain sm" aria-label={t('common.delete')} onClick={async () => { if (await confirm({ title: t('st.deleteCity', { name: c.name }), danger: true, confirm: t('common.delete') })) run(supabase.from('cities').delete().eq('id', c.id), t('common.deleted')) }}><Trash2 size={16} /></button>
                </div>
              </div>
              <div className="row-wrap">
                {ds.map((d) => (
                  <span key={d.id} className={`tag dist-tag${d.is_active ? '' : ' off'}`}>
                    <button onClick={() => run(supabase.from('districts').update({ is_active: !d.is_active }).eq('id', d.id))} title={d.is_active ? t('common.active') : t('common.inactive')}>{d.name}</button>
                    <button aria-label={`${t('common.delete')} ${d.name}`} onClick={() => run(supabase.from('districts').delete().eq('id', d.id))}>×</button>
                  </span>
                ))}
              </div>
              <div className="row gap-6">
                <input className="input sm" value={newDist[c.id] ?? ''} onChange={(e) => setNewDist({ ...newDist, [c.id]: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && addDist(c)} placeholder={t('st.addDistrict')} aria-label={t('st.addDistrict')} />
                <Button size="sm" variant="soft" icon={<Plus />} onClick={() => addDist(c)} aria-label={t('st.addDistrict')} />
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}

function ContractTab({ s }: { s: S }) {
  const { t } = useT()
  const toast = useToast()
  const qc = useQueryClient()
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const upload = async (f?: File) => {
    if (!f) return
    if (!isPdf(f)) { toast.err(t('err.file_type')); return }
    if (f.size > 15 * 1024 * 1024) { toast.err(t('err.file_too_big', { mb: 15 })); return }
    setBusy(true)
    try {
      const path = `template/${Date.now()}-${safeName(f.name)}`
      const up = await supabase.storage.from('contracts').upload(path, f, { contentType: 'application/pdf' })
      if (up.error) throw up.error
      const { error } = await supabase.from('settings').update({ contract_template_path: path, updated_at: new Date().toISOString() }).eq('id', 1)
      if (error) throw error
      qc.invalidateQueries({ queryKey: ['settings'] })
      toast.ok(t('st.contractUploaded'))
    } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(false) }
  }
  const open = async () => { if (s.contract_template_path) { const u = await signedUrl('contracts', s.contract_template_path, 600); if (u) window.open(u, '_blank', 'noopener') } }
  return (
    <Panel title={t('st.contractTemplate')} hint={t('st.contractHint')}>
      {s.contract_template_path ? (
        <button className="file-row" onClick={open}><Download size={18} /><span className="ellipsis">{s.contract_template_path.split('/').pop()}</span></button>
      ) : <div className="alert warn">{t('st.contractNone')}</div>}
      <input ref={file} type="file" accept="application/pdf" hidden onChange={(e) => { upload(e.target.files?.[0]); e.target.value = '' }} />
      <div><Button variant="primary" icon={<FileUp />} loading={busy} onClick={() => file.current?.click()}>{s.contract_template_path ? t('st.contractReplace') : t('common.upload')}</Button></div>
    </Panel>
  )
}

function UsersTab() {
  const { t } = useT()
  const { profile: me } = useAuth()
  const people = usePeople()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [create, setCreate] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [filter, setFilter] = useState<'staff' | 'all'>('staff')
  const list = (people.data?.profiles ?? []).filter((p) => filter === 'all' || p.role !== 'master')
  const role = async (id: string, r: Role) => {
    setBusy(id)
    try { await callFn('users', { action: 'update', id, role: r }); qc.invalidateQueries({ queryKey: ['people'] }); toast.ok(t('st.roleChanged')) }
    catch (e) { toast.err(t(errKey(e))) } finally { setBusy(null) }
  }
  const toggle = async (id: string, name: string, active: boolean) => {
    if (!active && !(await confirm({ title: t('ms.deactivateTitle', { name }), text: t('ms.deactivateText'), danger: true, confirm: t('ms.deactivate') }))) return
    setBusy(id)
    try { await setActive(id, active); qc.invalidateQueries({ queryKey: ['people'] }); toast.ok(active ? t('ms.activated') : t('ms.deactivated')) }
    catch (e) { toast.err(t(errKey(e))) } finally { setBusy(null) }
  }
  const invite = async (id: string) => {
    setBusy(id)
    try { await callFn('users', { action: 'invite', id }); toast.ok(t('ms.inviteSent')) } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(null) }
  }
  return (
    <section className="card">
      <div className="spread" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <PillTabs size="sm" sunk value={filter} onChange={setFilter} items={[{ id: 'staff', label: t('st.users') }, { id: 'all', label: t('common.all') }]} />
        <Button variant="dark" icon={<UserPlus />} onClick={() => setCreate(true)}>{t('st.addUser')}</Button>
      </div>
      {people.isLoading ? <SkRows n={4} /> : list.length === 0 ? <Empty title={t('common.noData')} /> : (
        <div className="list">
          {list.map((p) => (
            <div key={p.id} className={`list-row${p.is_active ? '' : ' dim'}`} style={{ flexWrap: 'wrap' }}>
              <Avatar name={p.full_name} url={p.avatar_url} />
              <div className="grow" style={{ minWidth: 160 }}>
                <div className="strong">{p.full_name || '—'} {p.id === me?.id && <span className="tag xs">{t('st.you')}</span>} {!p.is_active && <span className="tag danger xs">{t('common.inactive')}</span>}</div>
                <div className="xs muted ellipsis">{p.email}</div>
              </div>
              <Select value={p.role} disabled={p.id === me?.id || busy === p.id} onChange={(e) => role(p.id, e.target.value as Role)} aria-label={t('st.changeRole')} wrapClass="w-160">
                {(['admin', 'manager', 'master'] as Role[]).map((r) => <option key={r} value={r}>{t(`role.${r}`)}</option>)}
              </Select>
              {p.id !== me?.id && (
                <div className="row gap-6">
                  <button className="icon-btn plain sm" title={t('ms.resendInvite')} aria-label={t('ms.resendInvite')} onClick={() => invite(p.id)} disabled={busy === p.id}><Mail size={16} /></button>
                  <Switch checked={p.is_active} disabled={busy === p.id} onChange={(v) => toggle(p.id, p.full_name, v)} label={<span className="sr-only">{t('common.active')}</span>} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      <UserCreateSheet open={create} onClose={() => setCreate(false)} roles={['manager', 'admin', 'master']} />
    </section>
  )
}

function OutboxTab() {
  const { t, lang } = useT()
  const q = useOutbox()
  const [f, setF] = useState<'all' | 'failed'>('all')
  useEffect(() => { const i = setInterval(() => q.refetch(), 20_000); return () => clearInterval(i) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const rows = (q.data ?? []).filter((r) => f === 'all' || r.status === 'failed')
  const cls = { queued: '', sending: 'kobalt', sent: 'ok', failed: 'danger', skipped: 'warn' } as const
  return (
    <section className="card">
      <div className="spread" style={{ marginBottom: 12, flexWrap: 'wrap', gap: 10 }}>
        <PillTabs size="sm" sunk value={f} onChange={setF} items={[{ id: 'all', label: t('common.all') }, { id: 'failed', label: t('st.ob.failed'), count: (q.data ?? []).filter((r) => r.status === 'failed').length }]} />
        <div className="row-wrap"><TestMailsButton /><Button variant="white" icon={<RefreshCw />} loading={q.isFetching} onClick={() => q.refetch()}>{t('st.refresh')}</Button></div>
      </div>
      {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <SkRows n={6} /> : rows.length === 0 ? <Empty title={t('st.outboxEmpty')} /> : (
        <div className="list">
          {rows.map((r) => (
            <div key={r.id} className="list-row">
              <span className={`tag ${cls[r.status]}`} style={{ minWidth: 86, justifyContent: 'center' }}>{t(`st.ob.${r.status}`)}</span>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="strong ellipsis">{r.template} <span className="xs muted">{r.lang.toUpperCase()}</span></div>
                <div className="xs muted ellipsis">{r.to_email}{r.error ? ` · ${r.error}` : ''}</div>
              </div>
              <div className="xs muted nowrap" style={{ textAlign: 'right' }}>{fmtDateTime(r.sent_at ?? r.created_at, lang)}{r.attempts > 1 && <div>{t('st.attempts')}: {r.attempts}</div>}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

