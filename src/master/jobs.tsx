import { AnimatePresence, motion } from 'motion/react'
import { useQueryClient } from '@tanstack/react-query'
import { Car, Clock, Maximize2, MapPin, Navigation, Phone, Play, Wallet } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useT } from '../lib/i18n'
import { fmtDay, fmtMoney, mapsHref, telHref } from '../lib/format'
import { supabase } from '../lib/supabase'
import { errKey } from '../lib/errors'
import { listPrice, servicePrice, useGeo } from '../lib/queries'
import { fullAddress } from '../lib/ticket'
import { todayW, wDate, wTime } from '../lib/time'
import { useNow } from '../lib/hooks'
import { useLive } from '../lib/realtime'
import { Button } from '../ui/Button'
import { StatusBadge } from '../ui/misc'
import { useToast } from '../ui/Toast'
import { patchTicket } from './focus'
import type { TicketStatus } from '../lib/types'
import type { Ticket } from '../lib/types'

/** big status buttons: scheduled → en_route → in_progress → report */
export function JobActions({ x, compact }: { x: Ticket; compact?: boolean }) {
  const { t } = useT()
  const qc = useQueryClient()
  const toast = useToast()
  const nav = useNavigate()
  const [busy, setBusy] = useState(false)

  const go = async (to: TicketStatus) => {
    setBusy(true)
    const snap = qc.getQueryData<Ticket[]>(['myTickets'])
    patchTicket(qc, x.id, { status: to })
    const { error } = await supabase.rpc('master_set_status', { p_ticket: x.id, p_status: to })
    setBusy(false)
    if (error) {
      qc.setQueryData(['myTickets'], snap); qc.invalidateQueries({ queryKey: ['ticket', x.id] })
      toast.err(t(errKey(error))); return
    }
    try { navigator.vibrate?.(40) } catch { /* noop */ }
    toast.ok(t('mt.statusSaved', { s: t(`status.${to}`) }), to === 'en_route' ? t('mt.leaveHint') : undefined)
    // the focus screen on "Dziś" takes over from here
    nav(`/?job=${x.id}`)
  }

  const closed = x.status === 'done' || x.status === 'cancelled'
  if (closed) return null
  const size = compact ? 'lg' : 'xl'
  return (
    <>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={x.status} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.18 }} className="col gap-6">
          {(x.status === 'scheduled' || x.status === 'new' || x.status === 'contacted') && (
            <Button variant="primary" size={size} block icon={<Car />} loading={busy} onClick={() => go('en_route')}>{t('mt.leave')}</Button>
          )}
          {x.status === 'en_route' && (
            <>
              <div className="job-state"><Car size={16} />{t('mt.onWay')}</div>
              <Button variant="primary" size={size} block icon={<Play />} loading={busy} onClick={() => go('in_progress')}>{t('fx.arrived')}</Button>
            </>
          )}
          {x.status === 'in_progress' && (
            <>
              <div className="job-state ok"><Clock size={16} />{t('mt.working')}</div>
              <Button variant="dark" size={size} block icon={<Maximize2 />} onClick={() => nav(`/?job=${x.id}`)}>{t('fx.openWork')}</Button>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </>
  )
}

/** hero card for the next/current job */
export function JobHero({ x }: { x: Ticket }) {
  const { t, lang } = useT()
  const geo = useGeo()
  const now = useNow(30_000)
  const { fresh } = useLive()
  const addr = fullAddress(x, geo.data?.cities, geo.data?.districts)
  const mins = x.scheduled_at ? Math.round((new Date(x.scheduled_at).getTime() - now) / 60000) : null
  const isToday = x.scheduled_at && wDate(x.scheduled_at) === todayW()
  return (
    <motion.article className={`job-hero${fresh.has(x.id) ? ' fresh-hero' : ''}`} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
      <div className="jh-top">
        <div>
          <div className="jh-time">{x.scheduled_at ? wTime(x.scheduled_at) : '—'}</div>
          <div className="jh-sub">
            {[
              x.scheduled_at && !isToday ? fmtDay(wDate(x.scheduled_at), lang, { weekday: 'long', day: 'numeric', month: 'long' }) : '',
              isToday && mins !== null && x.status === 'scheduled' ? (mins >= 0 ? t('mt.inMin', { n: mins }) : t('mt.late', { n: -mins })) : '',
              t('mt.duration', { n: x.duration_min }),
            ].filter(Boolean).join(' · ')}
          </div>
        </div>
        <StatusBadge status={x.status} pill />
      </div>
      <Link to={`/zlecenia/${x.id}`} className="jh-body">
        <div className="jh-num">{x.number}{x.urgent && <span className="tag urgent" style={{ marginLeft: 8 }}>{t('tk.urgentTag')}</span>}</div>
        <p className="jh-desc">{x.description}</p>
        {addr && <div className="jh-addr"><MapPin size={18} />{addr}</div>}
        {servicePrice(x) != null && (
          <div className="jh-addr"><Wallet size={18} />{t('mt.servicePrice')}: {fmtMoney(servicePrice(x))}</div>
        )}
      </Link>
      <div className="jh-quick">
        {addr && <a className="btn btn-white btn-lg" href={mapsHref(addr)} target="_blank" rel="noreferrer"><Navigation size={20} />{t('common.navigate')}</a>}
        <a className="btn btn-white btn-lg" href={telHref(x.phone)}><Phone size={20} />{t('common.call')}</a>
      </div>
      <JobActions x={x} />
    </motion.article>
  )
}

export function JobRow({ x }: { x: Ticket }) {
  const { lang } = useT()
  const geo = useGeo()
  const { fresh } = useLive()
  const addr = fullAddress(x, geo.data?.cities, geo.data?.districts)
  return (
    <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
      <Link to={`/zlecenia/${x.id}`} className={`job-row${fresh.has(x.id) ? ' fresh' : ''}`}>
        <div className="jr-time">
          <span className="display strong" style={{ fontSize: 22 }}>{x.scheduled_at ? wTime(x.scheduled_at) : '—'}</span>
          <span className="xs muted">{x.scheduled_at && wDate(x.scheduled_at) !== todayW() ? fmtDay(wDate(x.scheduled_at), lang, { weekday: 'short', day: 'numeric', month: 'numeric' }) : ''}</span>
        </div>
        <div className="grow" style={{ minWidth: 0 }}>
          <div className="row gap-6" style={{ flexWrap: 'wrap', rowGap: 2 }}><span className="strong nowrap">{x.number}</span><StatusBadge status={x.status} /></div>
          <div className="ellipsis" style={{ fontSize: 15 }}>{x.description}</div>
          {addr && <div className="xs muted ellipsis">{addr}</div>}
        </div>
        {listPrice(x) != null && <span className={`num nowrap${x.final_price != null ? ' strong' : ' muted'}`} style={{ fontSize: 15 }}>{fmtMoney(listPrice(x))}</span>}
      </Link>
    </motion.div>
  )
}
