import { motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { FileText, Mail, Phone, Search, UserPlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { useAuth } from '../lib/auth'
import { useT } from '../lib/i18n'
import { fmtDate, fmtDateTime, relTime, telHref } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { useApplications, useSignedUrls } from '../lib/queries'
import { useIsMobile } from '../lib/hooks'
import { useLive } from '../lib/realtime'
import { Button } from '../ui/Button'
import { Textarea } from '../ui/Field'
import { Empty, ErrorBox, PillTabs, SkRows } from '../ui/misc'
import { Sheet } from '../ui/Sheet'
import { useToast } from '../ui/Toast'
import { UserCreateSheet } from './UserCreate'
import { TRADES, type Application, type Trade } from '../lib/types'
import type { TFn } from '../lib/i18n'

const tradeL = (t: TFn, x: string) => (TRADES.includes(x as Trade) ? t(`trade.${x as Trade}`) : x)

const ST: Application['status'][] = ['new', 'contacted', 'interview', 'hired', 'rejected']
const ST_COLOR: Record<Application['status'], string> = { new: 'kobalt', contacted: '', interview: 'warn', hired: 'ok', rejected: 'danger' }

export default function Recruitment() {
  const { t, lang } = useT()
  const mobile = useIsMobile()
  const { id } = useParams()
  const nav = useNavigate()
  const q = useApplications()
  const { fresh } = useLive()
  const [sp, setSp] = useSearchParams()
  const f = sp.get('s') ?? 'open'
  const [search, setSearch] = useState('')
  const all = q.data ?? []
  const counts = useMemo(() => Object.fromEntries(ST.map((s) => [s, all.filter((a) => a.status === s).length])), [all])
  const list = all.filter((a) => {
    if (f === 'open' ? ['hired', 'rejected'].includes(a.status) : f !== 'all' && a.status !== f) return false
    const n = search.trim().toLowerCase()
    return !n || [a.full_name, a.email, a.phone, a.city, ...a.trades].filter(Boolean).join(' ').toLowerCase().includes(n)
  })
  return (
    <>
      {!mobile && <div className="page-head"><div><h1>{t('rc.title')}</h1><p className="sub">{t('rc.sub')}</p></div></div>}
      <div className="filter-row">
        <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
          <PillTabs value={f} onChange={(v) => setSp(v === 'open' ? {} : { s: v }, { replace: true })} items={[
            { id: 'open', label: t('tk.open'), count: counts.new },
            ...ST.map((s) => ({ id: s, label: t(`rc.st.${s}`) })),
            { id: 'all', label: t('common.all') },
          ]} />
        </div>
        <label className="input-group" style={{ flex: '1 1 220px', maxWidth: 360 }}>
          <Search /><input className="input" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('common.search')} aria-label={t('common.search')} />
        </label>
      </div>
      {q.isError ? <ErrorBox error={q.error} onRetry={() => q.refetch()} /> : q.isLoading ? <div className="card"><SkRows n={6} /></div> : list.length === 0 ? (
        <div className="card"><Empty title={t('rc.empty')} text={t('rc.emptyHint')} /></div>
      ) : (
        <div className="card" style={{ padding: '6px 10px' }}>
          <div className="list">
            {list.map((a, i) => (
              <motion.button key={a.id} layout className={`list-row${fresh.has(a.id) ? ' fresh' : ''}`} onClick={() => nav(`/rekrutacja/${a.id}`)} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.02 }}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row gap-6"><span className="strong">{a.full_name}</span>{a.status === 'new' && <span className="dot-new" aria-hidden />}</div>
                  <div className="xs muted ellipsis">{[a.trades.map((x) => tradeL(t, x)).join(', '), a.city, a.experience_years != null ? t('rc.years', { n: a.experience_years }) : null].filter(Boolean).join(' · ')}</div>
                </div>
                <span className="xs muted nowrap hide-mobile">{relTime(a.created_at, lang)}</span>
                <span className={`tag ${ST_COLOR[a.status]}`}>{t(`rc.st.${a.status}`)}</span>
              </motion.button>
            ))}
          </div>
        </div>
      )}
      <AppDrawer app={id ? all.find((a) => a.id === id) : undefined} loading={q.isLoading} onClose={() => nav('/rekrutacja' + (sp.toString() ? `?${sp}` : ''))} />
    </>
  )
}

function AppDrawer({ app, onClose }: { app?: Application; loading: boolean; onClose: () => void }) {
  const { t, lang } = useT()
  const { isAdmin } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const files = useSignedUrls('applications', app?.files ?? [])
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState<string | null>(null)
  const [create, setCreate] = useState(false)
  useEffect(() => { setNote(app?.office_note ?? '') }, [app?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const patch = async (p: Partial<Application>, key: string) => {
    if (!app) return
    setBusy(key)
    const snap = qc.getQueryData<Application[]>(['applications'])
    qc.setQueryData<Application[]>(['applications'], (l) => l?.map((a) => (a.id === app.id ? { ...a, ...p } : a)))
    const { error } = await supabase.from('applications').update(p).eq('id', app.id)
    setBusy(null)
    if (error) { qc.setQueryData(['applications'], snap); toast.err(t(errKey(error))); return false }
    return true
  }
  const yn = (v: boolean | null) => (v == null ? '—' : v ? t('common.yes') : t('common.no'))
  const rows: [string, string | null | undefined][] = app ? [
    [t('common.city'), [app.city, app.districts.join(', ')].filter(Boolean).join(' — ')],
    [t('ms.trades'), app.trades.map((x) => tradeL(t, x)).join(', ')],
    [t('rc.services'), app.services.join(', ')],
    [t('rc.experience'), app.experience_years != null ? t('rc.years', { n: app.experience_years }) : null],
    [t('ms.qualifications'), app.qualifications.join(', ')],
    [t('ms.employment'), app.employment.join(', ')],
    [t('rc.hasCar'), yn(app.has_car)],
    [t('rc.hasTools'), yn(app.has_tools)],
    [t('rc.workStatus'), app.work_status],
    [t('ms.languages'), app.languages.join(', ')],
    [t('rc.hours'), app.hours_per_week],
    [t('rc.start'), app.start_date ? fmtDate(app.start_date, lang, { day: 'numeric', month: 'long', year: 'numeric' }) : null],
  ] : []
  return (
    <Sheet open={!!app} onClose={onClose} variant="drawer" title={app?.full_name ?? ''}
      head={app && <p className="xs muted">{t('rc.applied', { date: fmtDateTime(app.created_at, lang) })}</p>}
      footer={app && (
        <>
          <Button variant="soft" loading={busy === 'note'} disabled={note === (app.office_note ?? '')} onClick={async () => { if (await patch({ office_note: note.trim() || null }, 'note')) toast.ok(t('common.saved')) }}>{t('common.save')}</Button>
          {isAdmin && app.status !== 'rejected' && <Button variant="primary" icon={<UserPlus />} onClick={() => setCreate(true)}>{t('rc.createAccount')}</Button>}
        </>
      )}>
      {app && (
        <div className="col gap-16">
          <div className="grid-2">
            <a className="btn btn-dark" href={telHref(app.phone)}><Phone size={17} />{app.phone}</a>
            <a className="btn btn-soft" href={`mailto:${app.email}`} style={{ minWidth: 0 }}><Mail size={17} /><span className="ellipsis">{app.email}</span></a>
          </div>
          <div className="col gap-6">
            <span className="field-label">{t('common.status')}</span>
            <div className="rc-pipe">
              {ST.map((s) => (
                <button key={s} className={`rc-st${app.status === s ? ' on ' + ST_COLOR[s] : ''}`} aria-pressed={app.status === s} disabled={busy === 'st'}
                  onClick={async () => { if (s !== app.status && (await patch({ status: s }, 'st'))) toast.ok(t('rc.statusSet', { s: t(`rc.st.${s}`) })) }}>
                  {t(`rc.st.${s}`)}
                </button>
              ))}
            </div>
          </div>
          <dl className="kv">{rows.filter(([, v]) => v).map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          {app.about && <div className="panel"><div className="xs muted strong mb-6">{t('rc.about')}</div><p style={{ whiteSpace: 'pre-wrap' }}>{app.about}</p></div>}
          <div className="col gap-6">
            <span className="field-label">{t('rc.files')}</span>
            {app.files.length === 0 ? <span className="small muted">{t('rc.noFiles')}</span> : (
              <div className="col gap-6">
                {(files.data ?? app.files.map((p) => ({ path: p, url: null }))).map((f) => (
                  <a key={f.path} className={`file-row${f.url ? '' : ' disabled'}`} href={f.url ?? undefined} target="_blank" rel="noreferrer">
                    <FileText size={18} /><span className="ellipsis">{f.path.split('/').pop()}</span>
                  </a>
                ))}
              </div>
            )}
          </div>
          <Textarea label={t('common.notes')} value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        </div>
      )}
      {app && (
        <UserCreateSheet open={create} onClose={() => setCreate(false)} roles={['master']}
          prefill={{ full_name: app.full_name, email: app.email, phone: app.phone, lang: app.lang }}
          onCreated={() => { patch({ status: 'hired' }, 'st') }} />
      )}
    </Sheet>
  )
}
