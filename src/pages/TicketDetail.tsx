import { AnimatePresence, motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import {
  Ban, CalendarClock, Check, Flame, Mail, PackageSearch, Play, Square, Trash2, MessageSquare, Navigation, Phone, RotateCcw, Sparkles, UserCheck, Wand2,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../lib/auth'
import { pickL, statusKey, useT } from '../lib/i18n'
import { fmtDateTime, fmtDay, fmtMoney, mapsHref, parseAmount, relTime, smsHref, telHref } from '../lib/format'
import { callFn, supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { jobPhotoUrl, livePrice, useCatalog, useGeo, usePeople, usePricePreview, useReport, useSettings, useSignedUrls, useTicket, useTicketEvents } from '../lib/queries'
import { fullAddress, ticketTrade } from '../lib/ticket'
import { addDays, todayW, warsawToIso, wDate, wTime } from '../lib/time'
import { isClientTyping } from '../lib/presence'
import { useNow } from '../lib/hooks'
import { Button } from '../ui/Button'
import { Field, Input, Select, Textarea } from '../ui/Field'
import { Empty, Sk, PageLoader, Switch, TypingDots } from '../ui/misc'
import { LiveStatus } from '../ui/Presence'
import { Sheet } from '../ui/Sheet'
import { useConfirm } from '../ui/Confirm'
import { useToast } from '../ui/Toast'
import { ReceiptThumb, ReportForm } from '../master/ReportForm'
import { PhotoGrid } from '../ui/Photos'
import { PriceRows, PriceTerms } from '../ui/PriceBox'
import { MasterPicker } from './MasterPicker'
import type { DictKey } from '../lib/dict'
import type { Ticket, TicketEvent, TicketStatus } from '../lib/types'

const FLOW: TicketStatus[] = ['new', 'contacted', 'scheduled', 'en_route', 'in_progress', 'done']

type Draft = {
  agreed_price: string; price_note: string; address: string; city_id: string; district: string; postal_code: string
  date: string; time: string; duration_min: number; master_id: string | null; urgent: boolean; office_note: string
  client_name: string; phone: string; email: string
}
const fromTicket = (x: Ticket): Draft => ({
  agreed_price: x.agreed_price === null ? '' : String(x.agreed_price).replace('.', ','),
  price_note: x.price_note ?? '', address: x.address ?? '', city_id: x.city_id ?? '', district: x.district ?? '', postal_code: x.postal_code ?? '',
  date: x.scheduled_at ? wDate(x.scheduled_at) : '', time: x.scheduled_at ? wTime(x.scheduled_at) : '', duration_min: x.duration_min,
  master_id: x.master_id, urgent: x.urgent, office_note: x.office_note ?? '',
  client_name: x.client_name ?? '', phone: x.phone, email: x.email ?? '',
})

export function TicketDrawer({ id, onClose }: { id: string | undefined; onClose: () => void }) {
  const { t, lang } = useT()
  const q = useTicket(id)
  const x = q.data
  return (
    <Sheet open={!!id} onClose={onClose} variant="drawer" wide label={x?.number ?? t('td.job')}
      head={x ? (
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: 24, flex: 'none' }}>{x.number}</h2>
            <LiveStatus ticket={x} pill />
            {x.urgent && <span className="tag urgent"><Flame />{t('tk.urgentTag')}</span>}
          </div>
          <div className="xs muted mt-4">{t('tk.created')} {fmtDateTime(x.created_at, lang)} · {t(`tk.source${x.source === 'web' ? 'Web' : x.source === 'phone' ? 'Phone' : 'Panel'}` as DictKey)}</div>
        </div>
      ) : <div className="grow"><Sk h={28} w={200} /></div>}>
      {q.isLoading && !x ? <PageLoader /> : !x ? <Empty title={t('tk.notFound')} /> : <TicketBody key={x.id} x={x} onClose={onClose} />}
    </Sheet>
  )
}

function TicketBody({ x, onClose }: { x: Ticket; onClose: () => void }) {
  const { t, lang } = useT()
  const { isAdmin, isOwner } = useAuth()
  const qc = useQueryClient()
  const toast = useToast()
  const confirm = useConfirm()
  const geo = useGeo()
  const people = usePeople()
  const settings = useSettings()
  const catalog = useCatalog()
  const events = useTicketEvents(x.id)
  const report = useReport(x.id, x.status === 'done' || isAdmin)
  const photos = useSignedUrls('ticket-photos', x.photos)
  const now = useNow(3000)
  const typing = isClientTyping(x, now)

  // draft that follows live updates for fields the user has not touched
  const [draft, setDraft] = useState<Draft>(() => fromTicket(x))
  const base = useRef<Draft>(fromTicket(x))
  const [flash, setFlash] = useState<Set<keyof Draft>>(new Set())
  useEffect(() => {
    const next = fromTicket(x)
    const changed: (keyof Draft)[] = []
    setDraft((d) => {
      const out = { ...d } as Record<string, unknown>
      for (const k of Object.keys(next) as (keyof Draft)[]) {
        if (d[k] === base.current[k] && next[k] !== d[k]) { out[k] = next[k]; changed.push(k) }
      }
      return out as Draft
    })
    base.current = next
    if (changed.length) {
      setFlash(new Set(changed))
      const id = window.setTimeout(() => setFlash(new Set()), 1600)
      return () => window.clearTimeout(id)
    }
  }, [x])

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const dirty = (Object.keys(draft) as (keyof Draft)[]).filter((k) => draft[k] !== base.current[k])
  const [saving, setSaving] = useState(false)
  const [reportOpen, setReportOpen] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const trade = ticketTrade(x)
  const districts = useMemo(() => (geo.data?.districts ?? []).filter((d) => !draft.city_id || d.city_id === draft.city_id), [geo.data, draft.city_id])
  const closed = x.status === 'done' || x.status === 'cancelled'
  const masterName = (mid: string | null | undefined) => (mid ? people.data?.byId.get(mid)?.full_name ?? '—' : '—')
  const preferred = x.preferred_master_id ? people.data?.masterById.get(x.preferred_master_id) : undefined

  const save = async (extra: Partial<Ticket> = {}) => {
    const e: Record<string, string> = {}
    const price = draft.agreed_price.trim() ? parseAmount(draft.agreed_price) : null
    if (price !== null && (!Number.isFinite(price) || price < 0)) e.agreed_price = t('err.validation')
    if ((draft.date && !draft.time) || (!draft.date && draft.time)) e.when = t('common.required')
    if (!draft.phone.trim()) e.phone = t('common.required')
    if (draft.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(draft.email.trim())) e.email = t('nt.emailInvalid')
    setErrors(e)
    if (Object.keys(e).length) return
    const scheduled_at = draft.date && draft.time ? warsawToIso(draft.date, draft.time) : null
    const patch: Partial<Ticket> = {
      agreed_price: price, price_note: draft.price_note.trim() || null, address: draft.address.trim() || null, city_id: draft.city_id || null,
      district: draft.district || null, postal_code: draft.postal_code.trim() || null, scheduled_at, duration_min: Number(draft.duration_min) || 90,
      master_id: draft.master_id, urgent: draft.urgent, office_note: draft.office_note.trim() || null,
      client_name: draft.client_name.trim() || null, phone: draft.phone.trim(), email: draft.email.trim().toLowerCase() || null,
      ...extra,
    }
    // planning complete → "Umówione"
    if (!extra.status && patch.master_id && scheduled_at && (x.status === 'new' || x.status === 'contacted')) patch.status = 'scheduled'
    const notify = !!patch.master_id && (patch.master_id !== x.master_id || (scheduled_at !== x.scheduled_at && !!scheduled_at && new Date(scheduled_at).getTime() !== new Date(x.scheduled_at ?? 0).getTime()))
    const unassigned = !patch.master_id && !!x.master_id
    setSaving(true)
    const prev = qc.getQueryData<Ticket>(['ticket', x.id])
    qc.setQueryData(['ticket', x.id], { ...x, ...patch })
    const { data, error } = await supabase.from('tickets').update(patch).eq('id', x.id).select('*').single()
    setSaving(false)
    if (error) { qc.setQueryData(['ticket', x.id], prev); toast.err(t(errKey(error))); return }
    qc.setQueryData(['ticket', x.id], { ...(data as Ticket), agreed_price: data.agreed_price === null ? null : Number(data.agreed_price) })
    qc.invalidateQueries({ queryKey: ['tickets'] })
    qc.invalidateQueries({ queryKey: ['scheduled'] })
    base.current = fromTicket({ ...x, ...(data as Ticket) })
    setDraft(base.current)
    if (notify || unassigned) toast.push({ kind: 'ok', title: t('td.notified'), sub: t('td.notifiedSub') })
    else toast.ok(t('common.changesSaved'))
  }

  const setStatus = async (s: TicketStatus) => {
    if (s === x.status || s === 'done') return
    if (s === 'scheduled' && !(draft.master_id && draft.date && draft.time)) { toast.err(t('td.mustSchedule')); return }
    if (dirty.length) { await save({ status: s }); return }
    const prev = qc.getQueryData<Ticket>(['ticket', x.id])
    qc.setQueryData(['ticket', x.id], { ...x, status: s })
    const { error } = await supabase.from('tickets').update({ status: s }).eq('id', x.id)
    if (error) { qc.setQueryData(['ticket', x.id], prev); toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['tickets'] })
    toast.ok(t('tk.statusChanged', { s: t(statusKey(s)) }))
  }

  const cancel = async () => {
    const reason = await confirm({ title: t('td.cancelTitle', { number: x.number }), text: t('td.cancelText'), danger: true, confirm: t('td.cancel'), input: { label: t('common.reason'), placeholder: t('td.cancelReasonPh'), required: true, multiline: true } })
    if (!reason) return
    const { error } = await supabase.from('tickets').update({ status: 'cancelled', cancel_reason: reason }).eq('id', x.id)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['tickets'] }); qc.invalidateQueries({ queryKey: ['ticket', x.id] })
    toast.push({ kind: 'ok', title: t('td.cancelled'), sub: t('td.notifiedSub') })
  }
  const reopen = async () => {
    const { error } = await supabase.from('tickets').update({ status: 'new', cancel_reason: null }).eq('id', x.id)
    if (error) { toast.err(t(errKey(error))); return }
    qc.invalidateQueries({ queryKey: ['tickets'] }); qc.invalidateQueries({ queryKey: ['ticket', x.id] })
    toast.ok(t('tk.statusChanged', { s: t('status.new') }))
  }

  const applyRequested = () => {
    if (!x.requested_at) return
    setDraft((d) => ({
      ...d, date: wDate(x.requested_at!), time: wTime(x.requested_at!),
      master_id: d.master_id ?? x.preferred_master_id ?? null,
    }))
    toast.push({ kind: 'info', title: t('req.slotApplied') })
  }

  const fl = (k: keyof Draft) => (flash.has(k) ? 'live-flash' : '')
  const est = x.ai_estimate
  const estPrice = est?.price ?? est?.low ?? null
  const items = est?.items ?? []
  const serviceName = (code?: number) => {
    const s = catalog.data?.services.find((v) => v.code === code)
    return s ? pickL(s.name, lang) : undefined
  }
  const pct = (x.master_id && people.data?.masterById.get(x.master_id)?.commission_pct) ?? settings.data?.default_commission_pct ?? 25
  const addr = fullAddress(x, geo.data?.cities, geo.data?.districts)
  const details = Object.entries(x.details ?? {}).filter(([, v]) => v !== null && v !== '' && v !== undefined)

  return (
    <div className="td">
      {/* status stepper */}
      <section className="card td-status">
        {x.status === 'cancelled' ? (
          <div className="spread" style={{ flexWrap: 'wrap' }}>
            <div className="col gap-4"><span className="strong" style={{ color: 'var(--danger)' }}>{t('status.cancelled')}</span>{x.cancel_reason && <span className="muted small">{t('common.reason')}: {x.cancel_reason}</span>}</div>
            <Button size="sm" variant="soft" icon={<RotateCcw />} onClick={reopen}>{t('td.reopen')}</Button>
          </div>
        ) : (
          <>
            <div className="stepper">
              {FLOW.map((s) => {
                const i = FLOW.indexOf(s), cur = FLOW.indexOf(x.status)
                return (
                  <button key={s} type="button" className={`step${i <= cur ? ' reached' : ''}${i === cur ? ' current' : ''}`} disabled={s === 'done' || i === cur} onClick={() => setStatus(s)}
                    title={s === 'done' ? t('td.doneViaReport') : undefined}>
                    <motion.span className="s-dot" layout>{i < cur ? <Check /> : i === cur ? <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} style={{ width: 8, height: 8, borderRadius: 8, background: '#fff' }} /> : null}</motion.span>
                    <span>{s === 'new' && typing ? <span className="row gap-4" style={{ justifyContent: 'center' }}><TypingDots /></span> : t(statusKey(s))}</span>
                  </button>
                )
              })}
            </div>
            <div className="xs faint mt-8">{t('td.statusHint')} {t('td.doneViaReport')}</div>
          </>
        )}
      </section>

      <AnimatePresence>
        {typing && (
          <motion.div className="alert info td-typing" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}>
            <TypingDots /><span className="strong">{t('live.typing')}</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="td-grid">
        <div className="col gap-16">
          {/* client */}
          <section className="card">
            <h3 className="section-title">{t('td.client')}</h3>
            <div className="grid-2">
              <Input label={t('nt.clientName')} value={draft.client_name} onChange={(e) => set('client_name', e.target.value)} wrapClass={fl('client_name')} />
              <Input label={t('common.phone')} type="tel" value={draft.phone} onChange={(e) => set('phone', e.target.value)} error={errors.phone} />
              <Input label={t('common.email')} type="email" value={draft.email} onChange={(e) => set('email', e.target.value)} error={errors.email} wrapClass={fl('email')} />
              <Field label={t('td.lang')}><div className="input" style={{ display: 'flex', alignItems: 'center', background: 'var(--sunk)' }}>{x.lang.toUpperCase()}</div></Field>
            </div>
            <div className="row-wrap mt-12">
              <a className="btn btn-dark btn-sm" href={telHref(x.phone)}><Phone size={16} />{t('common.call')}</a>
              <a className="btn btn-soft btn-sm" href={smsHref(x.phone)}><MessageSquare size={16} />{t('common.sms')}</a>
              {x.email && <a className="btn btn-soft btn-sm" href={`mailto:${x.email}?subject=${encodeURIComponent(x.number)}`}><Mail size={16} />{t('td.mail')}</a>}
            </div>
          </section>

          {/* job */}
          <section className="card">
            <h3 className="section-title">{t('td.job')}</h3>
            <motion.p className="td-desc" key={x.description} initial={{ opacity: 0.4 }} animate={{ opacity: 1 }}>{x.description}</motion.p>
            {x.preferred_time && <p className="small mt-8"><span className="muted">{t('td.preferred')}:</span> {x.preferred_time}</p>}
            {x.photos.length > 0 && (
              <div className="mt-12">
                <div className="xs muted mb-6">{t('rz.clientPhotos')}</div>
                <PhotoGrid loading={photos.isLoading} photos={x.photos.map((p) => ({ key: p, url: photos.data?.find((d) => d.path === p)?.url ?? null }))} />
              </div>
            )}
            <div className="panel mt-16">
              <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <span className="row gap-6 strong"><Sparkles size={16} style={{ color: 'var(--kobalt)' }} />{t('td.estimateExact')}</span>
                {estPrice != null && <span className="display" style={{ fontSize: 22, fontWeight: 600 }}>{fmtMoney(estPrice)}</span>}
              </div>
              {estPrice == null ? <p className="muted small mt-8">{t('td.noEstimate')}</p> : (
                <>
                  {est?.summary && <p className="small mt-8">{est.summary}</p>}
                  {items.length > 0 && (
                    <ul className="est-items">
                      {items.map((it, i) => (
                        <li key={i}><span className="grow">{it.name ?? serviceName(it.code) ?? `#${it.code}`}</span>
                          <span className="muted nowrap">{it.qty ?? 1} × {fmtMoney(it.unit_price ?? it.unit_min ?? null)}</span></li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
            {/* client details from step 2 */}
            <div className="mt-16">
              <div className="strong small mb-6">{t('req.details')}</div>
              {details.length === 0 ? <p className="muted small">{t('req.noDetails')}</p> : (
                <dl className="kv">
                  {details.map(([k, v]) => (
                    <motion.div key={k} style={{ display: 'contents' }} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                      <dt>{D_LABEL(k, t)}</dt>
                      <dd className="live-flash-dd">{typeof v === 'boolean' ? (v ? t('common.yes') : t('common.no')) : String(v)}</dd>
                    </motion.div>
                  ))}
                </dl>
              )}
            </div>
          </section>

          {/* price */}
          <section className="card">
            <h3 className="section-title">{t('td.price')}</h3>
            <div className="grid-2">
              <Field label={t('td.servicePrice')} error={errors.agreed_price} id="agreed" hint={estPrice != null ? t('td.servicePriceHint', { price: fmtMoney(estPrice) }) : undefined}>
                <div className="input-group"><input id="agreed" className="input" inputMode="decimal" value={draft.agreed_price} onChange={(e) => set('agreed_price', e.target.value)} placeholder={estPrice != null ? String(estPrice).replace('.', ',') : ''} disabled={x.status === 'done'} /><span className="suffix">zł</span></div>
              </Field>
              <Input label={t('td.priceNote')} placeholder={t('td.priceNotePh')} value={draft.price_note} onChange={(e) => set('price_note', e.target.value)} />
            </div>
            {settings.data && (
              <PriceTerms included={est?.included_min ?? settings.data.default_included_min} rate={est?.hourly_rate ?? settings.data.default_hourly_rate} travel={settings.data.travel_fee} trip={settings.data.materials_trip_fee} />
            )}
          </section>

          <Execution x={x} />
        </div>

        <div className="col gap-16">
          {/* planning */}
          <section className="card">
            <h3 className="section-title">{t('td.planning')}</h3>
            {x.requested_at && (
              <motion.div className="req-slot" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}>
                <CalendarClock size={20} />
                <div className="grow">
                  <div className="strong">{t('req.slot', { when: `${fmtDay(wDate(x.requested_at), lang, { weekday: 'short', day: 'numeric', month: 'numeric' })}, ${wTime(x.requested_at)}–${wTime(new Date(new Date(x.requested_at).getTime() + x.requested_window_min * 60000))}` })}</div>
                  {preferred && <div className="small muted">{t('req.preferredMaster', { name: preferred.profile.full_name })}</div>}
                </div>
                {!closed && <Button size="sm" variant="primary" icon={<Wand2 />} onClick={applyRequested}>{t('req.useSlot')}</Button>}
              </motion.div>
            )}
            <div className="grid-3">
              <Input label={t('td.date')} type="date" value={draft.date} min={addDays(todayW(), -1)} onChange={(e) => set('date', e.target.value)} error={errors.when} wrapClass={fl('date')} />
              <Input label={t('td.time')} type="time" step={900} value={draft.time} onChange={(e) => set('time', e.target.value)} wrapClass={fl('time')} />
              <Select label={t('td.duration')} value={draft.duration_min} onChange={(e) => set('duration_min', Number(e.target.value))}>
                {[30, 60, 90, 120, 180, 240, 360, 480].map((m) => <option key={m} value={m}>{m >= 60 ? `${m / 60} ${t('common.hours')}` : `${m} ${t('common.min')}`}</option>)}
              </Select>
            </div>
            <div className="mt-16">
              <div className="spread mb-6"><span className="field-label">{t('td.pickMaster')}</span>{draft.master_id && <button className="btn btn-ghost btn-sm" onClick={() => set('master_id', null)}>{t('td.removeMaster')}</button>}</div>
              <MasterPicker value={draft.master_id} onChange={(v) => set('master_id', v)} date={draft.date} time={draft.time} duration={draft.duration_min} trade={trade} ticketId={x.id} preferredId={x.preferred_master_id} />
            </div>
          </section>

          {/* address */}
          <section className="card">
            <h3 className="section-title">{t('common.address')}</h3>
            <div className="grid-2">
              <Input label={t('common.address')} value={draft.address} onChange={(e) => set('address', e.target.value)} wrapClass={`${fl('address')} span-2`} />
              <Select label={t('common.city')} value={draft.city_id} onChange={(e) => { set('city_id', e.target.value); set('district', '') }} wrapClass={fl('city_id')}>
                <option value="">—</option>
                {geo.data?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </Select>
              <Select label={t('common.district')} value={draft.district} onChange={(e) => set('district', e.target.value)} wrapClass={fl('district')}>
                <option value="">—</option>
                {draft.district && !districts.some((d) => d.slug === draft.district) && <option value={draft.district}>{draft.district}</option>}
                {districts.map((d) => <option key={d.id} value={d.slug}>{d.name}</option>)}
              </Select>
              <Input label={t('common.postal')} value={draft.postal_code} onChange={(e) => set('postal_code', e.target.value)} wrapClass={fl('postal_code')} />
              <div className="field" style={{ justifyContent: 'flex-end' }}>
                {addr && <a className="btn btn-soft" href={mapsHref(addr)} target="_blank" rel="noreferrer"><Navigation size={16} />{t('common.navigate')}</a>}
              </div>
            </div>
          </section>

          {/* office */}
          <section className="card">
            <h3 className="section-title">{t('td.office')}</h3>
            <Switch checked={draft.urgent} onChange={(v) => set('urgent', v)} label={t('td.urgentToggle')} />
            <Textarea className="mt-8" placeholder={t('td.officePh')} value={draft.office_note} onChange={(e) => set('office_note', e.target.value)} rows={3} />
          </section>

          {/* report */}
          <section className="card">
            <h3 className="section-title">{t('td.report')}</h3>
            {isAdmin ? (
              report.isLoading ? <Sk h={80} r={16} /> : report.data ? (
                <div className="col gap-6">
                  <div className="split-box">
                    <div className="split-row"><span>{t('fn.cash')}</span><span>{fmtMoney(report.data.cash_amount)}</span></div>
                    <div className="split-row"><span>{t('fn.card')}</span><span>{fmtMoney(report.data.card_amount)}</span></div>
                    <div className="split-row"><span>{t('fn.materials')}</span><span>{fmtMoney(report.data.materials_amount)}</span></div>
                    <div className="split-row"><span>{t('fn.company')} ({report.data.commission_pct}%)</span><span className="strong">{fmtMoney(report.data.company_share)}</span></div>
                    <div className="split-row"><span>{t('fn.masterShare')}</span><span>{fmtMoney(report.data.master_share)}</span></div>
                  </div>
                  {report.data.note && <p className="small"><span className="muted">{t('common.notes')}:</span> {report.data.note}</p>}
                  <div className="row-wrap">
                    {report.data.receipt_path && <ReceiptThumb path={report.data.receipt_path} />}
                    <span className="xs muted grow">{fmtDateTime(report.data.created_at, lang)}{report.data.corrected_at ? ` · ${t('fn.corrected')} ${fmtDateTime(report.data.corrected_at, lang)}` : ''}</span>
                    <Button size="sm" variant="soft" onClick={() => setReportOpen(true)}>{t('td.correct')}</Button>
                  </div>
                </div>
              ) : (
                <div className="col gap-6">
                  <p className="muted small">{t('td.notSettled')}</p>
                  {x.master_id && x.status !== 'cancelled' && <Button size="sm" variant="soft" onClick={() => setReportOpen(true)}>{t('td.settleAsAdmin')}</Button>}
                </div>
              )
            ) : x.status === 'done' ? (
              <div className="alert ok"><UserCheck />{t('td.settledManager')}</div>
            ) : <p className="muted small">{t('td.notSettled')}</p>}
          </section>

          {/* history */}
          <section className="card">
            <h3 className="section-title">{t('td.history')}</h3>
            {events.isLoading ? <Sk h={80} r={16} /> : <Timeline events={events.data ?? []} masterName={masterName} actorName={(id) => (id ? people.data?.byId.get(id)?.full_name : undefined)} />}
          </section>

          {isOwner && <DeleteForever x={x} onDeleted={onClose} />}
        </div>
      </div>

      {/* sticky footer */}
      <div className="td-foot">
        {x.status !== 'cancelled' && x.status !== 'done' && <Button variant="danger" icon={<Ban />} onClick={cancel}>{t('td.cancel')}</Button>}
        <div className="grow" />
        <AnimatePresence>
          {dirty.length > 0 && (
            <motion.span className="small muted hide-mobile" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>{t('common.unsaved')}</motion.span>
          )}
        </AnimatePresence>
        <Button variant="soft" className="hide-mobile" onClick={onClose}>{t('common.close')}</Button>
        <Button variant="primary" disabled={!dirty.length} loading={saving} onClick={() => save()}
          icon={dirty.includes('master_id') || dirty.includes('date') || dirty.includes('time') ? <Mail /> : <Check />}>
          {draft.master_id && (dirty.includes('master_id') || dirty.includes('date') || dirty.includes('time')) ? t('td.saveAndNotify') : t('common.save')}
        </Button>
      </div>

      <Sheet open={reportOpen} onClose={() => setReportOpen(false)} title={t('rp.adminTitle', { number: x.number })}>
        <ReportForm ticket={x} pct={Number(report.data?.commission_pct ?? pct)} existing={report.data} mode="admin" onDone={() => setReportOpen(false)} onCancel={() => setReportOpen(false)} />
      </Sheet>
    </div>
  )
}

const DETAIL_KEYS = ['property', 'floor', 'elevator', 'parking', 'access', 'who_present', 'materials', 'invoice', 'nip', 'contact_pref', 'best_call_time', 'source', 'age_of_installation', 'notes', 'description_more']
function D_LABEL(k: string, t: (k: DictKey) => string) {
  return DETAIL_KEYS.includes(k) ? t(`det.${k}` as DictKey) : k.replace(/_/g, ' ')
}

function Timeline({ events, masterName, actorName }: { events: TicketEvent[]; masterName: (id: string | null | undefined) => string; actorName: (id: string | null) => string | undefined }) {
  const { t, lang } = useT()
  if (!events.length) return <p className="muted small">{t('common.noData')}</p>
  return (
    <ol className="timeline">
      <AnimatePresence initial={false}>
        {events.slice().reverse().map((e) => {
          const d = e.data as Record<string, string | number | boolean | null>
          let text = ''
          let icon = <span className="tl-dot" />
          switch (e.kind) {
            case 'created': text = t('td.ev.created', { source: d.source === 'phone' ? t('tk.sourcePhone') : d.source === 'panel' ? t('tk.sourcePanel') : t('tk.sourceWeb') }); break
            case 'status': text = t('td.ev.status', { to: t(statusKey(d.to as TicketStatus)) }) + (d.to === 'cancelled' && d.reason ? ` — ${d.reason}` : ''); icon = <span className="tl-dot" style={{ background: `var(--st-${d.to})` }} />; break
            case 'assigned': text = d.master_id ? t('td.ev.assigned', { master: masterName(d.master_id as string), when: d.scheduled_at ? fmtDateTime(d.scheduled_at as string, lang) : '—' }) : t('td.ev.unassigned'); break
            case 'price': text = t('td.ev.price', { from: d.from == null ? '—' : fmtMoney(d.from as number), to: d.to == null ? '—' : fmtMoney(d.to as number) }); break
            case 'report': text = d.corrected ? t('td.ev.reportCorrected') : t('td.ev.report'); icon = <span className="tl-dot" style={{ background: 'var(--ok)' }} />; break
            case 'materials_trip': text = d.on ? t('fx.tripOn') : t('fx.tripOff'); break
            case 'client_form': text = t('live.completed') + (d.requested_at ? ` · ${fmtDateTime(d.requested_at as string, lang)}` : ''); break
            default: text = e.kind
          }
          const who = e.actor_id ? actorName(e.actor_id) : e.kind === 'created' || e.kind === 'client_form' ? t('td.ev.client') : t('td.ev.system')
          return (
            <motion.li key={e.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.2 }}>
              {icon}
              <div className="grow">
                <div className="small">{text}</div>
                <div className="xs faint" title={fmtDateTime(e.at, lang)}>{relTime(e.at, lang)} · {who ? t('td.ev.by', { name: who }) : ''}</div>
              </div>
            </motion.li>
          )
        })}
      </AnimatePresence>
    </ol>
  )
}


/** "Realizacja": work timer, materials trip, live / final price and photos */
function Execution({ x }: { x: Ticket }) {
  const { t, lang } = useT()
  const now = useNow(x.status === 'in_progress' && !x.work_finished_at ? 15_000 : 600_000)
  const active = x.status === 'in_progress' || x.status === 'en_route'
  const pv = usePricePreview(x.id, { enabled: active && !!x.work_started_at, dep: `${x.materials_trip}-${x.status}-${x.work_finished_at}` })
  const final = x.price_breakdown
  const live = pv.data && x.status === 'in_progress' ? livePrice(pv.data, x, now) : null
  const b = x.status === 'done' && final ? final : live
  const started = !!x.work_started_at
  return (
    <section className="card">
      <h3 className="section-title">{t('rz.title')}</h3>
      {!started && x.status !== 'done' ? <p className="muted small">{t('rz.notStarted')}</p> : (
        <dl className="kv">
          {x.work_started_at && <><dt><Play size={13} style={{ display: 'inline', verticalAlign: -1 }} /> {t('rz.started')}</dt><dd>{fmtDateTime(x.work_started_at, lang)}</dd></>}
          {x.work_finished_at
            ? <><dt><Square size={12} style={{ display: 'inline', verticalAlign: -1 }} /> {t('rz.finished')}</dt><dd>{fmtDateTime(x.work_finished_at, lang)}{x.status === 'in_progress' ? <span className="tag kobalt" style={{ marginLeft: 8 }}>{t('rz.closing')}</span> : null}</dd></>
            : x.status === 'in_progress' && live ? <><dt>{t('pc.time')}</dt><dd><span className="tag ok">{t('rz.working', { min: live.worked_min })}</span></dd></> : null}
          <dt><PackageSearch size={13} style={{ display: 'inline', verticalAlign: -1 }} /> {t('rz.trip')}</dt>
          <dd>{x.materials_trip ? `${t('common.yes')}${x.materials_trip_at ? ' · ' + fmtDateTime(x.materials_trip_at, lang) : ''}` : t('common.no')}</dd>
          {final?.method && <><dt>{t('rz.method')}</dt><dd>{final.method === 'card' ? t('rp.card') : t('rp.cash')}</dd></>}
        </dl>
      )}
      {b && <div className="mt-12"><PriceRows b={b} title={x.status === 'done' ? t('pc.final') : t('pc.live')} /></div>}
      {x.status === 'done' && !final && x.final_price != null && <p className="small mt-8">{t('pc.final')}: <span className="strong">{fmtMoney(x.final_price)}</span></p>}
      {x.after_photos.length > 0 && (
        <div className="mt-12">
          <div className="xs muted mb-6">{t('rz.afterPhotos')}</div>
          <PhotoGrid photos={x.after_photos.map((p) => ({ key: p, url: jobPhotoUrl(p) }))} />
        </div>
      )}
    </section>
  )
}

/** owner only: delete the ticket with everything attached (type the number to confirm) */
function DeleteForever({ x, onDeleted }: { x: Ticket; onDeleted: () => void }) {
  const { t } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [val, setVal] = useState('')
  const [busy, setBusy] = useState(false)
  const ok = val.trim().toUpperCase() === x.number
  const run = async () => {
    if (!ok) return
    setBusy(true)
    try {
      await callFn('users', { action: 'delete_ticket', id: x.id })
      for (const key of [['tickets'], ['myTickets'], ['scheduled']] as const)
        qc.setQueriesData<Ticket[]>({ queryKey: key }, (l) => l?.filter((y) => y.id !== x.id))
      setOpen(false)
      onDeleted()
      qc.removeQueries({ queryKey: ['ticket', x.id] })
      qc.removeQueries({ queryKey: ['events', x.id] })
      qc.removeQueries({ queryKey: ['report', x.id] })
      qc.invalidateQueries({ queryKey: ['reports'] })
      qc.invalidateQueries({ queryKey: ['balances'] })
      toast.ok(t('td.deletedForever', { number: x.number }))
    } catch (e) { toast.err(t(errKey(e))) } finally { setBusy(false) }
  }
  return (
    <section className="card danger-zone">
      <h3 className="section-title">{t('td.dangerZone')}</h3>
      <p className="small muted">{t('td.deleteForeverHint')}</p>
      <div className="mt-12"><Button variant="danger" icon={<Trash2 />} onClick={() => { setVal(''); setOpen(true) }}>{t('td.deleteForever')}</Button></div>
      <Sheet open={open} onClose={() => setOpen(false)} title={t('td.deleteForever')}
        footer={<>
          <Button variant="soft" onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
          <Button variant="danger" icon={<Trash2 />} disabled={!ok} loading={busy} onClick={run}>{t('td.deleteForever')}</Button>
        </>}>
        <p className="muted" style={{ fontSize: 15 }}>{t('td.deleteForeverHint')}</p>
        <div className="field mt-16">
          <label htmlFor="del-num">{t('td.deleteTypeNumber', { number: x.number })}</label>
          <input id="del-num" data-autofocus className="input" autoComplete="off" value={val} placeholder={x.number} onChange={(e) => setVal(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') run() }} />
        </div>
      </Sheet>
    </section>
  )
}
