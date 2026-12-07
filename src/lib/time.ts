// All calendar logic runs in Europe/Warsaw, independent of the device timezone.
export const TZ = 'Europe/Warsaw'

const partsFmt = new Intl.DateTimeFormat('en-GB', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function wallParts(d: Date) {
  const p: Record<string, string> = {}
  for (const x of partsFmt.formatToParts(d)) p[x.type] = x.value
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second }
}

/** offset (ms) of Warsaw vs UTC at instant `ms` */
function offsetAt(ms: number) {
  const w = wallParts(new Date(ms))
  return Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s) - Math.floor(ms / 1000) * 1000
}

/** 'YYYY-MM-DD' in Warsaw for an instant */
export function wDate(x: string | Date | number = new Date()): string {
  const w = wallParts(new Date(x))
  return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`
}
/** 'HH:MM' in Warsaw */
export function wTime(x: string | Date | number): string {
  const w = wallParts(new Date(x))
  return `${String(w.h).padStart(2, '0')}:${String(w.mi).padStart(2, '0')}`
}
/** minutes since Warsaw midnight */
export function wMinutes(x: string | Date | number): number {
  const w = wallParts(new Date(x))
  return w.h * 60 + w.mi
}
/** Warsaw wall date+time → UTC ISO string */
export function warsawToIso(date: string, time: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const [h, mi] = time.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, h, mi)
  let ms = guess - offsetAt(guess)
  ms = guess - offsetAt(ms)
  return new Date(ms).toISOString()
}
export const todayW = () => wDate(new Date())

/** date arithmetic on 'YYYY-MM-DD' strings (timezone-free) */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return t.toISOString().slice(0, 10)
}
export function isoDow(date: string): number {
  const [y, m, d] = date.split('-').map(Number)
  const g = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return g === 0 ? 7 : g
}
export const weekStartOf = (date: string) => addDays(date, 1 - isoDow(date))
export const monthStartOf = (date: string) => date.slice(0, 8) + '01'
export function monthEndOf(date: string) {
  const [y, m] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)
}
export function addMonths(date: string, n: number) {
  const [y, m] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 10)
}
export function daysBetween(a: string, b: string) {
  const pa = a.split('-').map(Number), pb = b.split('-').map(Number)
  return Math.round((Date.UTC(pb[0], pb[1] - 1, pb[2]) - Date.UTC(pa[0], pa[1] - 1, pa[2])) / 86400000)
}
/** UTC ISO range covering Warsaw dates [from, to] inclusive */
export function dayRangeIso(from: string, to: string): [string, string] {
  return [warsawToIso(from, '00:00'), warsawToIso(addDays(to, 1), '00:00')]
}
export const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
export const toMin = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0) }
