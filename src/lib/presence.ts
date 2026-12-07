import type { Ticket } from './types'

/** "Klient wypełnia formularz…": form not completed, active within 60 s, and not left after that activity */
export function isClientTyping(t: Pick<Ticket, 'form_completed_at' | 'client_active_at' | 'client_left_at' | 'status'>, now = Date.now()) {
  if (t.form_completed_at || !t.client_active_at) return false
  if (t.status !== 'new' && t.status !== 'contacted') return false
  const active = new Date(t.client_active_at).getTime()
  if (now - active > 60_000) return false
  if (t.client_left_at && new Date(t.client_left_at).getTime() >= active) return false
  return true
}
