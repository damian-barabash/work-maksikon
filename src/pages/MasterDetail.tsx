import { AnimatePresence, motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, ExternalLink, FileSignature, Mail, Phone, RotateCcw, Send, Star, Trash2, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../lib/auth'
import { pickL, useT } from '../lib/i18n'
import { fmtDate, fmtDateTime, telHref } from '../lib/format'
import { callFn, supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { signedUrl, useCatalog, useGeo, usePeople, useSchedules, useSettings, useTickets } from '../lib/queries'
import { addDays, todayW, weekStartOf } from '../lib/time'
import { Button } from '../ui/Button'
import { ChipSelect, Field, Input, Select, TagInput, Textarea } from '../ui/Field'
import { Avatar, Empty, PillTabs, StatusBadge, PageLoader, Switch } from '../ui/misc'
import { ScheduleEditor, emptyWeek, invalidDays, normalizeWeek } from '../ui/ScheduleEditor'
import { useConfirm } from '../ui/Confirm'
import { useToast } from '../ui/Toast'
import { verificationStep } from './Masters'
import { deleteUser } from '../lib/users'
import { TRADES, type Lang, type MasterFull, type Trade, type WeekDays } from '../lib/types'

type Tab = 'profile' | 'contract' | 'schedule' | 'stats' | 'account'
export const LANG_OPTS = ['pl', 'en', 'ru', 'uk', 'de']
const LANG_LABEL: Record<string, string> = { pl: 'Polski', en: 'English', ru: 'Русский', uk: 'Українська', de: 'Deutsch' }

export default function MasterDetail() {
  const { id } = useParams()
  const { t, lang } = useT()
  const { isAdmin } = useAuth()
  const people = usePeople()
  const [sp, setSp] = useSearchParams()
  const tab = (sp.get('tab') ?? 'profile') as Tab
  const m = id ? people.data?.masterById.get(id) : undefined
  if (people.isLoading) return <PageLoader />
  if (!m) return <div className="card"><Empty title={t('ms.notFound')} action={<Link className="btn btn-dark" to="/fachowcy">{t('common.back')}</Link>} /></div>
  const steps = verificationStep(m)
  return (
    <>
      <div className="page-head">
        <div className="md-head">
          <Link to="/fachowcy" className="icon-btn" aria-label={t('common.back')}><ArrowLeft /></Link>
          <Avatar size="lg" name={m.profile.full_name} url={m.profile.avatar_url} />
          <div>
            <h1>{m.profile.full_name || m.profile.email}</h1>
            <div className="row-wrap mt-4">
              {m.verified_at ? <span className="tag ok"><Check />{t('ms.verified')}</span> : <span className="tag">{t('ms.step', { n: steps.filter(Boolean).length })}</span>}
              <span className={`tag ${m.contract_status === 'approved' ? 'ok' : m.contract_status === 'pending' ? 'kobalt' : m.contract_status === 'rejected' ? 'danger' : ''}`}>{t(`ms.contract.${m.contract_status}`)}</span>
              {!m.profile.is_active && <span className="tag danger">{t('common.inactive')}</span>}
              <span className="xs muted">{t('ms.since', { date: fmtDate(m.created_at, lang, { day: 'numeric', month: 'long', year: 'numeric' }) })}</span>
            </div>
          </div>
        </div>
        <div className="actions">
          {m.profile.phone && <a className="btn btn-white" href={telHref(m.profile.phone)}><Phone size={17} />{m.profile.phone}</a>}
          {m.profile.email && <a className="btn btn-white hide-mobile" href={`mailto:${m.profile.email}`}><Mail size={17} />{m.profile.email}</a>}
        </div>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <PillTabs value={tab} onChange={(v) => setSp({ tab: v }, { replace: true })}
          items={[
            { id: 'profile', label: t('ms.tabProfile') },
            { id: 'contract', label: t('ms.tabContract'), count: m.contract_status === 'pending' ? 1 : undefined },
            { id: 'schedule', label: t('ms.tabSchedule') },
            { id: 'stats', label: t('ms.tabStats') },
            ...(isAdmin ? [{ id: 'account' as Tab, label: t('ms.tabAccount') }] : []),
          ]} />
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }}>
          {tab === 'profile' && <ProfileTab m={m} />}
          {tab === 'contract' && <ContractTab m={m} />}
          {tab === 'schedule' && <ScheduleTab m={m} />}
          {tab === 'stats' && <StatsTab m={m} />}
          {tab === 'account' && isAdmin && <AccountTab m={m} />}
        </motion.div>
      </AnimatePresence>
    </>
  )
}

function ProfileTab({ m }: { m: MasterFull }) {
  const { t, lang } = useT()
  const { isAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const catalog = useCatalog()
  const geo = useGeo()
  const settings = useSettings()
  const init = () => ({
    full_name: m.profile.full_name, phone: m.profile.phone ?? '',
    title: { pl: m.title.pl ?? '', en: m.title.en ?? '', ru: m.title.ru ?? '' }, bio: { pl: m.bio.pl ?? '', en: m.bio.en ?? '', ru: m.bio.ru ?? '' },
    trades: m.trades, category_ids: m.category_ids, qualifications: m.qualifications, experience_years: m.experience_years?.toString() ?? '',
    languages: m.languages, district_ids: m.district_ids, employment: m.employment ?? '', is_public: m.is_public,
    commission_pct: m.commission_pct?.toString() ?? '',
  })
  const [f, setF] = useState(init)
  const [busy, setBusy] = useState(false)
  const [bioLang, setBioLang] = useState<Lang>('pl')
  useEffect(() => { setF(init()) }, [m]) // eslint-disable-line react-hooks/exhaustive-deps
  const cats = (catalog.data?.categories ?? []).filter((c) => c.is_active && (f.trades.length === 0 || f.trades.includes(c.trade)))

  const save = async () => {
    setBusy(true)
    try {
      const pct = f.commission_pct.trim() === '' ? null : Number(f.commission_pct.replace(',', '.'))
      if (pct !== null && (!Number.isFinite(pct) || pct < 0 || pct > 100)) throw new Error('validation')
      const mp: Record<string, unknown> = {
        title: f.title, bio: f.bio, trades: f.trades, category_ids: f.category_ids, qualifications: f.qualifications,
        experience_years: f.experience_years ? Number(f.experience_years) : null, languages: f.languages, district_ids: f.district_ids,
        employment: f.employment || null, is_public: f.is_public,
      }
      if (isAdmin) mp.commission_pct = pct
      const a = await supabase.from('masters').update(mp).eq('id', m.id)
      if (a.error) throw a.error
      if (f.full_name !== m.profile.full_name || f.phone !== (m.profile.phone ?? '')) {
        const b = await supabase.from('profiles').update({ full_name: f.full_name.trim(), phone: f.phone.trim() || null }).eq('id', m.id)
        if (b.error) throw b.error
      }
      qc.invalidateQueries({ queryKey: ['people'] })
      toast.ok(t('common.changesSaved'))
    } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(false) }
  }

  return (
    <div className="two-col">
      <section className="card col gap-16">
        <h3 className="section-title">{t('ms.tabProfile')}</h3>
        <div className="grid-2">
          <Input label={t('common.name')} value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} />
          <Input label={t('common.phone')} type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </div>
        <div className="col gap-6">
          <div className="spread"><span className="field-label">{t('ms.titleField')} / {t('ms.bio')}</span>
            <PillTabs size="sm" sunk value={bioLang} onChange={setBioLang} items={(['pl', 'en', 'ru'] as Lang[]).map((l) => ({ id: l, label: l.toUpperCase() }))} /></div>
          <input className="input" value={f.title[bioLang]} onChange={(e) => setF({ ...f, title: { ...f.title, [bioLang]: e.target.value } })} placeholder={t('ms.titleField')} aria-label={t('ms.titleField')} />
          <textarea className="textarea" rows={4} value={f.bio[bioLang]} onChange={(e) => setF({ ...f, bio: { ...f.bio, [bioLang]: e.target.value } })} placeholder={t('ms.bio')} aria-label={t('ms.bio')} />
        </div>
        <ChipSelect label={t('ms.trades')} value={f.trades} onChange={(v) => setF({ ...f, trades: v as Trade[] })} options={TRADES.map((x) => ({ id: x, label: t(`trade.${x}`) }))} />
        <ChipSelect label={t('ms.categories')} value={f.category_ids} onChange={(v) => setF({ ...f, category_ids: v })} options={cats.map((c) => ({ id: c.id, label: pickL(c.name, lang) }))} />
        <TagInput label={t('ms.qualifications')} value={f.qualifications} onChange={(v) => setF({ ...f, qualifications: v })} placeholder={t('ms.qualificationsPh')} />
      </section>
      <section className="card col gap-16">
        <div className="grid-2">
          <Input label={t('ms.experience')} inputMode="numeric" value={f.experience_years} onChange={(e) => setF({ ...f, experience_years: e.target.value.replace(/\D/g, '') })} />
          <Select label={t('ms.employment')} value={f.employment} onChange={(e) => setF({ ...f, employment: e.target.value })}>
            <option value="">—</option><option value="b2b">{t('ms.b2b')}</option><option value="zlecenie">{t('ms.zlecenie')}</option>
          </Select>
        </div>
        <ChipSelect label={t('ms.languages')} value={f.languages} onChange={(v) => setF({ ...f, languages: v })} options={LANG_OPTS.map((l) => ({ id: l, label: LANG_LABEL[l] }))} />
        <Field label={t('ms.districts')}>
          <div className="col gap-6">
            {(geo.data?.cities ?? []).filter((c) => c.is_active).map((c) => {
              const ds = (geo.data?.districts ?? []).filter((d) => d.city_id === c.id && d.is_active)
              if (!ds.length) return null
              const allOn = ds.every((d) => f.district_ids.includes(d.id))
              return (
                <details key={c.id} className="dist-group">
                  <summary><span className="strong">{c.name}</span><span className="xs muted">{ds.filter((d) => f.district_ids.includes(d.id)).length}/{ds.length}</span>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => { e.preventDefault(); setF({ ...f, district_ids: allOn ? f.district_ids.filter((x) => !ds.some((d) => d.id === x)) : [...new Set([...f.district_ids, ...ds.map((d) => d.id)])] }) }}>{allOn ? t('common.clear') : t('common.all')}</button>
                  </summary>
                  <div className="row-wrap mt-8">
                    {ds.map((d) => {
                      const on = f.district_ids.includes(d.id)
                      return <button key={d.id} type="button" className="chip" aria-pressed={on} onClick={() => setF({ ...f, district_ids: on ? f.district_ids.filter((x) => x !== d.id) : [...f.district_ids, d.id] })}>{d.name}</button>
                    })}
                  </div>
                </details>
              )
            })}
          </div>
        </Field>
        <Switch checked={f.is_public} onChange={(v) => setF({ ...f, is_public: v })} label={t('ms.isPublic')} hint={t('ms.isPublicHint')} />
        {isAdmin && (
          <Field label={t('ms.commission')} hint={t('ms.commissionHint', { pct: settings.data?.default_commission_pct ?? 25 })}>
            <div className="input-group" style={{ maxWidth: 200 }}><input className="input" inputMode="decimal" value={f.commission_pct} onChange={(e) => setF({ ...f, commission_pct: e.target.value })} placeholder={String(settings.data?.default_commission_pct ?? '')} /><span className="suffix">%</span></div>
          </Field>
        )}
        <div className="row" style={{ justifyContent: 'flex-end', gap: 10 }}>
          <Button variant="soft" onClick={() => setF(init())}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} onClick={save}>{t('common.save')}</Button>
        </div>
      </section>
    </div>
  )
}

function ContractTab({ m }: { m: MasterFull }) {
  const { t, lang } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [busy, setBusy] = useState<'a' | 'r' | null>(null)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => { setUrl(null); if (m.contract_path) signedUrl('contracts', m.contract_path, 1800).then(setUrl) }, [m.contract_path])
  const isPdf = m.contract_path?.toLowerCase().endsWith('.pdf')

  const review = async (approve: boolean) => {
    let reason: string | null = null
    if (!approve) {
      const r = await confirm({ title: t('ms.rejectTitle'), text: t('ms.rejectText'), danger: true, confirm: t('ms.reject'), input: { label: t('common.reason'), placeholder: t('ms.rejectPh'), required: true, multiline: true } })
      if (!r) return
      reason = r
    }
    setBusy(approve ? 'a' : 'r')
    const { error } = await supabase.rpc('review_contract', { p_master: m.id, p_approve: approve, p_reason: reason })
    setBusy(null)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['people'] })
    toast.ok(approve ? t('ms.approved') : t('ms.rejected'))
  }

  return (
    <section className="card col gap-16">
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <h3 className="section-title" style={{ margin: 0 }}>{t('ms.tabContract')}</h3>
        <span className={`tag ${m.contract_status === 'approved' ? 'ok' : m.contract_status === 'pending' ? 'kobalt' : m.contract_status === 'rejected' ? 'danger' : ''}`}><FileSignature />{t(`ms.contract.${m.contract_status}`)}</span>
      </div>
      {!m.contract_path ? <Empty title={t('ms.noContract')} /> : (
        <>
          {m.contract_status === 'rejected' && m.contract_reject_reason && <div className="alert danger"><X />{t('common.reason')}: {m.contract_reject_reason}</div>}
          {m.contract_reviewed_at && <p className="xs muted">{fmtDateTime(m.contract_reviewed_at, lang)}</p>}
          <div className="contract-view">
            {!url ? <PageLoader /> : isPdf ? <iframe src={url} title={t('ms.openContract')} /> : <img src={url} alt={t('ms.openContract')} />}
          </div>
          <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
            {url && <a className="btn btn-white" href={url} target="_blank" rel="noreferrer"><ExternalLink size={17} />{t('ms.openContract')}</a>}
            <div className="row-wrap">
              {m.contract_status !== 'rejected' && <Button variant="danger" icon={<X />} loading={busy === 'r'} onClick={() => review(false)}>{t('ms.reject')}</Button>}
              {m.contract_status !== 'approved' && <Button variant="ok" icon={<Check />} loading={busy === 'a'} onClick={() => review(true)}>{t('ms.approve')}</Button>}
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function ScheduleTab({ m }: { m: MasterFull }) {
  const { t, lang } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const today = todayW()
  const cur = weekStartOf(today)
  const [ws, setWs] = useState(cur)
  const sched = useSchedules(addDays(cur, -7), addDays(cur, 7), m.id)
  const row = sched.data?.find((s) => s.week_start === ws)
  const prev = sched.data?.find((s) => s.week_start === addDays(ws, -7))
  const [w, setW] = useState<WeekDays>(emptyWeek())
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { setW(normalizeWeek(row?.days)); setNote(row?.note ?? '') }, [row, ws])

  const save = async () => {
    if (invalidDays(w).length) { toast.err(t('sc.invalid')); return }
    setBusy(true)
    const { error } = await supabase.from('schedules').upsert({ master_id: m.id, week_start: ws, days: w, note: note.trim() || null }, { onConflict: 'master_id,week_start' })
    setBusy(false)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['schedules'] })
    toast.ok(t('sc.submitted'))
  }
  return (
    <section className="card col gap-16">
      <div className="spread" style={{ flexWrap: 'wrap' }}>
        <PillTabs value={ws} onChange={setWs} items={[{ id: cur, label: t('common.thisWeek') }, { id: addDays(cur, 7), label: t('common.nextWeek') }]} />
        <span className="small muted">{row ? t('sc.submittedAt', { date: fmtDateTime(row.submitted_at, lang) }) : <span className="tag warn">{t('sc.notFilled')}</span>}</span>
      </div>
      <div className="alert info small">{t('sc.staffEditNote')}</div>
      {sched.isLoading ? <PageLoader /> : <ScheduleEditor value={w} onChange={setW} weekStart={ws} lastWeek={prev ? prev.days : null} />}
      <Textarea label={t('sc.note')} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
      <div className="row" style={{ justifyContent: 'flex-end' }}><Button variant="primary" loading={busy} onClick={save}>{t('common.save')}</Button></div>
    </section>
  )
}

function StatsTab({ m }: { m: MasterFull }) {
  const { t, lang } = useT()
  const nav = useNavigate()
  const tickets = useTickets(365)
  const mine = useMemo(() => (tickets.data ?? []).filter((x) => x.master_id === m.id), [tickets.data, m.id])
  const open = mine.filter((x) => !['done', 'cancelled'].includes(x.status)).length
  return (
    <div className="col gap-16">
      <div className="kpi-row">
        <div className="kpi"><div className="k-top">{t('ms.doneJobs')}</div><div className="k-val">{m.jobs_done}</div></div>
        <div className="kpi"><div className="k-top">{t('ms.openJobs')}</div><div className="k-val">{open}</div></div>
        <div className="kpi"><div className="k-top">{t('ms.rating')}</div><div className="k-val row gap-6">{m.rating_avg ? m.rating_avg.toFixed(2) : '—'}<Star size={22} style={{ color: 'var(--kobalt)' }} /></div><div className="k-foot">{t('ms.reviews', { n: m.rating_count })}</div></div>
      </div>
      <section className="card">
        <h3 className="section-title">{t('ms.recentJobs')}</h3>
        {mine.length === 0 ? <p className="muted small">{t('common.noData')}</p> : (
          <div className="list">
            {mine.slice(0, 20).map((x) => (
              <button key={x.id} className="list-row" onClick={() => nav(`/zlecenia/${x.id}`)}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="strong">{x.number}</div>
                  <div className="xs muted ellipsis">{x.description}</div>
                </div>
                <span className="xs muted nowrap">{x.scheduled_at ? fmtDateTime(x.scheduled_at, lang) : ''}</span>
                <StatusBadge status={x.status} />
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function AccountTab({ m }: { m: MasterFull }) {
  const { t } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const [busy, setBusy] = useState<string | null>(null)
  const invite = async () => {
    setBusy('i')
    try { await callFn('users', { action: 'invite', id: m.id }); toast.ok(t('ms.inviteSent')) } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(null) }
  }
  const toggle = async () => {
    const deactivate = m.profile.is_active
    if (deactivate && !(await confirm({ title: t('ms.deactivateTitle', { name: m.profile.full_name }), text: t('ms.deactivateText'), danger: true, confirm: t('ms.deactivate') }))) return
    setBusy('a')
    try {
      await setActive(m.id, !deactivate)
      qc.invalidateQueries({ queryKey: ['people'] })
      toast.ok(deactivate ? t('ms.deactivated') : t('ms.activated'))
    } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(null) }
  }
  const nav = useNavigate()
  const del = async () => {
    if (!(await deleteUser(m.id, m.profile.full_name, { confirm, t, setBusy, toastErr: (x) => toast.err(x) }))) return
    qc.invalidateQueries({ queryKey: ['people'] })
    toast.ok(t('st.userDeleted'))
    nav('/fachowcy')
  }
  return (
    <section className="card col gap-16" style={{ maxWidth: 640 }}>
      <dl className="kv">
        <dt>{t('common.email')}</dt><dd>{m.profile.email}</dd>
        <dt>{t('common.role')}</dt><dd>{t(`role.${m.profile.role}`)}</dd>
        <dt>{t('common.status')}</dt><dd>{m.profile.is_active ? <span className="tag ok">{t('common.active')}</span> : <span className="tag danger">{t('common.inactive')}</span>}</dd>
      </dl>
      <div className="row-wrap">
        <Button variant="soft" icon={<Send />} loading={busy === 'i'} onClick={invite}>{t('ms.resendInvite')}</Button>
        <Button variant={m.profile.is_active ? 'danger' : 'ok'} icon={m.profile.is_active ? <X /> : <RotateCcw />} loading={busy === 'a'} onClick={toggle}>{m.profile.is_active ? t('ms.deactivate') : t('ms.activate')}</Button>
        {!m.profile.deleted_at && <Button variant="danger" icon={<Trash2 />} loading={busy === m.id} onClick={del}>{t('st.deleteUser')}</Button>}
      </div>
    </section>
  )
}

/** activate/deactivate: Edge Function (also blocks the auth user); falls back to the profile flag (RLS: admin) */
export async function setActive(id: string, active: boolean) {
  try {
    await callFn('users', { action: 'update', id, is_active: active })
  } catch (e) {
    if ((e as Error).message !== 'fn_unavailable') throw e
    const { error } = await supabase.from('profiles').update({ is_active: active }).eq('id', id)
    if (error) throw error
  }
}
