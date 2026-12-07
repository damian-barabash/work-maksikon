import { createClient } from '@supabase/supabase-js'

export const SUPABASE_URL = 'https://kswamdauixlrsnkwbaoz.supabase.co'
// Publishable key — public by design (RLS enforces access). Never put secret keys here.
export const SUPABASE_KEY = 'sb_publishable_wOCW6OwwjGJrkbXXLRStuA_hgniLM_t'

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    storageKey: 'mk-panel-auth',
  },
  realtime: { params: { eventsPerSecond: 5 } },
})

/** Call an Edge Function with the current user's JWT. Throws Error(code) on failure. */
export async function callFn<T = Record<string, unknown>>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession()
  let res: Response
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: 'POST',
      headers: {
        apikey: SUPABASE_KEY,
        'Content-Type': 'application/json',
        ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new Error('network')
  }
  if (res.status === 404) throw new Error('fn_unavailable')
  let json: Record<string, unknown> = {}
  try { json = await res.json() } catch { /* empty body */ }
  if (!res.ok || json.ok === false) {
    throw new Error(String(json.error || json.message || `http_${res.status}`))
  }
  return json as T
}
