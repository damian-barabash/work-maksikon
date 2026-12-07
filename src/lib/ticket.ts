import type { City, District, Schedule, Ticket, Trade, DayKey, Interval } from './types'
import { DAY_KEYS } from './types'
import { isoDow, toMin, wDate, wMinutes, weekStartOf } from './time'

export const ticketTrade = (t: Ticket): Trade | null => (t.trade ?? (t.ai_estimate?.trade as Trade | undefined) ?? null)

export function districtName(slug: string | null, districts: District[] | undefined) {
  if (!slug) return ''
  return districts?.find((d) => d.slug === slug || d.name === slug)?.name ?? slug
}
export function cityName(id: string | null, cities: City[] | undefined) {
  if (!id) return ''
  return cities?.find((c) => c.id === id)?.name ?? ''
}
export function fullAddress(t: Ticket, cities?: City[], districts?: District[]) {
  return [t.address, t.postal_code, districtName(t.district, districts), cityName(t.city_id, cities)].filter(Boolean).join(', ')
}

/** intervals for a master on a Warsaw date, or null when no schedule submitted for that week */
export function dayIntervals(schedules: Schedule[] | undefined, masterId: string, date: string): Interval[] | null {
  const ws = weekStartOf(date)
  const s = schedules?.find((x) => x.master_id === masterId && x.week_start === ws)
  if (!s) return null
  const key: DayKey = DAY_KEYS[isoDow(date) - 1]
  return (s.days?.[key] ?? []).filter((i) => i.from && i.to)
}

export function insideIntervals(intervals: Interval[], startMin: number, durMin: number) {
  return intervals.some((i) => toMin(i.from) <= startMin && startMin + durMin <= toMin(i.to))
}

/** other visits of this master overlapping [start, start+dur) on the same day */
export function conflicts(all: Ticket[] | undefined, masterId: string, startIso: string, durMin: number, selfId?: string) {
  const s = new Date(startIso).getTime(), e = s + durMin * 60_000
  return (all ?? []).filter((x) => x.id !== selfId && x.master_id === masterId && x.scheduled_at && x.status !== 'cancelled' && x.status !== 'done'
    && new Date(x.scheduled_at).getTime() < e && new Date(x.scheduled_at).getTime() + x.duration_min * 60_000 > s)
}
export const visitsOn = (all: Ticket[] | undefined, masterId: string, date: string) =>
  (all ?? []).filter((x) => x.master_id === masterId && x.scheduled_at && wDate(x.scheduled_at) === date && x.status !== 'cancelled')
export { wMinutes }
