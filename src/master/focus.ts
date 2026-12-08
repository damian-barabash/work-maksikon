import type { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { Ticket } from '../lib/types'

/** the focus screen takes over Today from this many minutes before the visit */
export const FOCUS_LEAD_MIN = 60
/** …and stays (if the master never pressed anything) until this long after the planned end */
const FOCUS_TAIL_MIN = 180

/** job the master should be looking at right now: active one first, else a visit starting within the hour */
export function pickFocus(list: Ticket[] | undefined, now: number): Ticket | undefined {
  const open = (list ?? []).filter((x) => x.status !== 'done' && x.status !== 'cancelled')
  const by = (a: Ticket, b: Ticket) => (a.scheduled_at ?? '').localeCompare(b.scheduled_at ?? '')
  const active = open.filter((x) => x.status === 'in_progress').sort(by)[0] ?? open.filter((x) => x.status === 'en_route').sort(by)[0]
  if (active) return active
  return open.filter((x) => {
    if (!x.scheduled_at) return false
    const s = new Date(x.scheduled_at).getTime()
    return now >= s - FOCUS_LEAD_MIN * 60_000 && now <= s + (x.duration_min + FOCUS_TAIL_MIN) * 60_000
  }).sort(by)[0]
}

/** phase of the job flow (drives the step indicator and the main button) */
export type Phase = 'drive' | 'arrive' | 'work' | 'close'
export function phaseOf(x: Ticket): Phase {
  if (x.status === 'in_progress') return x.work_finished_at ? 'close' : 'work'
  if (x.status === 'en_route') return 'arrive'
  return 'drive'
}

/** optimistic patch of one ticket in every master cache */
export function patchTicket(qc: QueryClient, id: string, p: Partial<Ticket>) {
  qc.setQueryData<Ticket[]>(['myTickets'], (l) => l?.map((y) => (y.id === id ? { ...y, ...p } : y)))
  qc.setQueryData<Ticket>(['ticket', id], (y) => (y ? { ...y, ...p } : y))
}

export const buzz = (p: number | number[] = 40) => { try { navigator.vibrate?.(p) } catch { /* unsupported */ } }

/** full-screen overlay: lock page scroll and make the page under it inert (screen readers, focus, taps).
 *  Ref-counted: the job screen and the "done" screen may overlap during their transition. */
let takeovers = 0
export function useTakeover() {
  useEffect(() => {
    const root = document.getElementById('root')
    if (takeovers++ === 0) { document.body.style.overflow = 'hidden'; root?.setAttribute('inert', '') }
    return () => { if (--takeovers === 0) { document.body.style.overflow = ''; root?.removeAttribute('inert') } }
  }, [])
}
