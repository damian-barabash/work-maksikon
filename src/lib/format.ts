import type { Lang } from './types'
import { TZ } from './time'

const LOCALE: Record<Lang, string> = { pl: 'pl-PL', en: 'en-GB', ru: 'ru-RU' }
export const locale = (l: Lang) => LOCALE[l] ?? 'pl-PL'

// Money is always "1 234,50 zł" (Polish convention) regardless of UI language.
const money2 = new Intl.NumberFormat('pl-PL', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' as unknown as boolean })
const money0 = new Intl.NumberFormat('pl-PL', { maximumFractionDigits: 0, useGrouping: 'always' as unknown as boolean })
export function fmtMoney(v: number | string | null | undefined, opts: { decimals?: 'auto' | 2 | 0; sign?: boolean } = {}): string {
  if (v === null || v === undefined || v === '') return '—'
  const n = Number(v)
  if (!Number.isFinite(n)) return '—'
  const d = opts.decimals ?? 'auto'
  const abs = Math.abs(n)
  const body = d === 2 || (d === 'auto' && Math.round(abs * 100) % 100 !== 0) ? money2.format(abs) : money0.format(Math.round(abs))
  const sign = n < 0 ? '−' : opts.sign && n > 0 ? '+' : ''
  return `${sign}${body} zł`
}
export const fmtNum = (n: number, frac = 0) =>
  new Intl.NumberFormat('pl-PL', { maximumFractionDigits: frac, useGrouping: 'always' as unknown as boolean }).format(n)

export function fmtDate(x: string | Date, lang: Lang, o: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat(locale(lang), { timeZone: TZ, ...o }).format(new Date(x))
}
export function fmtDateTime(x: string | Date, lang: Lang) {
  return new Intl.DateTimeFormat(locale(lang), { timeZone: TZ, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(x))
}
/** for 'YYYY-MM-DD' strings (render at noon UTC so TZ never shifts the day) */
export function fmtDay(date: string, lang: Lang, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) {
  return new Intl.DateTimeFormat(locale(lang), { timeZone: 'UTC', ...o }).format(new Date(date + 'T12:00:00Z'))
}
export function relTime(x: string, lang: Lang) {
  const diff = (new Date(x).getTime() - Date.now()) / 1000
  const rtf = new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' })
  const a = Math.abs(diff)
  if (a < 60) return rtf.format(Math.round(diff), 'second')
  if (a < 3600) return rtf.format(Math.round(diff / 60), 'minute')
  if (a < 86400) return rtf.format(Math.round(diff / 3600), 'hour')
  return rtf.format(Math.round(diff / 86400), 'day')
}
export function plural(lang: Lang, n: number, forms: Partial<Record<Intl.LDMLPluralRule, string>>) {
  const r = new Intl.PluralRules(locale(lang)).select(n)
  return (forms[r] ?? forms.other ?? '').replace('#', String(n))
}
export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '•'
export const telHref = (p: string) => 'tel:' + p.replace(/[^\d+]/g, '')
export const smsHref = (p: string) => 'sms:' + p.replace(/[^\d+]/g, '')
export function mapsHref(address: string) {
  const q = encodeURIComponent(address)
  const apple = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && 'ontouchend' in document
  return apple ? `https://maps.apple.com/?daddr=${q}` : `https://www.google.com/maps/dir/?api=1&destination=${q}`
}
/** "12,5" / "12.5" / "1 234,5" → 12.5 */
export function parseAmount(s: string): number {
  const n = Number(String(s).replace(/\s| /g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : NaN
}
