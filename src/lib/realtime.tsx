import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { RealtimeChannel, RealtimePostgresChangesPayload } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { useAuth } from './auth'
import { useT } from './i18n'
import { useToast } from '../ui/Toast'
import { normalize } from './queries'
import { fmtDateTime } from './format'
import type { Application, Master, Ticket } from './types'

export type ConnState = 'live' | 'connecting' | 'offline'

type Ctx = {
  conn: ConnState
  /** new tickets since the office last opened the list */
  unseen: number
  markSeen: () => void
  /** ids that just arrived (for highlight animations) */
  fresh: Set<string>
  sound: boolean
  setSound: (v: boolean) => void
}
const RtCtx = createContext<Ctx>({ conn: 'connecting', unseen: 0, markSeen: () => {}, fresh: new Set(), sound: false, setSound: () => {} })
export const useLive = () => useContext(RtCtx)

// ───────── system notifications ─────────
export function notifyPermission(): NotificationPermission | 'unsupported' {
  return 'Notification' in window ? Notification.permission : 'unsupported'
}
export async function askNotify(): Promise<NotificationPermission | 'unsupported'> {
  if (!('Notification' in window)) return 'unsupported'
  if (Notification.permission !== 'default') return Notification.permission
  return Notification.requestPermission()
}
async function systemNotify(title: string, body: string, url: string, tag: string) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return
  if (document.visibilityState === 'visible' && document.hasFocus()) return
  const opts: NotificationOptions & { renotify?: boolean } = { body, tag, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', data: { url }, renotify: true }
  try {
    const reg = await navigator.serviceWorker?.getRegistration()
    if (reg) { await reg.showNotification(title, opts); return }
  } catch { /* fall back */ }
  try {
    const n = new Notification(title, opts)
    n.onclick = () => { window.focus(); window.history.pushState({}, '', url); window.dispatchEvent(new PopStateEvent('popstate')); n.close() }
  } catch { /* some mobile browsers only allow SW notifications */ }
}

// ───────── sound (two soft tones, WebAudio, no asset) ─────────
let actx: AudioContext | null = null
function chime() {
  try {
    actx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)()
    const t0 = actx.currentTime
    ;[[880, 0], [1320, 0.13]].forEach(([f, d]) => {
      const o = actx!.createOscillator(), g = actx!.createGain()
      o.type = 'sine'; o.frequency.value = f
      g.gain.setValueAtTime(0.0001, t0 + d)
      g.gain.exponentialRampToValueAtTime(0.18, t0 + d + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.35)
      o.connect(g).connect(actx!.destination); o.start(t0 + d); o.stop(t0 + d + 0.4)
    })
  } catch { /* audio blocked */ }
}

// ───────── cache helpers ─────────
function upsertTicket(qc: QueryClient, row: Ticket, removeIfMissing = false) {
  const t = normalize.ticket(row)
  for (const key of [['tickets'], ['myTickets']] as const) {
    qc.setQueriesData<Ticket[]>({ queryKey: key }, (list) => {
      if (!list) return list
      const i = list.findIndex((x) => x.id === t.id)
      if (i === -1) return removeIfMissing ? list : [t, ...list]
      const copy = list.slice(); copy[i] = t; return copy
    })
  }
  qc.setQueryData(['ticket', t.id], t)
}
function findTicket(qc: QueryClient, id: string): Ticket | undefined {
  for (const key of [['tickets'], ['myTickets']] as const)
    for (const [, list] of qc.getQueriesData<Ticket[]>({ queryKey: key })) {
      const hit = list?.find((x) => x.id === id)
      if (hit) return hit
    }
  return qc.getQueryData<Ticket>(['ticket', id])
}

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { profile, isStaff, isMaster, isAdmin } = useAuth()
  const { t, lang } = useT()
  const toast = useToast()
  const qc = useQueryClient()
  const nav = useNavigate()
  const [conn, setConn] = useState<ConnState>('connecting')
  const [unseen, setUnseen] = useState(0)
  const [fresh, setFresh] = useState<Set<string>>(new Set())
  const [sound, setSoundState] = useState(() => localStorage.getItem('mk-sound') === '1')
  const soundRef = useRef(sound)
  soundRef.current = sound
  const setSound = useCallback((v: boolean) => { localStorage.setItem('mk-sound', v ? '1' : '0'); setSoundState(v); if (v) chime() }, [])

  // keep latest closures for the channel handlers without resubscribing
  const ctx = useRef({ t, lang, toast, nav, isStaff, isMaster, isAdmin, uid: profile?.id })
  ctx.current = { t, lang, toast, nav, isStaff, isMaster, isAdmin, uid: profile?.id }

  const addFresh = useCallback((id: string) => {
    setFresh((s) => new Set(s).add(id))
    window.setTimeout(() => setFresh((s) => { const n = new Set(s); n.delete(id); return n }), 4000)
  }, [])

  useEffect(() => {
    if (!profile) return
    let channel: RealtimeChannel | null | undefined = null
    let retry: number | undefined
    let disposed = false

    const onTicket = (p: RealtimePostgresChangesPayload<Ticket>) => {
      const c = ctx.current
      if (p.eventType === 'DELETE') {
        const id = (p.old as Partial<Ticket>).id
        if (id) for (const key of [['tickets'], ['myTickets']] as const) qc.setQueriesData<Ticket[]>({ queryKey: key }, (l) => l?.filter((x) => x.id !== id))
        return
      }
      const row = p.new as Ticket
      const before = findTicket(qc, row.id)
      upsertTicket(qc, row)
      qc.invalidateQueries({ queryKey: ['scheduled'] })

      if (c.isStaff && p.eventType === 'INSERT') {
        setUnseen((n) => n + 1)
        addFresh(row.id)
        if (soundRef.current) chime()
        const title = c.t('tk.newToast', { number: row.number })
        const sub = row.description.slice(0, 90)
        c.toast.push({ kind: 'live', title, sub, action: { label: c.t('common.open'), onClick: () => c.nav(`/zlecenia/${row.id}`) } })
        systemNotify(title, sub, `/zlecenia/${row.id}`, row.id)
      }

      if (c.isMaster && row.master_id === c.uid) {
        const when = row.scheduled_at ? fmtDateTime(row.scheduled_at, c.lang) : ''
        const url = `/zlecenia/${row.id}`
        let title: string | null = null
        if (!before || before.master_id !== c.uid) title = c.t('live.assigned', { number: row.number })
        else if (row.status === 'cancelled' && before.status !== 'cancelled') title = c.t('live.cancelled', { number: row.number })
        else if (before.scheduled_at !== row.scheduled_at && row.scheduled_at) title = c.t('live.rescheduled', { number: row.number })
        if (title) {
          addFresh(row.id)
          const sub = [when, row.address].filter(Boolean).join(' · ')
          c.toast.push({ kind: 'live', title, sub, action: { label: c.t('common.open'), onClick: () => c.nav(url) } })
          try { navigator.vibrate?.([120, 60, 120]) } catch { /* not supported */ }
          if (soundRef.current) chime()
          systemNotify(title, sub, url, row.id)
        }
      }
    }

    const subscribe = () => {
      if (disposed) return
      setConn('connecting')
      const ch = supabase.channel(`mk-live-${profile.id}-${Date.now()}`)
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'tickets' }, onTicket)
      ch.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'ticket_events' }, (p) => {
        const tid = (p.new as { ticket_id: string }).ticket_id
        qc.invalidateQueries({ queryKey: ['events', tid] })
      })
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'masters' }, (p) => {
        const c = ctx.current
        const row = p.new as Master
        if (c.isStaff && p.eventType === 'UPDATE' && row.contract_status === 'pending') {
          const people = qc.getQueryData<{ masterById: Map<string, { contract_status: string; contract_path: string | null; profile: { full_name: string } }> }>(['people'])
          const prev = people?.masterById.get(row.id)
          if (prev && (prev.contract_status !== 'pending' || prev.contract_path !== row.contract_path)) {
            c.toast.push({ kind: 'live', title: c.t('live.contractUploaded', { name: prev.profile.full_name }), action: { label: c.t('common.open'), onClick: () => c.nav(`/fachowcy/${row.id}?tab=contract`) } })
          }
        }
        if (c.isMaster && row.id === c.uid && p.eventType === 'UPDATE') {
          const st = qc.getQueryData<{ contract_status: string }>(['masterState'])
          if (st && st.contract_status === 'pending' && row.contract_status !== 'pending') c.toast.push({ kind: 'live', title: c.t('live.contractReviewed') })
          qc.invalidateQueries({ queryKey: ['masterState'] })
        }
        qc.invalidateQueries({ queryKey: ['people'] })
      })
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => qc.invalidateQueries({ queryKey: ['people'] }))
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'schedules' }, () => {
        qc.invalidateQueries({ queryKey: ['schedules'] })
        qc.invalidateQueries({ queryKey: ['masterState'] })
      })
      if (ctx.current.isStaff) {
        ch.on('postgres_changes', { event: '*', schema: 'public', table: 'applications' }, (p) => {
          qc.invalidateQueries({ queryKey: ['applications'] })
          if (p.eventType === 'INSERT') {
            const a = p.new as Application
            const c = ctx.current
            const title = c.t('live.newApplication', { name: a.full_name })
            c.toast.push({ kind: 'live', title, action: { label: c.t('common.open'), onClick: () => c.nav(`/rekrutacja/${a.id}`) } })
            systemNotify(title, a.trades.join(', '), `/rekrutacja/${a.id}`, a.id)
          }
        })
      }
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'job_reports' }, (p) => {
        const tid = (p.new as { ticket_id?: string })?.ticket_id
        qc.invalidateQueries({ queryKey: ['reports'] })
        qc.invalidateQueries({ queryKey: ['balances'] })
        if (tid) qc.invalidateQueries({ queryKey: ['report', tid] })
      })
      ch.on('postgres_changes', { event: '*', schema: 'public', table: 'settlements' }, (p) => {
        qc.invalidateQueries({ queryKey: ['settlements'] })
        qc.invalidateQueries({ queryKey: ['balances'] })
        const c = ctx.current
        if (c.isMaster && p.eventType === 'INSERT') c.toast.push({ kind: 'live', title: c.t('live.settlement') })
      })
      ch.subscribe((status) => {
        if (disposed) return
        if (status === 'SUBSCRIBED') {
          setConn('live')
          // catch up on anything missed while disconnected
          qc.invalidateQueries({ predicate: (q) => ['tickets', 'myTickets', 'masterState', 'people', 'schedules', 'applications'].includes(String(q.queryKey[0])) })
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          setConn(navigator.onLine ? 'connecting' : 'offline')
          if (status !== 'CLOSED') {
            window.clearTimeout(retry)
            retry = window.setTimeout(() => { if (channel) supabase.removeChannel(channel); channel = subscribe() }, 4000)
          }
        }
      })
      return ch
    }

    channel = subscribe()
    // token refresh → realtime needs the fresh JWT for RLS
    const { data: authSub } = supabase.auth.onAuthStateChange((ev, s) => {
      if (ev === 'TOKEN_REFRESHED' && s) supabase.realtime.setAuth(s.access_token)
    })
    const onOnline = () => { setConn('connecting'); if (channel) supabase.removeChannel(channel); channel = subscribe() }
    const onOffline = () => setConn('offline')
    const onVisible = () => {
      if (document.visibilityState === 'visible' && channel && channel.state !== 'joined') onOnline()
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      disposed = true
      window.clearTimeout(retry)
      authSub.subscription.unsubscribe()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisible)
      if (channel) supabase.removeChannel(channel)
    }
  }, [profile?.id, qc, addFresh]) // eslint-disable-line react-hooks/exhaustive-deps

  // service worker → notification click navigates inside the SPA
  useEffect(() => {
    const onMsg = (e: MessageEvent) => { if (e.data?.type === 'navigate' && typeof e.data.url === 'string') nav(e.data.url) }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
  }, [nav])

  const value = useMemo<Ctx>(() => ({ conn, unseen, markSeen: () => setUnseen(0), fresh, sound, setSound }), [conn, unseen, fresh, sound, setSound])
  return <RtCtx.Provider value={value}>{children}</RtCtx.Provider>
}
