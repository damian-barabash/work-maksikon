import type { DictKey } from './dict'
import type { TFn } from './i18n'

const KNOWN = new Set([
  'not_your_ticket', 'report_exists', 'amount_required', 'materials_too_high', 'admin_only_commission', 'admin_only_role',
  'admin_only_stats', 'staff_only', 'masters_only', 'bad_path', 'past_week', 'ticket_closed', 'status_not_allowed', 'no_master',
  'not_found', 'forbidden', 'fn_unavailable', 'network', 'email_exists', 'rate_limited', 'validation', 'weak_password',
  'same_password', 'conflict', 'in_use', 'self_lockout',
  'owner_protected', 'owner_only', 'photos_required', 'too_many_photos', 'bad_photo_path', 'travel_too_high', 'bad_travel',
  'not_in_progress', 'bad_method', 'use_master_complete',
])

/** Map any thrown thing (PostgrestError, AuthError, Error(code)) to a dictionary key. */
export function errKey(e: unknown): DictKey {
  const raw = e && typeof e === 'object'
    ? String((e as { message?: string }).message ?? '') + ' ' + String((e as { code?: string }).code ?? '')
    : String(e ?? '')
  const msg = raw.trim()
  const first = msg.split(/\s+/)[0]
  if (first === 'exists' || first === 'email') return first === 'exists' ? 'err.email_exists' : 'err.validation'
  if (first === 'password_short') return 'err.weak_password'
  if (KNOWN.has(first)) return `err.${first}` as DictKey
  for (const k of KNOWN) if (msg.includes(k)) return `err.${k}` as DictKey
  if (/row-level security|permission denied|42501/i.test(msg)) return 'err.forbidden'
  if (/already (been )?registered|already exists|email_exists|user_already_exists/i.test(msg)) return 'err.email_exists'
  if (/duplicate key|23505/i.test(msg)) return 'err.conflict'
  if (/foreign key|23503/i.test(msg)) return 'err.in_use'
  if (/Failed to fetch|NetworkError|network|Load failed/i.test(msg)) return navigator.onLine ? 'err.network' : 'err.offline'
  if (/Password should|weak/i.test(msg)) return 'err.weak_password'
  if (/different from the old/i.test(msg)) return 'err.same_password'
  if (/rate limit|too many/i.test(msg)) return 'err.rate_limited'
  if (/Invalid login/i.test(msg)) return 'auth.badCredentials'
  if (/PGRST116|0 rows/i.test(msg)) return 'err.not_found'
  return 'err.generic'
}
export const errText = (t: TFn, e: unknown) => t(errKey(e))

/** throw on supabase {error} */
export function must<T>(r: { data: T; error: unknown }): T {
  if (r.error) throw r.error
  return r.data
}
