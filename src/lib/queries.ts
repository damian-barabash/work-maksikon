import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { SUPABASE_URL, supabase } from './supabase'
import { must } from './errors'
import { useAuth } from './auth'
import type {
  PriceBreakdown, Application, Balance, Category, City, District, JobReport, Master, MasterFull, MasterState, Outbox, Profile,
  Schedule, Service, Settings, Settlement, Ticket, TicketEvent,
} from './types'
import { addDays, dayRangeIso } from './time'

const num = (v: unknown) => (v === null || v === undefined ? v : Number(v)) as number

// numeric columns come back as strings from PostgREST → normalize
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v))
const normTicket = (t: Ticket): Ticket => ({
  ...t,
  agreed_price: numOrNull(t.agreed_price),
  final_price: numOrNull(t.final_price),
  travel_fee: numOrNull(t.travel_fee),
  materials_trip: !!t.materials_trip,
  details: t.details ?? {},
  photos: t.photos ?? [],
  after_photos: t.after_photos ?? [],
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
      return {
        ...s, default_commission_pct: Number(s.default_commission_pct), travel_fee: Number(s.travel_fee), estimate_spread_pct: Number(s.estimate_spread_pct),
        materials_trip_fee: Number(s.materials_trip_fee ?? 70), materials_trip_min: Number(s.materials_trip_min ?? 70),
        overtime_step_min: Number(s.overtime_step_min ?? 60) as Settings['overtime_step_min'],
        default_included_min: Number(s.default_included_min ?? 90), default_hourly_rate: Number(s.default_hourly_rate ?? 100),
      }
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
        included_min: Number(x.included_min ?? 90), hourly_rate: Number(x.hourly_rate ?? 100),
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
      const everyone = must(p) as Profile[]
      // closed accounts (deleted_at) stay resolvable by id (history) but are hidden from every list
      const profiles = everyone.filter((x) => !x.deleted_at)
      const live = new Set(profiles.map((x) => x.id))
      const masters = (must(m) as Master[]).map((x) => ({ ...x, commission_pct: x.commission_pct === null ? null : Number(x.commission_pct), rating_avg: x.rating_avg === null ? null : Number(x.rating_avg) }))
      const byId = new Map(everyone.map((x) => [x.id, x]))
      const all: MasterFull[] = masters.filter((x) => byId.has(x.id)).map((x) => ({ ...x, profile: byId.get(x.id)! }))
      all.sort((a, b) => a.profile.full_name.localeCompare(b.profile.full_name, 'pl'))
      return { profiles, byId, masters: all.filter((x) => live.has(x.id)), masterById: new Map(all.map((x) => [x.id, x])) }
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

/** service price of a ticket (without dojazd): office override, else the estimate's exact price */
export function servicePrice(t: Ticket): number | null {
  if (t.agreed_price != null) return t.agreed_price
  const e = t.ai_estimate
  const v = e?.price ?? e?.low
  return v == null ? null : Number(v)
}
/** price to show in lists: final when the job is closed, else the service price */
export const listPrice = (t: Ticket) => (t.final_price != null ? t.final_price : servicePrice(t))

export const JOB_PHOTOS_URL = `${SUPABASE_URL}/storage/v1/object/public/job-photos/`
export const jobPhotoUrl = (path: string) => JOB_PHOTOS_URL + path.split('/').map(encodeURIComponent).join('/')

const normBreakdown = (b: Record<string, unknown> | null): PriceBreakdown | null => {
  if (!b) return null
  const o = { ...b } as Record<string, unknown>
  for (const k of ['base', 'travel', 'travel_max', 'trip', 'trip_fee', 'trip_min', 'included_min', 'allowed_min', 'worked_min', 'extra_min', 'overtime_step_min', 'overtime_units', 'hourly_rate', 'overtime', 'total', 'materials_client'])
    if (o[k] !== undefined && o[k] !== null) o[k] = Number(o[k])
  return o as unknown as PriceBreakdown
}
export const normPrice = normBreakdown

/** live price for a ticket (`ticket_price_preview`, staff or its master). `travel` = dojazd the master plans to charge. */
export function usePricePreview(ticketId: string | undefined, opts: { travel?: number | null; enabled?: boolean; dep?: unknown } = {}) {
  const { travel = null, enabled = true, dep } = opts
  return useQuery({
    queryKey: ['pricePreview', ticketId, travel, dep ?? null], enabled: !!ticketId && enabled, staleTime: 20_000,
    placeholderData: (prev) => prev,
    queryFn: async () => normBreakdown(must(await supabase.rpc('ticket_price_preview', { p_ticket: ticketId, p_travel: travel })) as Record<string, unknown> | null),
  })
}

/** recompute a breakdown locally for "now" (timer ticks every second without asking the server) */
export function livePrice(pv: PriceBreakdown, t: Pick<Ticket, 'work_started_at' | 'work_finished_at' | 'materials_trip'>, now: number, travel?: number): PriceBreakdown {
  const end = t.work_finished_at ? new Date(t.work_finished_at).getTime() : now
  const worked = t.work_started_at ? Math.max(0, Math.ceil((end - new Date(t.work_started_at).getTime()) / 60000)) : 0
  const trip = t.materials_trip ? pv.trip_fee : 0
  const allowed = pv.included_min + (t.materials_trip ? pv.trip_min : 0)
  const extra = Math.max(0, worked - allowed)
  const step = pv.overtime_step_min || 60
  const units = Math.ceil(extra / step)
  const overtime = Math.round(units * pv.hourly_rate * step / 60 * 100) / 100
  const tr = travel ?? pv.travel
  return { ...pv, travel: tr, materials_trip: t.materials_trip, trip, allowed_min: allowed, worked_min: worked, extra_min: extra, overtime_units: units, overtime, total: pv.base + tr + trip + overtime }
}
