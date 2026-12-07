// Shared: CORS, JSON helpers, Supabase clients, caller role.
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2.118.0'

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-hook-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

export const service = (): SupabaseClient =>
  createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

/** Client acting as the logged-in user + his role (null = not logged in / inactive). */
export async function caller(req: Request) {
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    auth: { persistSession: false },
  })
  const { data: user } = await db.auth.getUser()
  const { data: role } = await db.rpc('my_role')
  return { db, role: (role as string | null) ?? null, id: user.user?.id ?? null, email: user.user?.email ?? null }
}

export async function sha256(s: string) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

export function clientIp(req: Request) {
  return (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || req.headers.get('cf-connecting-ip') || 'unknown'
}

export const PANEL_URL = Deno.env.get('PANEL_URL') ?? 'https://work.maksikon.pl'
export const SITE_URL = Deno.env.get('SITE_URL') ?? 'https://maksikon.pl'
