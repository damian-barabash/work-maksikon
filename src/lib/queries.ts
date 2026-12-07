import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { supabase } from './supabase'
import { must } from './errors'
import { useAuth } from './auth'
import type {
  Application, Balance, Category, City, District, JobReport, Master, MasterFull, MasterState, Outbox, Profile,
  Schedule, Service, Settings, Settlement, Ticket, TicketEvent,
} from './types'
import { addDays, dayRangeIso } from './time'

const num = (v: unknown) => (v === null || v === undefined ? v : Number(v)) as number

// numeric columns come back as strings from PostgREST → normalize
const normTicket = (t: Ticket): Ticket => ({
  ...t,
  agreed_price: t.agreed_price === null ? null : Number(t.agreed_price),
  details: t.details ?? {},
  photos: t.photos ?? [],
})
const normReport = (r: JobReport): JobReport => ({
  ...r,
  cash_amount: num(r.cash_amount), card_amount: num(r.card_amount), materials_amount: num(r.materials_amount),
  total: num(r.total), commission_pct: num(r.commission_pct), company_share: num(r.company_share), master_share: num(r.master_share),
})
const normSettlement = (s: Settlement): Settlement => ({ ...s, amount: num(s.amount) })
const normBalance = (b: Balance): Balance => {
  const o = { ...b } as Record<string, unknown>
  for (const k of ['gross', 'cash', 'card', 'materials', 'company_share', 'master_share', 'handed_over', 'paid_out', 'corrections', 'cash_on_hand', 'balance', 'jobs'])
    o[k] = Number(o[k] ?? 0)
  return o as unknown as Balance
}
export const normalize = { ticket: normTicket, report: normReport, settlement: normSettlement }

const LONG = 5 * 60_000

export function useSettings() {
  return useQuery({
    queryKey: ['settings'], staleTime: LONG,
    queryFn: async () => {
      const s = must(await supabase.from('settings').select('*').eq('id', 1).single()) as Settings
      return { ...s, default_commission_pct: Number(s.default_commission_pct), travel_fee: Number(s.travel_fee), estimate_spread_pct: Number(s.estimate_spread_pct) }
    },
  })
}

export function useGeo() {
  return useQuery({
    queryKey: ['geo'], staleTime: LONG,
    queryFn: async () => {
      const [c, d] = await Promise.all([
        supabase.from('cities').select('*').order('sort').order('name'),
        supabase.from('districts').select('*').order('sort').order('name'),
      ])
      return { cities: must(c) as City[], districts: must(d) as District[] }
    },
  })
}

export function useCatalog(enabled = true) {
  return useQuery({
    queryKey: ['catalog'], staleTime: LONG, enabled,
    queryFn: async () => {
      const [c, s] = await Promise.all([
        supabase.from('service_categories').select('*').order('sort'),
        supabase.from('services').select('*').order('sort').order('code'),
      ])
      const services = (must(s) as Service[]).map((x) => ({
        ...x, price_min: x.price_min === null ? null : Number(x.price_min), price_max: x.price_max === null ? null : Number(x.price_max),
      }))
      return { categories: must(c) as Category[], services }
    },
  })
}

/** Staff: everyone (profiles + masters). Master: only self. */
export function usePeople() {
  const { profile } = useAuth()
  return useQuery({
    queryKey: ['people'], enabled: !!profile, staleTime: 60_000,
    queryFn: async () => {
      const [p, m] = await Promise.all([
        supabase.from('profiles').select('*').order('full_name'),
        supabase.from('masters').select('*'),
      ])
      const profiles = must(p) as Profile[]
      const masters = (must(m) as Master[]).map((x) => ({ ...x, commission_pct: x.commission_pct === null ? null : Number(x.commission_pct), rating_avg: x.rating_avg === null ? null : Number(x.rating_avg) }))
      const byId = new Map(profiles.map((x) => [x.id, x]))
      const full: MasterFull[] = masters.filter((x) => byId.has(x.id)).map((x) => ({ ...x, profile: byId.get(x.id)! }))
      full.sort((a, b) => a.profile.full_name.localeCompare(b.profile.full_name, 'pl'))
      return { profiles, byId, masters: full, masterById: new Map(full.map((x) => [x.id, x])) }
    },
  })
}

export const OPEN_STATUSES = ['new', 'contacted', 'scheduled', 'en_route', 'in_progress'] as const

/** Staff ticket list: all open + everything touched in the last `days` days. */
export function useTickets(days = 60) {
  return useQuery({
    queryKey: ['tickets', days], staleTime: 30_000,
    queryFn: async () => {
      const since = new Date(Date.now() - days * 86400_000).toISOString()
      const rows = must(await supabase.from('tickets').select('*')
        .or(`status.in.(${OPEN_STATUSES.join(',')}),updated_at.gte.${since}`)
        .order('created_at', { ascending: false }).limit(2000)) as Ticket[]
      return rows.map(normTicket)
    },
  })
}

export function useTicket(id: string | undefined) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: ['ticket', id], enabled: !!id,
    initialData: () => findTicketInLists(qc, id),
    initialDataUpdatedAt: 0,
    queryFn: async () => normTicket(must(await supabase.from('tickets').select('*').eq('id', id!).single()) as Ticket),
  })
}
function findTicketInLists(qc: QueryClient, id?: string) {
  if (!id) return undefined
  for (const [, list] of qc.getQueriesData<Ticket[]>({ queryKey: ['tickets'] })) {
    const hit = list?.find((t) => t.id === id)
    if (hit) return hit
  }
  for (const [, list] of qc.getQueriesData<Ticket[]>({ queryKey: ['myTickets'] })) {
    const hit = list?.find((t) => t.id === id)
    if (hit) return hit
  }
  return undefined
}

export function useTicketEvents(id: string | undefined) {
  return useQuery({
    queryKey: ['events', id], enabled: !!id,
    queryFn: async () => must(await supabase.from('ticket_events').select('*').eq('ticket_id', id!).order('at', { ascending: true })) as TicketEvent[],
  })
}

export function useReport(ticketId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['report', ticketId], enabled: !!ticketId && enabled,
    queryFn: async () => {
      const r = must(await supabase.from('job_reports').select('*').eq('ticket_id', ticketId!).maybeSingle()) as JobReport | null
      return r ? normReport(r) : null
    },
  })
}

/** schedules for [fromWeek .. toWeek] (week starts, inclusive) */
export function useSchedules(fromWeek: string, toWeek: string = fromWeek, masterId?: string) {
  return useQuery({
    queryKey: ['schedules', fromWeek, toWeek, masterId ?? 'all'],
    queryFn: async () => {
      let q = supabase.from('schedules').select('*').gte('week_start', fromWeek).lte('week_start', toWeek)
      if (masterId) q = q.eq('master_id', masterId)
      return must(await q) as Schedule[]
    },
  })
}

export function useApplications() {
  return useQuery({
    queryKey: ['applications'], staleTime: 30_000,
    queryFn: async () => must(await supabase.from('applications').select('*').order('created_at', { ascending: false }).limit(1000)) as Application[],
  })
}

export function useBalances(enabled = true) {
  return useQuery({
    queryKey: ['balances'], enabled,
    queryFn: async () => (must(await supabase.from('master_balances').select('*')) as Balance[]).map(normBalance),
  })
}

export function useReports(from: string, to: string, masterId?: string, enabled = true) {
  return useQuery({
    queryKey: ['reports', from, to, masterId ?? 'all'], enabled,
    queryFn: async () => {
      const [a, b] = dayRangeIso(from, to)
      let q = supabase.from('job_reports').select('*').gte('created_at', a).lt('created_at', b).order('created_at', { ascending: false })
      if (masterId) q = q.eq('master_id', masterId)
      return (must(await q) as JobReport[]).map(normReport)
    },
  })
}

export function useSettlements(masterId?: string, enabled = true) {
  return useQuery({
    queryKey: ['settlements', masterId ?? 'all'], enabled,
    queryFn: async () => {
      let q = supabase.from('settlements').select('*').order('created_at', { ascending: false }).limit(500)
      if (masterId) q = q.eq('master_id', masterId)
      return (must(await q) as Settlement[]).map(normSettlement)
    },
  })
}

export function useOutbox(enabled = true) {
  return useQuery({
    queryKey: ['outbox'], enabled,
    queryFn: async () => must(await supabase.from('email_outbox').select('id,to_email,template,lang,status,attempts,error,created_at,sent_at').order('id', { ascending: false }).limit(200)) as Outbox[],
  })
}

export function useMasterState(enabled = true) {
  return useQuery({
    queryKey: ['masterState'], enabled, staleTime: 15_000,
    queryFn: async () => must(await supabase.rpc('master_state')) as MasterState,
  })
}

/** master: own tickets (RLS) — open ones + last 120 days */
export function useMyTickets(enabled = true) {
  return useQuery({
    queryKey: ['myTickets'], enabled, refetchInterval: 60_000,
    queryFn: async () => {
      const since = new Date(Date.now() - 120 * 86400_000).toISOString()
      const rows = must(await supabase.from('tickets').select('*')
        .or(`status.in.(${OPEN_STATUSES.join(',')}),updated_at.gte.${since}`)
        .order('scheduled_at', { ascending: true, nullsFirst: false }).limit(500)) as Ticket[]
      return rows.map(normTicket)
    },
  })
}

/** signed URL helper with cache */
const signedCache = new Map<string, { url: string; exp: number }>()
export async function signedUrl(bucket: string, path: string, seconds = 3600): Promise<string | null> {
  const key = bucket + '/' + path
  const hit = signedCache.get(key)
  if (hit && hit.exp > Date.now() + 60_000) return hit.url
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, seconds)
  if (error || !data) return null
  signedCache.set(key, { url: data.signedUrl, exp: Date.now() + seconds * 1000 })
  return data.signedUrl
}
export function useSignedUrls(bucket: string, paths: (string | null | undefined)[]) {
  const clean = paths.filter(Boolean) as string[]
  return useQuery({
    queryKey: ['signed', bucket, ...clean], enabled: clean.length > 0, staleTime: 30 * 60_000,
    queryFn: async () => Promise.all(clean.map(async (p) => ({ path: p, url: await signedUrl(bucket, p) }))),
  })
}

/** tickets scheduled in a Warsaw date range (for calendar / conflicts) */
export function useScheduledTickets(from: string, to: string) {
  return useQuery({
    queryKey: ['scheduled', from, to],
    queryFn: async () => {
      const [a, b] = dayRangeIso(from, to)
      const rows = must(await supabase.from('tickets').select('*').gte('scheduled_at', a).lt('scheduled_at', b).neq('status', 'cancelled')) as Ticket[]
      return rows.map(normTicket)
    },
  })
}
export const weekRange = (ws: string) => [ws, addDays(ws, 6)] as const
