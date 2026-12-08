import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { Car, CheckCircle2, ChevronDown, Flame, MapPin, Navigation, PackageSearch, Phone, Play, User } from 'lucide-react'
import { useState } from 'react'
import { useT } from '../lib/i18n'
import { fmtDay, fmtMoney, mapsHref, telHref } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { livePrice, servicePrice, useGeo, usePricePreview, useSignedUrls } from '../lib/queries'
import { fullAddress } from '../lib/ticket'
import { todayW, wDate, wTime } from '../lib/time'
import { useNow } from '../lib/hooks'
import { Button } from '../ui/Button'
import { PhotoGrid } from '../ui/Photos'
import { PriceTerms } from '../ui/PriceBox'
import { useToast } from '../ui/Toast'
import { CloseFlow, type Completed } from './CloseFlow'
import { buzz, patchTicket, phaseOf, useTakeover, type Phase } from './focus'
import type { DictKey } from '../lib/dict'
import type { Ticket, TicketStatus } from '../lib/types'

const STEP: Record<Phase, { n: number; key: DictKey }> = {
  drive: { n: 1, key: 'fx.stepDrive' }, arrive: { n: 1, key: 'fx.stepDrive' }, work: { n: 2, key: 'fx.stepWork' }, close: { n: 3, key: 'fx.stepClose' },
}

/** Full-screen job view for the master: one obvious next action, everything big, one-handed. */
export function FocusJob({ x, onMinimize, onDone }: { x: Ticket; onMinimize: () => void; onDone: (c: Completed) => void }) {
  const { t } = useT()
  const reduce = useReducedMotion()
  const phase = phaseOf(x)
  useTakeover()
  const st = STEP[phase]
  return (
    <motion.div className="fx" role="dialog" aria-modal="true" aria-label={x.number}
      initial={reduce ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
      <header className="fx-top">
        <div className="fx-steps" aria-hidden>{[1, 2, 3].map((n) => <span key={n} className={n < st.n ? 'past' : n === st.n ? 'on' : ''} />)}</div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="fx-step">{t('fx.step', { n: st.n, name: t(st.key) })}</div>
          <div className="fx-num">{x.number}{x.urgent && <span className="tag urgent" style={{ marginLeft: 8 }}><Flame />{t('tk.urgentTag')}</span>}</div>
        </div>
        <button type="button" className="fx-min" onClick={onMinimize}><ChevronDown />{t('fx.minimize')}</button>
      </header>
      {phase === 'close'
        ? <CloseFlow x={x} onDone={onDone} />
        : <Run x={x} phase={phase} />}
    </motion.div>
  )
}

function Run({ x, phase }: { x: Ticket; phase: Exclude<Phase, 'close'> }) {
  const { t, lang } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const geo = useGeo()
  const reduce = useReducedMotion()
  const now = useNow(phase === 'work' ? 5000 : 30_000)
  const photos = useSignedUrls('ticket-photos', x.photos)
  const pv = usePricePreview(x.id, { dep: `${x.materials_trip}-${x.status}` })
  const [busy, setBusy] = useState<string | null>(null)
  const addr = fullAddress(x, geo.data?.cities, geo.data?.districts)
  const mins = x.scheduled_at ? Math.round((new Date(x.scheduled_at).getTime() - now) / 60000) : null
  const isToday = x.scheduled_at && wDate(x.scheduled_at) === todayW()

  const go = async (to: TicketStatus) => {
    setBusy(to)
    const prev = { status: x.status, work_started_at: x.work_started_at }
    patchTicket(qc, x.id, { status: to, ...(to === 'in_progress' && !x.work_started_at ? { work_started_at: new Date().toISOString() } : {}) })
    const { error } = await supabase.rpc('master_set_status', { p_ticket: x.id, p_status: to })
    setBusy(null)
    if (error) { patchTicket(qc, x.id, prev); toast.err(t(errKey(error))); return }
    buzz(to === 'in_progress' ? [60, 40, 60] : 40)
    qc.invalidateQueries({ queryKey: ['myTickets'] })
    toast.ok(t('mt.statusSaved', { s: t(`status.${to}`) }), to === 'en_route' ? t('mt.leaveHint') : undefined)
  }
  const trip = async () => {
    const on = !x.materials_trip
    setBusy('trip')
    patchTicket(qc, x.id, { materials_trip: on })
    const { error } = await supabase.rpc('master_materials_trip', { p_ticket: x.id, p_on: on })
    setBusy(null)
    if (error) { patchTicket(qc, x.id, { materials_trip: !on }); toast.err(t(errKey(error))); return }
    buzz()
    qc.invalidateQueries({ queryKey: ['pricePreview', x.id] })
    toast.ok(on ? t('fx.tripOn') : t('fx.tripOff'))
  }
  const finish = async () => {
    setBusy('finish')
    const { error } = await supabase.rpc('master_finish_work', { p_ticket: x.id, p_undo: false })
    setBusy(null)
    if (error) { toast.err(t(errKey(error))); return }
    buzz([60, 40, 60])
    patchTicket(qc, x.id, { work_finished_at: new Date().toISOString() })
    qc.invalidateQueries({ queryKey: ['myTickets'] })
  }

  const b = pv.data ? livePrice(pv.data, x, now) : null
  const base = pv.data?.base ?? servicePrice(x)
  const pct = b ? Math.min(1, b.worked_min / Math.max(1, b.allowed_min)) : 0
  const over = b ? b.worked_min > b.allowed_min : false

  return (
    <>
      <div className="fx-body">
        {phase === 'work' ? (
          <section className="fx-timer" aria-live="polite">
            <div className="fx-clock"><span className="v">{b?.worked_min ?? 0}</span><span className="u">min</span></div>
            <div className="fx-of">{t('fx.ofIncluded', { n: b?.allowed_min ?? pv.data?.included_min ?? 90 })}</div>
            <div className={`fx-bar${over ? ' over' : ''}`} role="progressbar" aria-valuemin={0} aria-valuemax={b?.allowed_min ?? 0} aria-valuenow={b?.worked_min ?? 0}>
              <motion.i initial={false} animate={{ width: `${(over ? 1 : pct) * 100}%` }} transition={{ duration: reduce ? 0 : 0.4 }} />
            </div>
            <div className={`fx-left${over ? ' over' : ''}`}>
              {b ? (over ? t('fx.over', { n: b.extra_min, step: b.overtime_step_min }) : t('fx.left', { n: b.allowed_min - b.worked_min })) : '…'}
            </div>
            <div className="fx-price">
              <span>{t('pc.live')}</span>
              <strong>{b ? fmtMoney(b.total) : '…'}</strong>
            </div>
            {b && (
              <div className="fx-price-sub">
                {t('pc.service')} {fmtMoney(b.base)} · {t('pc.travel')} {fmtMoney(b.travel)}{b.materials_trip ? ` · ${t('pc.trip')} ${fmtMoney(b.trip)}` : ''}{b.overtime > 0 ? ` · ${t('pc.overtime', { min: b.extra_min })} ${fmtMoney(b.overtime)}` : ''}
              </div>
            )}
          </section>
        ) : (
          <section className="fx-when">
            <div className="fx-time">{x.scheduled_at ? wTime(x.scheduled_at) : '—'}</div>
            <div className="fx-rel">
              {[
                x.scheduled_at && !isToday ? fmtDay(wDate(x.scheduled_at), lang, { weekday: 'long', day: 'numeric', month: 'long' }) : '',
                phase === 'drive' && mins !== null ? (mins >= 0 ? t('mt.inMin', { n: mins }) : t('mt.late', { n: -mins })) : phase === 'arrive' ? t('mt.onWay') : '',
              ].filter(Boolean).join(' · ')}
            </div>
          </section>
        )}

        {phase === 'work' && (
          <button type="button" className={`fx-trip${x.materials_trip ? ' on' : ''}`} aria-pressed={x.materials_trip} onClick={trip} disabled={busy === 'trip'}>
            <PackageSearch aria-hidden />
            <span className="grow">
              <span className="fx-trip-t">{x.materials_trip ? t('fx.tripOn') : t('fx.trip')}</span>
              <span className="fx-trip-s">{t('fx.tripSub', { fee: fmtMoney(pv.data?.trip_fee ?? 70), min: pv.data?.trip_min ?? 70 })}</span>
            </span>
            <span className="fx-check" aria-hidden>{x.materials_trip ? <CheckCircle2 /> : null}</span>
          </button>
        )}

        <section className="fx-place">
          {addr ? <div className="fx-addr"><MapPin aria-hidden />{addr}</div> : null}
          <div className="fx-client"><User aria-hidden />{x.client_name || x.phone}</div>
          <div className="fx-quick">
            {addr && <a className="btn btn-white fx-q" href={mapsHref(addr)} target="_blank" rel="noreferrer"><Navigation />{t('common.navigate')}</a>}
            <a className="btn btn-white fx-q" href={telHref(x.phone)}><Phone />{t('common.call')}</a>
          </div>
        </section>


        <section className="fx-card">
          <h3>{t('fx.whatToDo')}</h3>
          <p className="fx-desc">{x.description}</p>
          {x.photos.length > 0 && <div className="mt-12"><div className="xs muted mb-6">{t('rz.clientPhotos')}</div><PhotoGrid size={92} loading={photos.isLoading} photos={x.photos.map((p) => ({ key: p, url: photos.data?.find((d) => d.path === p)?.url ?? null }))} /></div>}
          {phase !== 'work' && base != null && (
            <div className="fx-pricebox">
              <div className="spread"><span className="muted">{t('mt.servicePrice')}</span><strong>{fmtMoney(base)}</strong></div>
              {pv.data && <PriceTerms included={pv.data.included_min} rate={pv.data.hourly_rate} travel={pv.data.travel_max} trip={pv.data.trip_fee} />}
            </div>
          )}
          {x.price_note && <p className="small mt-8"><span className="muted">{t('mt.notes')}:</span> {x.price_note}</p>}
        </section>
      </div>

      <footer className="fx-foot">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={phase} className="col gap-6" initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? undefined : { opacity: 0, y: -10 }} transition={{ duration: 0.18 }}>
            {phase === 'drive' && <>
              <p className="fx-hint">{t('fx.leaveHint')}</p>
              <Button variant="primary" className="fx-go" block icon={<Car />} loading={busy === 'en_route'} onClick={() => go('en_route')}>{t('mt.leave')}</Button>
            </>}
            {phase === 'arrive' && <>
              <p className="fx-hint">{t('fx.arriveHint')}</p>
              <Button variant="primary" className="fx-go" block icon={<Play />} loading={busy === 'in_progress'} onClick={() => go('in_progress')}>{t('fx.arrived')}</Button>
            </>}
            {phase === 'work' && <>
              <p className="fx-hint">{t('fx.finishHint')}</p>
              <Button variant="dark" className="fx-go" block icon={<CheckCircle2 />} loading={busy === 'finish'} onClick={finish}>{t('fx.finish')}</Button>
            </>}
          </motion.div>
        </AnimatePresence>
      </footer>
    </>
  )
}
